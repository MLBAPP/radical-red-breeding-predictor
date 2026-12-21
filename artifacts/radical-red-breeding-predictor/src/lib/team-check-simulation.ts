import { rrDex } from '@/vendor/rrshowdown/gen9rr';
import {
  applyBattlePartyState,
  createBattleState,
  recoverBattleState,
  type TeamCheckBattleState,
  type TeamCheckPokemonState,
} from './team-check-battle-state';
import type { CampaignBattle, CampaignTrialRunner } from './team-check-campaign-runner';
import type { HardcoreOpponentPokemon } from './team-check-data';
import type { TeamCheckPlayerProfile } from './team-check-player-data';
import {
  calculateRadicalRedMaxHp,
  simulateRadicalRedBattle,
  toRadicalRedOpponentSet,
  toRadicalRedPlayerSet,
  type RadicalRedBattlePokemonState,
  type RadicalRedShowdownPokemonSet,
} from './team-check-sim-engine';
import { chooseRadicalRedPlayerAction, chooseRadicalRedTrainerAction } from './team-check-ai-policy';
import { getTeamCheckTypeEffectiveness } from './team-check-move-data';

export type TeamCheckSimulationRosterEntry = {
  id: string;
  speciesName: string;
  dead: boolean;
};

export type TeamCheckPlayerProfiles = Record<string, TeamCheckPlayerProfile>;

function moveId(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function levelCapForBattle(battle: CampaignBattle): number {
  const cap = Number.parseInt(battle.trainer.levelCapLabel, 10);
  if (!Number.isInteger(cap) || cap < 1 || cap > 100) {
    throw new Error('Verified level cap is unavailable for ' + battle.trainer.name);
  }
  return cap;
}

/** Create a full-health starting state from explicit, save-scoped profiles. */
export function buildInitialTeamCheckBattleState(
  roster: TeamCheckSimulationRosterEntry[],
  profiles: TeamCheckPlayerProfiles,
): TeamCheckBattleState {
  const living = roster.filter((entry) => !entry.dead);
  const pokemon: TeamCheckPokemonState[] = living.map((entry) => {
    const profile = profiles[entry.id];
    if (!profile) throw new Error('Missing complete player profile for roster entry ' + entry.id);
    if (profile.rosterEntryId !== entry.id) {
      throw new Error('Player profile does not match roster entry ' + entry.id);
    }
    const speciesName = profile.form?.trim() || entry.speciesName;
    const maxHp = calculateRadicalRedMaxHp(speciesName, profile.level, profile.ivs, profile.evs);
    const pp = Object.fromEntries(profile.moves.map((move) => [moveId(move.id), move.maxPp]));
    return {
      id: entry.id,
      hp: maxHp,
      maxHp,
      status: null,
      fainted: false,
      pp,
      maxPp: { ...pp },
      heldItem: profile.heldItem?.trim() || null,
    };
  });
  return createBattleState({ pokemon, activePokemonId: null, usedVials: 0 });
}

function preparePlayerStateForCap(
  state: TeamCheckBattleState,
  profiles: TeamCheckPlayerProfiles,
  speciesNames: Record<string, string>,
  cap: number,
  restore: boolean,
): TeamCheckBattleState {
  const pokemon = state.pokemon.map((member) => {
    const profile = profiles[member.id];
    if (!profile) return member;
    const speciesName = profile.form?.trim() || speciesNames[member.id];
    const maxHp = calculateRadicalRedMaxHp(speciesName, cap, profile.ivs, profile.evs);
    return {
      ...member,
      maxHp,
      hp: member.fainted ? 0 : restore ? maxHp : Math.min(member.hp, maxHp),
    };
  });
  return createBattleState({ ...state, pokemon, activePokemonId: null });
}

function scorePlayerPokemon(
  member: TeamCheckPokemonState,
  profile: TeamCheckPlayerProfile,
  speciesName: string,
  opponentTeam: RadicalRedShowdownPokemonSet[],
  levelCap: number,
): number {
  const species = rrDex.species.get(profile.form?.trim() || speciesName);
  if (!species?.exists) return -Infinity;
  const playerTypes = species.types;
  let offense = 0;
  let defense = 0;

  for (const opponent of opponentTeam) {
    const foe = rrDex.species.get(opponent.species);
    if (!foe?.exists) continue;
    let bestMove = 0;
    for (const profileMove of profile.moves) {
      const move = rrDex.moves.get(profileMove.id);
      if (!move?.exists || move.category === 'Status' || move.basePower <= 0) continue;
      const effectiveness = getTeamCheckTypeEffectiveness(move.type, foe.types) ?? 1;
      const stab = playerTypes.includes(move.type) ? 1.5 : 1;
      bestMove = Math.max(bestMove, move.basePower * effectiveness * stab);
    }
    offense += bestMove;

    for (const foeMoveName of opponent.moves) {
      const foeMove = rrDex.moves.get(foeMoveName);
      if (!foeMove?.exists || foeMove.category === 'Status' || foeMove.basePower <= 0) continue;
      const effectiveness = getTeamCheckTypeEffectiveness(foeMove.type, playerTypes) ?? 1;
      defense += effectiveness === 0 ? 2 : effectiveness < 1 ? 1 : effectiveness > 1 ? -2 : 0;
    }
  }

  const base = species.baseStats;
  const nature = rrDex.natures.get(profile.nature);
  const calculatedStat = (stat: 'atk' | 'def' | 'spa' | 'spd' | 'spe') => {
    const raw = Math.floor(((2 * base[stat] + profile.ivs[stat] + Math.floor(profile.evs[stat] / 4)) * levelCap) / 100) + 5;
    if (nature?.plus === stat) return Math.floor(raw * 1.1);
    if (nature?.minus === stat) return Math.floor(raw * 0.9);
    return raw;
  };
  const attack = calculatedStat('atk');
  const specialAttack = calculatedStat('spa');
  const bulk = member.maxHp + calculatedStat('def') + calculatedStat('spd');
  const speed = calculatedStat('spe');
  const moveTypes = new Set(profile.moves.map((entry) => rrDex.moves.get(entry.id)?.type).filter(Boolean));
  return offense + defense * 35 + bulk * 0.15 + speed * 0.1 +
    Math.max(attack, specialAttack) * 0.2 + moveTypes.size * 10;
}

function selectPlayerParty(
  state: TeamCheckBattleState,
  profiles: TeamCheckPlayerProfiles,
  speciesNames: Record<string, string>,
  opponentTeam: RadicalRedShowdownPokemonSet[],
  partySize: number,
  levelCap: number,
): string[] {
  return state.pokemon
    .filter((member) => !member.fainted && member.hp > 0)
    .map((member) => {
      const profile = profiles[member.id];
      if (!profile) return { id: member.id, score: -Infinity };
      return {
        id: member.id,
        score: scorePlayerPokemon(member, profile, speciesNames[member.id], opponentTeam, levelCap),
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, partySize)
    .map((entry) => entry.id);
}

function buildPartnerSet(
  entry: HardcoreOpponentPokemon,
  index: number,
  partnerName: string,
  trainerId: string,
  cap: number,
  previousState?: RadicalRedBattlePokemonState,
): RadicalRedShowdownPokemonSet {
  const set = toRadicalRedOpponentSet(entry, cap, trainerId + '-partner');
  const stableId = 'partner-' + moveId(partnerName || 'ally') + '-' + (index + 1);
  const maxHp = previousState?.maxHp ??
    calculateRadicalRedMaxHp(set.species, set.level, set.ivs, set.evs);
  const previousMoves = new Map((previousState?.moves ?? []).map((move) => [move.id, move]));
  const movePp = set.moves.map((moveName) => {
    const move = rrDex.moves.get(moveName);
    const moveKey = move?.id ?? moveId(moveName);
    const maxPp = Number(move?.pp ?? 1);
    return {
      move: moveKey,
      maxPp,
      currentPp: previousMoves.get(moveKey)?.pp ?? maxPp,
    };
  });
  return {
    ...set,
    name: stableId,
    movePp,
    battleState: previousState
      ? {
          hp: previousState.hp,
          maxHp: previousState.maxHp,
          status: previousState.status,
          statusState: previousState.statusState,
          fainted: previousState.fainted,
          heldItem: previousState.heldItem,
        }
      : {
          hp: maxHp,
          maxHp,
          status: null,
          statusState: undefined,
          fainted: false,
          heldItem: set.item || null,
        },
  };
}

function interleaveTeams(
  playerSets: RadicalRedShowdownPokemonSet[],
  partnerSets: RadicalRedShowdownPokemonSet[],
): RadicalRedShowdownPokemonSet[] {
  if (!partnerSets.length) return playerSets;
  const result: RadicalRedShowdownPokemonSet[] = [];
  const count = Math.max(playerSets.length, partnerSets.length);
  for (let index = 0; index < count; index += 1) {
    if (playerSets[index]) result.push(playerSets[index]);
    if (partnerSets[index]) result.push(partnerSets[index]);
  }
  return result;
}

function isEliteFourBattle(battle: CampaignBattle): boolean {
  return battle.trainer.order >= 111 && battle.trainer.order <= 115;
}

/**
 * Build the real battle callback used by the ten-trial campaign runner.
 * Normal battles restore living HP/PP/status; B2B sequences carry all state;
 * Elite Four party selection is locked for all five consecutive battles.
 */
export function createCampaignTrialRunner(
  roster: TeamCheckSimulationRosterEntry[],
  profiles: TeamCheckPlayerProfiles,
): CampaignTrialRunner {
  const speciesNames = Object.fromEntries(roster.map((entry) => [entry.id, entry.speciesName]));
  const lastOrderByTrial = new Map<number, number>();
  const lastSequenceByTrial = new Map<number, string | null>();
  const partySelections = new Map<string, string[]>();
  const partnerStates = new Map<string, RadicalRedBattlePokemonState[]>();

  return async (battle, incomingState, trialNumber) => {
    const previousOrder = lastOrderByTrial.get(trialNumber);
    if (previousOrder !== undefined && battle.trainer.order <= previousOrder) {
      const prefix = trialNumber + ':';
      for (const key of partySelections.keys()) if (key.startsWith(prefix)) partySelections.delete(key);
      for (const key of partnerStates.keys()) if (key.startsWith(prefix)) partnerStates.delete(key);
      lastSequenceByTrial.delete(trialNumber);
    }

    const previousSequence = lastSequenceByTrial.get(trialNumber);
    const sameBackToBackSequence = Boolean(battle.sequenceGroup && previousSequence === battle.sequenceGroup);
    const cap = levelCapForBattle(battle);
    const recovered = sameBackToBackSequence
      ? incomingState
      : recoverBattleState(incomingState, { restoreHp: true, restorePp: true, clearStatus: true });
    const preparedState = preparePlayerStateForCap(recovered, profiles, speciesNames, cap, !sameBackToBackSequence);

    const selectedOpponent = battle.opponentVariants?.[trialNumber % battle.opponentVariants.length] ?? battle.opponent;
    const opponentTeam = selectedOpponent.team.map((pokemon) =>
      toRadicalRedOpponentSet(pokemon, cap, battle.trainer.id),
    );
    const partnerEntries = selectedOpponent.partnerTeam ?? [];
    const hasPartner = partnerEntries.length > 0;
    const partnerDouble = hasPartner || selectedOpponent.battleEffects.some((effect) => /doubles battle with partner/i.test(effect));
    const gameType = hasPartner || selectedOpponent.battleEffects.some((effect) => /doubles/i.test(effect))
      ? 'doubles'
      : 'singles';
    const partySize = partnerDouble ? 3 : 6;
    const isE4 = isEliteFourBattle(battle);
    const groupKey = battle.sequenceGroup ? trialNumber + ':' + battle.sequenceGroup : null;
    const partyKey = groupKey ?? (isE4 ? trialNumber + ':elite-four' : null);

    let partyIds = partyKey ? partySelections.get(partyKey) : undefined;
    if (!partyIds) {
      partyIds = selectPlayerParty(
        preparedState,
        profiles,
        speciesNames,
        isE4 ? [] : opponentTeam,
        partySize,
        cap,
      );
      if (partyKey) partySelections.set(partyKey, partyIds);
    }

    const playerSets = partyIds.map((playerId) => {
      const member = preparedState.pokemon.find((entry) => entry.id === playerId);
      const profile = profiles[playerId];
      if (!member || !profile) throw new Error('Selected player Pokémon profile is unavailable: ' + playerId);
      const speciesName = profile.form?.trim() || speciesNames[playerId];
      return toRadicalRedPlayerSet({
        id: playerId,
        species: speciesName,
        level: cap,
        nature: profile.nature,
        ability: profile.ability,
        heldItem: member.heldItem,
        ivs: profile.ivs,
        evs: profile.evs,
        moves: profile.moves,
        currentPp: member.pp,
        battleState: {
          hp: member.hp,
          maxHp: member.maxHp,
          status: member.status,
          statusState: member.statusState,
          fainted: member.fainted,
          heldItem: member.heldItem,
        },
      });
    });

    const previousPartnerState = groupKey ? partnerStates.get(groupKey) : undefined;
    const partnerSets = partnerEntries.map((entry, index) => {
      const stableId = 'partner-' + moveId(battle.opponent.partnerName || 'ally') + '-' + (index + 1);
      const previous = previousPartnerState?.find((member) => member.id === stableId);
      return buildPartnerSet(entry, index, battle.opponent.partnerName || 'Partner', battle.trainer.id, cap, previous);
    });
    const playerSideTeam = interleaveTeams(playerSets, partnerSets);

    const outcome = await simulateRadicalRedBattle(playerSideTeam, opponentTeam, {
      gameType,
      seed: [trialNumber + 1, battle.trainer.order, battle.trainer.routeBranch === 'east' ? 2 : 1, 41],
      choosePlayerAction: chooseRadicalRedPlayerAction,
      chooseOpponentAction: chooseRadicalRedTrainerAction,
    });

    const playerParty = outcome.playerParty.filter((member) => !member.id.startsWith('partner-'));
    const nextState = applyBattlePartyState(preparedState, playerParty);
    if (groupKey) {
      partnerStates.set(groupKey, outcome.playerParty.filter((member) => member.id.startsWith('partner-')));
    }
    lastSequenceByTrial.set(trialNumber, battle.sequenceGroup);
    lastOrderByTrial.set(trialNumber, battle.trainer.order);
    return { won: outcome.winner === 'p1', nextState };
  };
}
