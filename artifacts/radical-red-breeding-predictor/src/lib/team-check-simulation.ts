import { rrDex } from '@/vendor/rrshowdown/gen9rr';
import randomizerMetadata from '@/data/randomizer-metadata.json';
import { speciesById } from './team-check-species-data';
import { mapSpeciesFromRandomizerPool, selectRandomizerSpeciesPool, type RandomizerMetadata } from './breeding-engine';
import { getRadicalRedSpecies } from './team-check-sim-engine';
import {
  applyBattlePartyState,
  createBattleState,
  recoverBattleState,
  refillPokeVialsAtPokemonCenter,
  usePokeVial,
  restoreHeldItemsForOrdinaryBattle,
  type TeamCheckBattleState,
  type TeamCheckPokemonState,
} from './team-check-battle-state';
import { getCampaignOpponentForTrial, type CampaignBattle, type CampaignTrialRunner } from './team-check-campaign-runner';
import { resolveCampaignOpponentRecords, type CampaignRouteChoice, type HardcoreOpponentPokemon, type HardcoreOpponentRecord } from './team-check-data';
import type { TeamCheckPlayerProfile } from './team-check-player-data';
import type { AbilityPrediction } from './ability-randomizer';
import {
  calculateRadicalRedMaxHp,
  simulateRadicalRedBattle,
  toRadicalRedOpponentSet,
  toRadicalRedPlayerSet,
  type RadicalRedBattlePokemonState,
  type RadicalRedShowdownPokemonSet,
} from './team-check-sim-engine';
import { chooseRadicalRedPlayerAction, chooseRadicalRedTrainerAction } from './team-check-ai-policy';
import { calculateRrCalcMoveDamage, getTeamCheckTypeEffectiveness } from './team-check-move-data';
import { getLegalMoveCandidates, type TeamCheckMoveCandidate } from './team-check-move-legality';
import { getTeamCheckMoveAvailability } from './team-check-move-pool';
import { getTeamCheckNewlyUnlockedAbilityShopStock, getTeamCheckShopHeldItemInventory, getTeamCheckShopHeldItemSource, isTeamCheckHeldItemUnlocked } from './team-check-shop-items';
import { getTeamCheckCollectibleHeldItemInventory, getTeamCheckPassedAreas, getTeamCheckMgmStatEligibleHeldItems, TEAM_CHECK_MGM_STAT_ITEM_REQUIREMENTS } from './team-check-item-sources';

const HARDCORE_PLAYER_IVS = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 } as const;
const HARDCORE_PLAYER_EVS = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 } as const;

export type TeamCheckSimulationRosterEntry = {
  id: string;
  speciesName: string;
  dead: boolean;
};

export type TeamCheckPlayerProfiles = Record<string, TeamCheckPlayerProfile>;

export type TeamCheckRandomizerContext = {
  trainerId: number;
  learnsetRandomizer: boolean;
  speciesRandomizer?: boolean;
  restricted: boolean;
  hardcore: boolean;
  starterBranch: string;
  itemInventory?: Record<string, number>;
  trainerVictories?: Record<string, boolean>;
  reachedLocations?: string[];
  availableFieldMoves?: string[];
  itemEligibilityRoster?: TeamCheckSimulationRosterEntry[];
  getAbilityPredictionForSpecies?: (speciesId: number) => AbilityPrediction | null;
};

function moveId(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Resolve the furthest ordinary level-up evolution available by this battle's
 * level cap. Item/trade/location evolutions are intentionally excluded until
 * their exact campaign item/condition can be proven available.
 */
export function getTeamCheckLevelEvolution(speciesName: string, levelCap: number): string {
  let current = getRadicalRedSpecies(speciesName);
  if (!current?.exists) return speciesName;
  const visited = new Set<string>();
  while (current?.exists && !visited.has(current.id)) {
    visited.add(current.id);
    const nextNames = Array.isArray(current.evos) ? current.evos as string[] : [];
    const next = nextNames
      .map((name) => rrDex.species.get(name))
      .filter((candidate: any) => candidate?.exists &&
        Number.isInteger(candidate.evoLevel) &&
        candidate.evoLevel <= levelCap &&
        (!candidate.evoType || candidate.evoType === 'levelUp'))
      .sort((a: any, b: any) => (a.evoLevel ?? 0) - (b.evoLevel ?? 0))[0];
    if (!next) break;
    current = next;
  }
  return current?.name ?? speciesName;
}

function getEvolutionAwareProfile(
  profile: TeamCheckPlayerProfile,
  speciesName: string,
  levelCap: number,
  context: TeamCheckRandomizerContext,
): TeamCheckPlayerProfile {
  const currentName = profile.form?.trim() || speciesName;
  const evolvedName = getTeamCheckLevelEvolution(currentName, levelCap);
  if (moveId(evolvedName) === moveId(currentName)) return profile;
  const evolvedRecord = speciesByNormalizedName.get(moveId(evolvedName));
  if (!evolvedRecord) return profile;
  const originalPrediction = context.getAbilityPredictionForSpecies?.(profile.speciesId);
  const abilitySlot = profile.abilitySlot ?? inferTeamCheckAbilitySlot(profile, originalPrediction);
  const evolvedPrediction = context.getAbilityPredictionForSpecies?.(evolvedRecord.id);
  const randomizedAbility = evolvedPrediction?.isVerifiedForSave
    ? evolvedPrediction.slots.find((slot) => slot.slot === abilitySlot)?.randomizedName
    : undefined;
  const evolvedSpecies = getRadicalRedSpecies(evolvedName);
  const dexAbility = evolvedSpecies?.abilities?.[
    abilitySlot === 'Hidden' ? 'H' : abilitySlot === 'Secondary' ? '1' : '0'
  ];
  return {
    ...profile,
    speciesId: evolvedRecord.id,
    form: evolvedName,
    abilitySlot,
    ability: randomizedAbility || dexAbility || profile.ability,
  };
}

/** A campaign battle only clears for a no-death run when the player wins and every player-owned battler survives. NPC tag partners are excluded by the caller. */
export function isNoDeathBattleWin(
  winner: string | null,
  playerName: string,
  playerParty: Array<Pick<RadicalRedBattlePokemonState, 'fainted' | 'hp'>>,
): boolean {
  return winner === playerName && playerParty.every((member) => !member.fainted && member.hp > 0);
}

/** Enforce trainer-specific player-side type bans documented for Hardcore bosses. */
export function isPlayerPokemonAllowedByBattleEffects(
  speciesName: string,
  battleEffects: string[] = [],
): boolean {
  const species = getRadicalRedSpecies(speciesName);
  if (!species?.exists) return false;
  const bansFairy = battleEffects.some((effect) => /cannot\s+use\s+fairy\s+types/i.test(effect));
  return !bansFairy || !species.types.includes('Fairy');
}

export function inferTeamCheckAbilitySlot(
  profile: Pick<TeamCheckPlayerProfile, 'ability' | 'abilitySlot'>,
  prediction?: AbilityPrediction | null,
): 'Primary' | 'Secondary' | 'Hidden' {
  if (profile.abilitySlot) return profile.abilitySlot;
  return prediction?.slots.find((slot) =>
    slot.originalName === profile.ability || slot.randomizedName === profile.ability,
  )?.slot ?? 'Primary';
}
const normalSpeciesRandomizerPool =
  selectRandomizerSpeciesPool(randomizerMetadata as RandomizerMetadata)?.pool ?? null;

const speciesByNormalizedName = new Map(
  [...speciesById.values()].map((species) => [moveId(species.name), species] as const),
);

const RIVAL_STARTER_FAMILIES: Record<string, Set<string>> = {
  'rival-has-squirtle': new Set(['squirtle', 'wartortle', 'blastoise', 'blastoisemega']),
  'rival-has-charmander': new Set(['charmander', 'charmeleon', 'charizard', 'charizardmegax', 'charizardmegay']),
  'rival-has-bulbasaur': new Set(['bulbasaur', 'ivysaur', 'venusaur', 'venusaurmega']),
};

export function getRivalStarterSlotIndex(
  team: Array<{ species: string }>,
  starterBranch: string,
): number {
  const family = RIVAL_STARTER_FAMILIES[starterBranch];
  if (!family) return -1;
  return team.findIndex((member) => family.has(moveId(member.species)));
}

/**
 * Rival battles keep their documented team except for the starter slot that
 * follows the save's randomized starter mapping. Boss/miniboss teammates stay
 * untouched; only the matching starter-family member is replaced.
 */
export function randomizeRivalStarterSlot(
  opponent: HardcoreOpponentRecord,
  trainerName: string,
  context: TeamCheckRandomizerContext,
): HardcoreOpponentRecord {
  if (!context.speciesRandomizer || moveId(trainerName) !== 'rival') return opponent;
  const branch = opponent.starterBranch ?? context.starterBranch;
  const starterIndex = getRivalStarterSlotIndex(opponent.team, branch);
  // Some late Champion variants no longer contain a starter-family species.
  if (starterIndex < 0) return opponent;

  const sourcePokemon = opponent.team[starterIndex];
  const sourceSpecies = speciesByNormalizedName.get(moveId(sourcePokemon.species));
  if (!sourceSpecies) throw new Error('Rival starter species ID is unavailable: ' + sourcePokemon.species);
  if (!normalSpeciesRandomizerPool) throw new Error('The verified normal species-randomizer pool is unavailable.');

  const mappedSpeciesId = mapSpeciesFromRandomizerPool(
    sourceSpecies.id,
    context.trainerId,
    normalSpeciesRandomizerPool,
  );
  const mappedSpecies = speciesById.get(mappedSpeciesId);
  if (!mappedSpecies) throw new Error('Randomized Rival starter species is unavailable for ID ' + mappedSpeciesId);

  // Ability randomization does not affect boss teams. The rival's species
  // follows the save's species-randomizer mapping, but its ability is the
  // mapped species' ordinary primary ability, not the player's randomized slot.
  const ability = mappedSpecies.regularAbilities?.[0];
  if (!ability) throw new Error('Primary ability is unavailable for randomized Rival starter ' + mappedSpecies.name);

  const team = opponent.team.map((pokemon, index) => index === starterIndex
    ? { ...pokemon, species: mappedSpecies.name, ability }
    : pokemon);
  return { ...opponent, team };
}


export function getTeamCheckBattleLevelCap(battle: CampaignBattle): number {
  // The trainer index can list multiple caps (for example 36/44 or 59/68)
  // because the same trainer can appear at different story checkpoints.
  // The selected, source-backed opponent record identifies the actual page
  // and cap for this specific encounter; parsing the first index number
  // incorrectly downgrades later encounters to the earlier cap.
  const cap = battle.opponent.levelCap;
  if (!Number.isInteger(cap) || cap < 1 || cap > 100) {
    throw new Error('Verified level cap is unavailable for ' + battle.trainer.name);
  }
  return cap;
}

/** Create a full-health starting state from explicit, save-scoped profiles. */
export function buildInitialTeamCheckBattleState(
  roster: TeamCheckSimulationRosterEntry[],
  profiles: TeamCheckPlayerProfiles,
  hardcore = false,
): TeamCheckBattleState {
  const living = roster.filter((entry) => !entry.dead);
  const pokemon: TeamCheckPokemonState[] = living.map((entry) => {
    const profile = profiles[entry.id];
    if (!profile) throw new Error('Missing complete player profile for roster entry ' + entry.id);
    if (profile.rosterEntryId !== entry.id) {
      throw new Error('Player profile does not match roster entry ' + entry.id);
    }
    const speciesName = profile.form?.trim() || entry.speciesName;
    const ivs = hardcore ? { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 } : profile.ivs;
    const evs = hardcore ? { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 } : profile.evs;
    const maxHp = calculateRadicalRedMaxHp(speciesName, profile.level, ivs, evs);
    const pp = Object.fromEntries(profile.moves.map((move) => [moveId(move.id), move.currentPp ?? move.maxPp]));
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
  restoreHeldItems: boolean,
): TeamCheckBattleState {
  const pokemon = state.pokemon.map((member) => {
    const profile = profiles[member.id];
    if (!profile) return member;
    const speciesName = profile.form?.trim() || speciesNames[member.id];
    const maxHp = calculateRadicalRedMaxHp(speciesName, cap, HARDCORE_PLAYER_IVS, HARDCORE_PLAYER_EVS);
    return {
      ...member,
      maxHp,
      hp: member.fainted ? 0 : restore ? maxHp : Math.min(member.hp, maxHp),
      heldItem: member.heldItem,
    };
  });
  const prepared = createBattleState({ ...state, pokemon, activePokemonId: null });
  return restoreHeldItems
    ? restoreHeldItemsForOrdinaryBattle(prepared, Object.fromEntries(Object.entries(profiles).map(([id, profile]) => [id, profile.heldItem ?? null])))
    : prepared;
}

function scorePlayerPokemon(
  member: TeamCheckPokemonState,
  profile: TeamCheckPlayerProfile,
  speciesName: string,
  opponentTeam: RadicalRedShowdownPokemonSet[],
  levelCap: number,
  moveCandidates: TeamCheckMoveCandidate[],
  natureName: string,
): number {
  const playerSpecies = profile.form?.trim() || speciesName;
  const species = getRadicalRedSpecies(playerSpecies);
  if (!species?.exists) return -Infinity;
  let offense = 0;
  let typeDefense = 0;
  let incomingDamage = 0;

  for (const opponent of opponentTeam) {
    let bestDamagePercent = 0;
    for (const candidate of moveCandidates) {
      const move = rrDex.moves.get(candidate.moveId);
      if (!move?.exists || move.category === 'Status' || move.basePower <= 0) continue;
      try {
        const result = calculateRrCalcMoveDamage({
          attacker: {
            species: playerSpecies, level: levelCap, ability: profile.ability,
            item: profile.heldItem ?? undefined, nature: natureName,
            ivs: HARDCORE_PLAYER_IVS, evs: HARDCORE_PLAYER_EVS,
          },
          defender: {
            species: opponent.species, level: opponent.level, ability: opponent.ability,
            item: opponent.item || undefined, nature: opponent.nature,
            ivs: opponent.ivs, evs: opponent.evs,
          },
          moveName: candidate.moveId,
        });
        bestDamagePercent = Math.max(bestDamagePercent, result.maxPercent);
      } catch {
        // Unsupported/custom move interactions are unknown, never base-power guesses.
      }
    }
    offense += Math.min(100, bestDamagePercent);

    let worstIncomingPercent = 0;
    for (const foeMoveName of opponent.moves) {
      const foeMove = rrDex.moves.get(foeMoveName);
      if (!foeMove?.exists || foeMove.category === 'Status' || foeMove.basePower <= 0) continue;
      try {
        const result = calculateRrCalcMoveDamage({
          attacker: {
            species: opponent.species, level: opponent.level, ability: opponent.ability,
            item: opponent.item || undefined, nature: opponent.nature,
            ivs: opponent.ivs, evs: opponent.evs,
          },
          defender: {
            species: playerSpecies, level: levelCap, ability: profile.ability,
            item: profile.heldItem ?? undefined, nature: natureName,
            ivs: HARDCORE_PLAYER_IVS, evs: HARDCORE_PLAYER_EVS,
          },
          moveName: foeMoveName,
        });
        worstIncomingPercent = Math.max(worstIncomingPercent, result.maxPercent);
        const effectiveness = getTeamCheckTypeEffectiveness(foeMove.type, species.types);
        if (effectiveness !== null) {
          typeDefense += effectiveness === 0 ? 2 : effectiveness < 1 ? 1 : effectiveness > 1 ? -2 : 0;
        }
      } catch {
        // Unsupported/custom move interactions remain unknown.
      }
    }
    incomingDamage += Math.min(200, worstIncomingPercent);
  }

  const base = species.baseStats;
  const nature = rrDex.natures.get(natureName);
  const calculatedStat = (stat: 'atk' | 'def' | 'spa' | 'spd' | 'spe') => {
    const raw = Math.floor(((2 * base[stat] + HARDCORE_PLAYER_IVS[stat] + Math.floor(HARDCORE_PLAYER_EVS[stat] / 4)) * levelCap) / 100) + 5;
    if (nature?.plus === stat) return Math.floor(raw * 1.1);
    if (nature?.minus === stat) return Math.floor(raw * 0.9);
    return raw;
  };
  const attack = calculatedStat('atk');
  const specialAttack = calculatedStat('spa');
  const bulk = member.maxHp + calculatedStat('def') + calculatedStat('spd');
  const speed = calculatedStat('spe');
  const moveTypes = new Set(moveCandidates.map((entry) => rrDex.moves.get(entry.moveId)?.type).filter(Boolean));
  const count = Math.max(1, opponentTeam.length);
  return offense / count + typeDefense * 35 + bulk * 0.15 + speed * 0.1 +
    Math.max(attack, specialAttack) * 0.2 + moveTypes.size * 10 -
    (incomingDamage / count) * 0.35;
}

function selectPlayerParty(
  state: TeamCheckBattleState,
  profiles: TeamCheckPlayerProfiles,
  speciesNames: Record<string, string>,
  opponentTeam: RadicalRedShowdownPokemonSet[],
  partySize: number,
  levelCap: number,
  moveCandidatesByPokemon: Map<string, TeamCheckMoveCandidate[]>,
  natureOpponentTeam: RadicalRedShowdownPokemonSet[],
  battleEffects: string[] = [],
): string[] {
  const candidates = state.pokemon
    .filter((member) => !member.fainted && member.hp > 0)
    .flatMap((member) => {
      const profile = profiles[member.id];
      if (!profile) return [];
      const moveCandidates = moveCandidatesByPokemon.get(member.id) ?? [];
      const bestMoves = optimizeMoveSet(
        moveCandidates, profile, speciesNames[member.id], natureOpponentTeam, levelCap,
      );
      const species = getRadicalRedSpecies(profile.form?.trim() || speciesNames[member.id]);
      if (!species?.exists ||
          !isPlayerPokemonAllowedByBattleEffects(profile.form?.trim() || speciesNames[member.id], battleEffects)) return [];
      const moveTypes = new Set(bestMoves.map((entry) => rrDex.moves.get(entry.moveId)?.type).filter(Boolean) as string[]);
      const coveredOpponents = new Set<number>();
      opponentTeam.forEach((foe, index) => {
        const target = getRadicalRedSpecies(foe.species);
        if (target?.exists && bestMoves.some((entry) => {
          const move = rrDex.moves.get(entry.moveId);
          return move?.exists && (getTeamCheckTypeEffectiveness(move.type, target.types) ?? 1) > 1;
        })) coveredOpponents.add(index);
      });
      const resistedTypes = new Set<string>();
      for (const foe of opponentTeam) {
        for (const moveName of foe.moves) {
          const move = rrDex.moves.get(moveName);
          if (move?.exists && (getTeamCheckTypeEffectiveness(move.type, species.types) ?? 1) < 1) {
            resistedTypes.add(move.type);
          }
        }
      }
      const nature = chooseBestNature(
        profile, speciesNames[member.id], moveCandidates, natureOpponentTeam, levelCap, member.hp,
      );
      const leadFoe = opponentTeam[0];
      const leadFoeSpecies = leadFoe ? getRadicalRedSpecies(leadFoe.species) : null;
      const leadDamage = leadFoe && leadFoeSpecies?.exists ? Math.max(0, ...bestMoves.map((entry) => {
        const move = rrDex.moves.get(entry.moveId);
        if (!move?.exists || move.category === 'Status' || move.basePower <= 0) return 0;
        try {
          return calculateRrCalcMoveDamage({
            attacker: {
              species: profile.form?.trim() || speciesNames[member.id], level: levelCap,
              ability: profile.ability, item: profile.heldItem ?? undefined, nature,
              ivs: HARDCORE_PLAYER_IVS, evs: HARDCORE_PLAYER_EVS,
            },
            defender: {
              species: leadFoe.species, level: leadFoe.level, ability: leadFoe.ability,
              item: leadFoe.item || undefined, nature: leadFoe.nature,
              ivs: leadFoe.ivs, evs: leadFoe.evs,
            },
            moveName: entry.moveId,
          }).maxPercent;
        } catch {
          return 0;
        }
      })) : 0;
      const leadIncoming = leadFoe ? Math.max(0, ...leadFoe.moves.map((name) => {
        const move = rrDex.moves.get(name);
        if (!move?.exists || move.category === 'Status' || move.basePower <= 0) return 0;
        try {
          return calculateRrCalcMoveDamage({
            attacker: {
              species: leadFoe.species, level: leadFoe.level, ability: leadFoe.ability,
              item: leadFoe.item || undefined, nature: leadFoe.nature,
              ivs: leadFoe.ivs, evs: leadFoe.evs,
            },
            defender: {
              species: profile.form?.trim() || speciesNames[member.id], level: levelCap,
              ability: profile.ability, item: profile.heldItem ?? undefined, nature,
              ivs: HARDCORE_PLAYER_IVS, evs: HARDCORE_PLAYER_EVS,
            },
            moveName: name,
          }).maxPercent;
        } catch {
          return 0;
        }
      })) : 0;
      const playerLeadSpeed = calculatePlayerStats(
        profile, speciesNames[member.id], levelCap, nature,
      )?.spe ?? 0;
      const leadFoeNature = rrDex.natures.get(leadFoe?.nature ?? '');
      const leadFoeRawSpeed = leadFoeSpecies?.exists && leadFoe
        ? Math.floor(((2 * leadFoeSpecies.baseStats.spe + leadFoe.ivs.spe +
          Math.floor(leadFoe.evs.spe / 4)) * leadFoe.level) / 100) + 5
        : 0;
      const leadFoeSpeed = leadFoeNature?.plus === 'spe'
        ? Math.floor(leadFoeRawSpeed * 1.1)
        : leadFoeNature?.minus === 'spe'
          ? Math.floor(leadFoeRawSpeed * 0.9)
          : leadFoeRawSpeed;
      const leadScore = leadDamage - leadIncoming * 0.12 +
        (playerLeadSpeed > leadFoeSpeed ? 8 : playerLeadSpeed === leadFoeSpeed ? 3 : 0);
      return [{
        id: member.id,
        score: scorePlayerPokemon(
          member, profile, speciesNames[member.id], opponentTeam, levelCap, moveCandidates, nature,
        ),
        leadScore,
        primaryType: species.types[0] ?? '',
        moveTypes,
        coveredOpponents,
        resistedTypes,
        hasPhysical: bestMoves.some((entry) => rrDex.moves.get(entry.moveId)?.category === 'Physical'),
        hasSpecial: bestMoves.some((entry) => rrDex.moves.get(entry.moveId)?.category === 'Special'),
      }];
    });

  // Search combinations jointly instead of committing to one greedy pick at
  // each slot. A bounded beam keeps this practical for large Nuzlocke rosters
  // while allowing team coverage and role balance to influence the final six.
  const orderedCandidates = candidates
    .slice()
    .sort((a, b) => b.score - a.score || b.leadScore - a.leadScore);
  type PartySearchState = {
    selected: typeof candidates;
    selectedIndexes: number[];
    coveredOpponents: Set<number>;
    coveredResistances: Set<string>;
    hasPhysical: boolean;
    hasSpecial: boolean;
    score: number;
  };
  let beam: PartySearchState[] = [{
    selected: [],
    selectedIndexes: [],
    coveredOpponents: new Set<number>(),
    coveredResistances: new Set<string>(),
    hasPhysical: false,
    hasSpecial: false,
    score: 0,
  }];
  const beamWidth = 64;
  const targetSize = Math.min(partySize, orderedCandidates.length);

  for (let slot = 0; slot < targetSize; slot += 1) {
    const expanded = new Map<string, PartySearchState>();
    for (const state of beam) {
      for (let index = 0; index < orderedCandidates.length; index += 1) {
        if (state.selectedIndexes.includes(index)) continue;
        const candidate = orderedCandidates[index];
        const newMatchups = [...candidate.coveredOpponents]
          .filter((foe) => !state.coveredOpponents.has(foe)).length;
        const newResistances = [...candidate.resistedTypes]
          .filter((type) => !state.coveredResistances.has(type)).length;
        const duplicateTypePenalty = state.selected.some((member) =>
          member.primaryType && member.primaryType === candidate.primaryType,
        ) ? 10 : 0;
        const roleBonus = (candidate.hasPhysical && !state.hasPhysical ? 8 : 0) +
          (candidate.hasSpecial && !state.hasSpecial ? 8 : 0);
        const incrementalScore = candidate.score + newMatchups * 22 +
          newResistances * 4 + roleBonus - duplicateTypePenalty;
        const selectedIndexes = [...state.selectedIndexes, index].sort((a, b) => a - b);
        const key = selectedIndexes.join(',');
        const next: PartySearchState = {
          selected: [...state.selected, candidate],
          selectedIndexes,
          coveredOpponents: new Set([...state.coveredOpponents, ...candidate.coveredOpponents]),
          coveredResistances: new Set([...state.coveredResistances, ...candidate.resistedTypes]),
          hasPhysical: state.hasPhysical || candidate.hasPhysical,
          hasSpecial: state.hasSpecial || candidate.hasSpecial,
          score: state.score + incrementalScore,
        };
        const existing = expanded.get(key);
        if (!existing || next.score > existing.score) expanded.set(key, next);
      }
    }
    beam = [...expanded.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, beamWidth);
    if (!beam.length) break;
  }

  const bestTeam = beam.sort((a, b) => b.score - a.score)[0]?.selected ?? [];
  return bestTeam
    .sort((a, b) => b.leadScore - a.leadScore)
    .map((entry) => entry.id);
}

const NATURE_NAMES = [
  'Adamant', 'Bashful', 'Bold', 'Brave', 'Calm', 'Careful', 'Docile',
  'Gentle', 'Hardy', 'Hasty', 'Impish', 'Jolly', 'Lax', 'Lonely',
  'Mild', 'Modest', 'Naive', 'Naughty', 'Quiet', 'Quirky', 'Rash',
  'Relaxed', 'Sassy', 'Serious', 'Timid',
];

function calculatePlayerStats(
  profile: TeamCheckPlayerProfile,
  speciesName: string,
  level: number,
  natureName: string,
) {
  const species = getRadicalRedSpecies(profile.form?.trim() || speciesName);
  if (!species?.exists) return null;
  const nature = rrDex.natures.get(natureName);
  const stat = (key: 'atk' | 'def' | 'spa' | 'spd' | 'spe') => {
    const raw = Math.floor(((2 * species.baseStats[key] + HARDCORE_PLAYER_IVS[key] + Math.floor(HARDCORE_PLAYER_EVS[key] / 4)) * level) / 100) + 5;
    if (nature?.plus === key) return Math.floor(raw * 1.1);
    if (nature?.minus === key) return Math.floor(raw * 0.9);
    return raw;
  };
  return { atk: stat('atk'), def: stat('def'), spa: stat('spa'), spd: stat('spd'), spe: stat('spe') };
}

/**
 * Penalize nature candidates by how many consecutive maximum-damage hits
 * they can withstand. A three-hit knockout is still a meaningful no-death
 * risk, while four-hit and longer matchups receive progressively smaller
 * penalties. The overkill margin distinguishes close survival thresholds.
 */
export function getNatureSurvivalRiskPenalty(maxIncomingDamage: number, currentHp: number): number {
  const damage = Math.max(0, Math.floor(Number(maxIncomingDamage) || 0));
  const hp = Math.max(0, Math.floor(Number(currentHp) || 0));
  if (damage <= 0 || hp <= 0) return 0;
  if (damage >= hp) return 100;

  const hitsToFaint = Math.ceil(hp / damage);
  const overkillRatio = (hits: number) =>
    Math.max(0, Math.min(1, (damage * hits - hp) / hp));

  if (hitsToFaint === 2) return 60 + overkillRatio(2) * 20;
  if (hitsToFaint === 3) return 25 + overkillRatio(3) * 20;
  if (hitsToFaint === 4) return 10 + overkillRatio(4) * 10;
  return 0;
}

function scoreNatureCandidate(
  natureName: string,
  profile: TeamCheckPlayerProfile,
  speciesName: string,
  moveCandidates: TeamCheckMoveCandidate[],
  opponentTeam: RadicalRedShowdownPokemonSet[],
  levelCap: number,
  currentHp: number,
): number {
  const playerSpecies = profile.form?.trim() || speciesName;
  let offensiveScore = 0;
  let incomingScore = 0;
  let resolvedOffense = 0;
  let resolvedDefense = 0;
  let speedScore = 0;
  let survivalRiskPenalty = 0;

  for (const opponent of opponentTeam) {
    let bestDamage = 0;
    for (const candidate of moveCandidates) {
      const move = rrDex.moves.get(candidate.moveId);
      if (!move?.exists || move.category === 'Status') continue;
      try {
        const result = calculateRrCalcMoveDamage({
          attacker: {
            species: playerSpecies, level: levelCap, ability: profile.ability,
            item: profile.heldItem ?? undefined, nature: natureName,
            ivs: HARDCORE_PLAYER_IVS, evs: HARDCORE_PLAYER_EVS,
          },
          defender: {
            species: opponent.species, level: opponent.level, ability: opponent.ability,
            item: opponent.item || undefined, nature: opponent.nature,
            ivs: opponent.ivs, evs: opponent.evs,
          },
          moveName: candidate.moveId,
        });
        bestDamage = Math.max(bestDamage, result.maxPercent);
      } catch {
        // Unsupported move mechanics are excluded, never replaced with a base-power guess.
      }
    }
    if (bestDamage > 0) {
      offensiveScore += Math.min(100, bestDamage);
      resolvedOffense += 1;
    }

    let worstIncoming = 0;
    let worstIncomingDamage = 0;
    for (const moveName of opponent.moves) {
      const move = rrDex.moves.get(moveName);
      if (!move?.exists || move.category === 'Status') continue;
      try {
        const result = calculateRrCalcMoveDamage({
          attacker: {
            species: opponent.species, level: opponent.level, ability: opponent.ability,
            item: opponent.item || undefined, nature: opponent.nature,
            ivs: opponent.ivs, evs: opponent.evs,
          },
          defender: {
            species: playerSpecies, level: levelCap, ability: profile.ability,
            item: profile.heldItem ?? undefined, nature: natureName,
            ivs: HARDCORE_PLAYER_IVS, evs: HARDCORE_PLAYER_EVS,
          },
          moveName,
        });
        worstIncoming = Math.max(worstIncoming, result.maxPercent);
        worstIncomingDamage = Math.max(worstIncomingDamage, result.maxDamage);
      } catch {
        // Do not invent incoming damage for unsupported mechanics.
      }
    }
    if (worstIncoming > 0) {
      incomingScore += Math.min(200, worstIncoming);
      resolvedDefense += 1;
      survivalRiskPenalty += getNatureSurvivalRiskPenalty(worstIncomingDamage, currentHp);
    }

    const foe = getRadicalRedSpecies(opponent.species);
    if (foe?.exists) {
      const foeNature = rrDex.natures.get(opponent.nature);
      const foeRawSpeed = Math.floor(((2 * foe.baseStats.spe + opponent.ivs.spe +
        Math.floor(opponent.evs.spe / 4)) * opponent.level) / 100) + 5;
      const foeSpeed = foeNature?.plus === 'spe' ? Math.floor(foeRawSpeed * 1.1) :
        foeNature?.minus === 'spe' ? Math.floor(foeRawSpeed * 0.9) : foeRawSpeed;
      const playerSpeed = calculatePlayerStats(profile, speciesName, levelCap, natureName)?.spe ?? 0;
      speedScore += playerSpeed > foeSpeed ? 8 : playerSpeed === foeSpeed ? 3 : -2;
    }
  }

  const count = Math.max(1, opponentTeam.length);
  const coverage = (resolvedOffense + resolvedDefense) / Math.max(1, opponentTeam.length * 2);
  return (offensiveScore / count) - (incomingScore / count) * 0.7 -
    survivalRiskPenalty / count + (speedScore / count) * 2 + coverage * 0.01;
}

function chooseBestNature(
  profile: TeamCheckPlayerProfile,
  speciesName: string,
  moveCandidates: TeamCheckMoveCandidate[],
  opponentTeam: RadicalRedShowdownPokemonSet[],
  levelCap: number,
  currentHp: number,
): string {
  return NATURE_NAMES
    .map((nature) => ({
      nature,
      score: scoreNatureCandidate(nature, profile, speciesName, moveCandidates, opponentTeam, levelCap, currentHp),
      current: nature === profile.nature ? 1 : 0,
    }))
    .sort((a, b) => b.score - a.score || b.current - a.current)[0]?.nature ?? profile.nature;
}

function getAbilityCandidates(
  profile: TeamCheckPlayerProfile,
  context: TeamCheckRandomizerContext,
  _trainerOrder: number,
  abilityPillAvailable: boolean,
  hiddenAbilityChangeAvailable: boolean,
): string[] {
  const prediction = context.getAbilityPredictionForSpecies?.(profile.speciesId);
  if (!prediction) return [profile.ability];
  if (!prediction.isVerifiedForSave) return [profile.ability];
  const currentSlot = inferTeamCheckAbilitySlot(profile, prediction);
  const regularSlots = prediction.slots.filter((slot) => slot.slot !== 'Hidden' && Boolean(slot.originalName));
  const canSwapRegular = abilityPillAvailable && regularSlots.length > 1;
  const allowedSlots = currentSlot === 'Hidden'
    ? (hiddenAbilityChangeAvailable ? regularSlots.map((slot) => slot.slot) : ['Hidden'])
    : [
        ...(canSwapRegular ? regularSlots.map((slot) => slot.slot) : [currentSlot]),
        ...(hiddenAbilityChangeAvailable && prediction.slots.some((slot) => slot.slot === 'Hidden') ? ['Hidden'] : []),
      ];
  const options = [...new Set(prediction.slots
    .filter((slot) => allowedSlots.includes(slot.slot) && Boolean(slot.originalName))
    .map((slot) => slot.randomizedName)
    .filter((name): name is string => Boolean(name)))];
  return options.length ? options : [profile.ability];
}

function scoreAbilityCandidate(
  abilityName: string,
  profile: TeamCheckPlayerProfile,
  moveCandidates: TeamCheckMoveCandidate[],
  speciesName: string,
  opponentTeam: RadicalRedShowdownPokemonSet[],
  playerLevel: number,
): number {
  const playerSpecies = profile.form?.trim() || speciesName;
  let offensiveScore = 0;
  let incomingScore = 0;

  for (const opponent of opponentTeam) {
    let bestDamage = 0;
    for (const candidate of moveCandidates) {
      const move = rrDex.moves.get(candidate.moveId);
      if (!move?.exists || move.category === 'Status') continue;
      try {
        const result = calculateRrCalcMoveDamage({
          attacker: {
            species: playerSpecies, level: playerLevel, ability: abilityName,
            item: profile.heldItem ?? undefined, nature: profile.nature,
            ivs: HARDCORE_PLAYER_IVS, evs: HARDCORE_PLAYER_EVS,
          },
          defender: {
            species: opponent.species, level: opponent.level, ability: opponent.ability,
            item: opponent.item || undefined, nature: opponent.nature,
            ivs: opponent.ivs, evs: opponent.evs,
          },
          moveName: candidate.moveId,
        });
        bestDamage = Math.max(bestDamage, result.maxPercent);
      } catch {
        // Unsupported move mechanics remain unknown; no descriptive-text bonus.
      }
    }
    if (bestDamage > 0) offensiveScore += Math.min(100, bestDamage);

    let worstIncoming = 0;
    for (const moveName of opponent.moves) {
      const move = rrDex.moves.get(moveName);
      if (!move?.exists || move.category === 'Status') continue;
      try {
        const result = calculateRrCalcMoveDamage({
          attacker: {
            species: opponent.species, level: opponent.level, ability: opponent.ability,
            item: opponent.item || undefined, nature: opponent.nature,
            ivs: opponent.ivs, evs: opponent.evs,
          },
          defender: {
            species: playerSpecies, level: playerLevel, ability: abilityName,
            item: profile.heldItem ?? undefined, nature: profile.nature,
            ivs: HARDCORE_PLAYER_IVS, evs: HARDCORE_PLAYER_EVS,
          },
          moveName,
        });
        worstIncoming = Math.max(worstIncoming, result.maxPercent);
      } catch {
        // Do not infer an ability's defensive value from its description text.
      }
    }
    if (worstIncoming > 0) incomingScore += Math.min(200, worstIncoming);
  }

  const count = Math.max(1, opponentTeam.length);
  return offensiveScore / count - (incomingScore / count) * 0.7;
}

function chooseBestAbility(
  candidates: string[],
  profile: TeamCheckPlayerProfile,
  moveCandidates: TeamCheckMoveCandidate[],
  speciesName: string,
  opponentTeam: RadicalRedShowdownPokemonSet[],
  playerLevel: number,
): string {
  return candidates
    .map((ability) => ({
      ability,
      score: scoreAbilityCandidate(ability, profile, moveCandidates, speciesName, opponentTeam, playerLevel),
      current: ability === profile.ability ? 1 : 0,
    }))
    .sort((a, b) => b.score - a.score || b.current - a.current)[0]?.ability ?? profile.ability;
}

function getMoveCandidatesForBattle(
  profile: TeamCheckPlayerProfile,
  speciesName: string,
  battle: CampaignBattle,
  context: TeamCheckRandomizerContext,
): TeamCheckMoveCandidate[] {
  const routeChoice = battle.routeChoice ?? battle.trainer.routeBranch ?? 'west';
  const trainerOrder = isEliteFourBattle(battle) ? 110 : battle.trainer.order;
  try {
    const availability = getTeamCheckMoveAvailability({
      speciesName: profile.form?.trim() || speciesName,
      speciesId: profile.speciesId,
      trainerId: context.trainerId,
      restricted: context.restricted,
      learnsetRandomizer: context.learnsetRandomizer,
      levelCap: isEliteFourBattle(battle) ? 85 : getTeamCheckBattleLevelCap(battle),
      trainerOrder,
      routeChoice,
    });
    const legal = getLegalMoveCandidates(availability);
    if (legal.length) {
      return legal.map((candidate) => {
        const manual = profile.moves.find((entry) => moveId(entry.id) === moveId(candidate.moveId));
        return { ...candidate, maxPp: manual?.maxPp ?? candidate.maxPp };
      });
    }
    if (profile.verifiedFrom === 'manual-entry' && profile.moves.length) {
      return profile.moves.map((move) => ({ moveId: move.id, source: 'level-up' as const, maxPp: move.maxPp }));
    }
    throw new Error('No source-backed legal moves are available for ' + speciesName + ' at level cap ' + getTeamCheckBattleLevelCap(battle));
  } catch (error) {
    // A missing species/form learnset is not silently fabricated. Explicitly
    // entered moves are the only fallback when the source has no learnset row.
    if (profile.verifiedFrom === 'manual-entry' && profile.moves.length) {
      return profile.moves.map((move) => ({
        moveId: move.id,
        source: 'level-up' as const,
        maxPp: move.maxPp,
      }));
    }
    const reason = error instanceof Error ? error.message : 'unknown learnset data issue';
    throw new Error('Automatic move optimization is unavailable for ' + speciesName + ': ' + reason +
      '. Enter verified legal moves and PP in this Pokémon profile.');
  }
}

function scoreMoveCandidate(
  candidate: TeamCheckMoveCandidate,
  profile: TeamCheckPlayerProfile,
  speciesName: string,
  opponentTeam: RadicalRedShowdownPokemonSet[],
  levelCap: number,
): number {
  const move = rrDex.moves.get(candidate.moveId);
  const playerSpecies = profile.form?.trim() || speciesName;
  const species = getRadicalRedSpecies(playerSpecies);
  if (!move?.exists || !species?.exists) return -Infinity;

  // Status moves have no direct damage roll. Keep them eligible, but score
  // their documented utility rather than inventing a damage value.
  if (move.category === 'Status' || move.basePower <= 0) {
    const data = move as typeof move & Record<string, any>;
    return 12 + (data.boosts ? 38 : 0) + (data.heal ? 32 : 0) +
      (data.status ? 26 : 0) + (data.volatileStatus ? 18 : 0) +
      (data.sideCondition ? 18 : 0) + (data.weather || data.terrain ? 14 : 0);
  }

  const accuracy = typeof move.accuracy === 'number'
    ? Math.max(0, Math.min(1, move.accuracy / 100))
    : 1;
  let total = 0;
  let resolvedTargets = 0;

  for (const opponent of opponentTeam) {
    try {
      const result = calculateRrCalcMoveDamage({
        attacker: {
          species: playerSpecies,
          level: levelCap,
          ability: profile.ability,
          item: profile.heldItem ?? undefined,
          nature: profile.nature,
          ivs: HARDCORE_PLAYER_IVS,
          evs: HARDCORE_PLAYER_EVS,
        },
        defender: {
          species: opponent.species,
          level: opponent.level,
          ability: opponent.ability,
          item: opponent.item || undefined,
          nature: opponent.nature,
          ivs: opponent.ivs,
          evs: opponent.evs,
        },
        moveName: candidate.moveId,
      });
      const targetHp = calculateRadicalRedMaxHp(
        opponent.species, opponent.level, opponent.ivs, opponent.evs,
      );
      const averagePercent = (result.minPercent + result.maxPercent) / 2;
      const guaranteedKo = result.minDamage >= targetHp;
      const possibleKo = result.maxDamage >= targetHp;
      const guaranteedTwoHitKo = result.minDamage * 2 >= targetHp;
      const possibleTwoHitKo = result.maxDamage * 2 >= targetHp;

      // Rank real Radical Red damage before raw move power. KO thresholds are
      // deliberately rewarded because removing a threat is safer than merely
      // dealing high damage. Accuracy is applied to the expected value.
      total += averagePercent * accuracy;
      if (possibleKo) total += (guaranteedKo ? 42 : 14) * accuracy;
      else if (possibleTwoHitKo) total += (guaranteedTwoHitKo ? 12 : 4) * accuracy;
      total += Math.max(0, move.priority) * 4;
      resolvedTargets += 1;
    } catch {
      // Unsupported or custom move interactions remain unknown. They are not
      // replaced with base-power/type-chart estimates.
    }
  }

  return resolvedTargets ? total / resolvedTargets : -Infinity;
}

function optimizeMoveSet(
  candidates: TeamCheckMoveCandidate[],
  profile: TeamCheckPlayerProfile,
  speciesName: string,
  opponentTeam: RadicalRedShowdownPokemonSet[],
  levelCap: number,
): TeamCheckMoveCandidate[] {
  const scored = candidates
    .map((candidate) => ({ candidate, score: scoreMoveCandidate(candidate, profile, speciesName, opponentTeam, levelCap) }))
    .filter((entry) => Number.isFinite(entry.score))
    .sort((a, b) => b.score - a.score);
  const selected: TeamCheckMoveCandidate[] = [];
  const coveredTypes = new Set<string>();
  const categories = new Set<string>();
  while (selected.length < 4 && scored.length) {
    let bestIndex = 0;
    let bestScore = -Infinity;
    for (let index = 0; index < scored.length; index += 1) {
      const entry = scored[index];
      const move = rrDex.moves.get(entry.candidate.moveId);
      const type = move?.type ?? '';
      const category = move?.category ?? '';
      const adjusted = entry.score + (type && !coveredTypes.has(type) ? 18 : -8) +
        (category && !categories.has(category) ? 5 : 0);
      if (adjusted > bestScore) {
        bestScore = adjusted;
        bestIndex = index;
      }
    }
    const [chosen] = scored.splice(bestIndex, 1);
    if (!chosen) break;
    selected.push(chosen.candidate);
    const move = rrDex.moves.get(chosen.candidate.moveId);
    if (move?.type) coveredTypes.add(move.type);
    if (move?.category) categories.add(move.category);
  }
  return selected;
}


function scoreHeldItem(
  itemName: string,
  profile: TeamCheckPlayerProfile,
  speciesName: string,
  moveCandidates: TeamCheckMoveCandidate[],
  opponentTeam: RadicalRedShowdownPokemonSet[],
  battleEffects: string[],
  trainerOrder: number,
): number {
  const key = itemName.toLowerCase().replace(/[^a-z0-9]/g, '');
  const species = getRadicalRedSpecies(profile.form?.trim() || speciesName);
  if (!species?.exists) return -Infinity;
  const moves = moveCandidates.map((entry) => rrDex.moves.get(entry.moveId)).filter((move) => move?.exists);
  const physical = moves.filter((move) => move.category === 'Physical').length;
  const special = moves.filter((move) => move.category === 'Special').length;
  const damaging = physical + special;
  const status = moves.length - damaging;
  const superEffective = moves.some((move) => opponentTeam.some((foe) => {
    const target = getRadicalRedSpecies(foe.species);
    return target?.exists && (getTeamCheckTypeEffectiveness(move.type, target.types) ?? 1) > 1;
  }));
  const opponentPhysical = opponentTeam.some((foe) => foe.moves.some((name) => rrDex.moves.get(name)?.category === 'Physical'));
  const opponentSpecial = opponentTeam.some((foe) => foe.moves.some((name) => rrDex.moves.get(name)?.category === 'Special'));
  const terrainText = (battleEffects ?? []).join(' ').toLowerCase();
  const playerAbility = profile.ability.toLowerCase().replace(/[^a-z0-9]/g, '');
  let score = 0;
  const opponentHasStatusMove = opponentTeam.some((foe) => foe.moves.some((name) => {
    const move = rrDex.moves.get(name);
    return move?.exists && move.category === 'Status';
  }));
  if (key === 'oranberry') score = 14;
  else if (key === 'focussash') score = 26;
  else if (['lumberry', 'cheriberry', 'chestoberry', 'rawstberry', 'aspearberry', 'persimberry'].includes(key)) score = opponentHasStatusMove ? 17 : 2;
  else if (key === 'whiteherb') score = 8;
  else if (key === 'electricseed' && trainerOrder > 27 && (terrainText.includes('electric terrain') || playerAbility === 'electricsurge')) score = opponentPhysical ? 24 : 10;
  else if (key === 'mistyseed' && trainerOrder > 52 && (terrainText.includes('misty terrain') || playerAbility === 'mistysurge')) score = opponentSpecial ? 24 : 10;
  else if (key === 'psychicseed' && trainerOrder > 81 && (terrainText.includes('psychic terrain') || playerAbility === 'psychicsurge')) score = opponentSpecial ? 24 : 10;
  else if (key === 'lifeorb') score = damaging ? 38 : -20;
  else if (key === 'choiceband') score = physical === damaging && damaging ? 32 : -12;
  else if (key === 'choicespecs') score = special === damaging && damaging ? 32 : -12;
  else if (key === 'choicescarf') score = 24;
  else if (key === 'expertbelt') score = superEffective ? 30 : 5;
  else if (key === 'leftovers') score = 22;
  else if (key === 'blacksludge') score = species.types.includes('Poison') ? 22 : -30;
  else if (key === 'assaultvest') score = status === 0 && damaging ? 24 : -18;
  else if (key === 'eviolite') score = species.evos?.length ? 32 : -15;
  else if (key === 'rockyhelmet') score = opponentPhysical ? 17 : 4;
  else if (key === 'muscleband') score = physical ? 17 : -8;
  else if (key === 'wiseglasses') score = special ? 17 : -8;
  else if (key === 'lightball') score = /pikachu/i.test(species.name) ? 70 : -20;
  else if (key === 'thickclub') score = /cubone|marowak/i.test(species.name) ? 70 : -20;
  else if (key === 'deepseatooth') score = /clamperl/i.test(species.name) ? 70 : -20;
  else if (key === 'deepseascale') score = /clamperl/i.test(species.name) ? 45 : -20;
  else if (key === 'metalpowder' || key === 'quickpowder') score = /ditto/i.test(species.name) ? 65 : -20;
  else if (key === 'stick' || key === 'leek') score = /farfetch/i.test(species.name) ? 55 : -20;
  else if (key === 'luckyPunch'.toLowerCase()) score = /chansey/i.test(species.name) ? 55 : -20;
  else if (key === 'scopelens') score = 9;
  else if (key === 'widelens') score = moves.some((move) => typeof move.accuracy === 'number' && move.accuracy < 100) ? 13 : 3;
  else if (key === 'quickclaw') score = 8;
  else if (key === 'shellbell') score = damaging ? 9 : 0;
  else if (key === 'safetygoggles') score = 5;
  else {
    const typeItems: Record<string, string> = {
      charcoal: 'Fire', mysticwater: 'Water', miracleseed: 'Grass', magnet: 'Electric',
      nevermeltice: 'Ice', blackbelt: 'Fighting', poisonbarb: 'Poison', softsand: 'Ground',
      sharpbeak: 'Flying', twistedspoon: 'Psychic', silverpowder: 'Bug', hardstone: 'Rock',
      spelltag: 'Ghost', blackglasses: 'Dark', metalcoat: 'Steel', dragonfang: 'Dragon',
      pixieplate: 'Fairy',
    };
    const boostType = typeItems[key];
    if (boostType) score = moves.some((move) => move.type === boostType) ? 19 : -5;
  }
  return score;
}

function applyHeldItemLoadout(
  state: TeamCheckBattleState,
  loadout: Map<string, string | null>,
  partyIds: string[],
): TeamCheckBattleState {
  const party = new Set(partyIds);
  return createBattleState({
    ...state,
    activePokemonId: null,
    pokemon: state.pokemon.map((member) => party.has(member.id) && loadout.has(member.id)
      ? { ...member, heldItem: loadout.get(member.id) ?? null }
      : member),
  });
}

function chooseHeldItemLoadout(
  state: TeamCheckBattleState,
  partyIds: string[],
  profiles: TeamCheckPlayerProfiles,
  speciesNames: Record<string, string>,
  moveCandidatesByPokemon: Map<string, TeamCheckMoveCandidate[]>,
  opponentTeam: RadicalRedShowdownPokemonSet[],
  inventory: Record<string, number>,
  battleEffects: string[],
  trainerOrder: number,
  hardcore: boolean,
): Map<string, string | null> {
  const counts = new Map(Object.entries(inventory).filter(([item, count]) =>
    Number.isInteger(count) && count > 0 && isTeamCheckHeldItemUnlocked(item, trainerOrder, hardcore),
  ));
  const loadout = new Map<string, string | null>();
  for (const id of partyIds) {
    const heldItem = state.pokemon.find((member) => member.id === id)?.heldItem ?? null;
    loadout.set(id, heldItem && isTeamCheckHeldItemUnlocked(heldItem, trainerOrder, hardcore) ? heldItem : null);
  }
  const pairs: Array<{ id: string; item: string; score: number }> = [];
  for (const id of partyIds) {
    const profile = profiles[id];
    if (!profile) continue;
    for (const [item, count] of counts) {
      if (count <= 0 || !rrDex.items.get(item)?.exists) continue;
      const score = scoreHeldItem(
        item, profile, speciesNames[id], moveCandidatesByPokemon.get(id) ?? [],
        opponentTeam, battleEffects, trainerOrder,
      );
      if (score > 0) pairs.push({ id, item, score });
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  const assignedPokemon = new Set<string>();
  for (const pair of pairs) {
    if (assignedPokemon.has(pair.id) || (counts.get(pair.item) ?? 0) <= 0) continue;
    loadout.set(pair.id, pair.item);
    counts.set(pair.item, (counts.get(pair.item) ?? 0) - 1);
    assignedPokemon.add(pair.id);
  }
  return loadout;
}

function applySelectedMoveSets(
  state: TeamCheckBattleState,
  selected: Map<string, TeamCheckMoveCandidate[]>,
): TeamCheckBattleState {
  const pokemon = state.pokemon.map((member) => {
    const moves = selected.get(member.id);
    if (!moves?.length) return member;
    const maxPp = Object.fromEntries(moves.map((move) => [moveId(move.moveId), move.maxPp]));
    // Keep remaining PP for moves that stay equipped; only newly taught moves
    // start at full PP.
    const pp = Object.fromEntries(moves.map((move) => {
      const id = moveId(move.moveId);
      return [id, member.pp[id] ?? move.maxPp];
    }));
    return { ...member, pp, maxPp };
  });
  return createBattleState({ ...state, pokemon, activePokemonId: null });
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

/** Nearest accessible Pokémon Center for each verified campaign trainer location. */
const NEAREST_POKEMON_CENTER_BY_LOCATION: Record<string, string> = {
  'Route 22': 'Viridian City',
  'Viridian Forest': 'Pewter City',
  'Pewter City': 'Pewter City',
  'Route 3': 'Pewter City',
  'Mt. Moon': 'Pewter City',
  'Cerulean City': 'Cerulean City',
  'Nugget Bridge': 'Cerulean City',
  'Route 25': 'Cerulean City',
  'Dig House': 'Cerulean City',
  'Route 6': 'Vermilion City',
  'S.S. Anne': 'Vermilion City',
  'Route 11': 'Vermilion City',
  'Vermillion City Gym': 'Vermilion City',
  'Vermillion City': 'Vermilion City',
  'Route 9': 'Cerulean City',
  'Rock Tunnel': 'Lavender Town',
  'Route 10': 'Lavender Town',
  'Lavender Town': 'Lavender Town',
  'Route 8': 'Lavender Town',
  'Celadon City Gym': 'Celadon City',
  'Celadon City': 'Celadon City',
  'Game Corner': 'Celadon City',
  'Rocket Hideout': 'Celadon City',
  'Pokemon Tower': 'Lavender Town',
  'Silph Co.': 'Saffron City',
  'Celadon City Hotel': 'Celadon City',
  'Saffron City': 'Saffron City',
  'Route 12': 'Lavender Town',
  'Route 13': 'Fuchsia City',
  'Route 15': 'Fuchsia City',
  'Route 16': 'Celadon City',
  'Route 18': 'Fuchsia City',
  'Safari Zone': 'Fuchsia City',
  'Fuchsia City Gym': 'Fuchsia City',
  'Fuchsia City': 'Fuchsia City',
  'Power Plant': 'Cerulean City',
  'Seafoam Islands': 'Fuchsia City',
  'Cinnabar Island': 'Cinnabar Island',
  'Cinnabar Island Lab': 'Cinnabar Island',
  'Pokemon Mansion': 'Cinnabar Island',
  'Cinnabar Island Gym': 'Cinnabar Island',
  'Cerulean Cave': 'Cerulean City',
  'Viridian City': 'Viridian City',
  'Route 23': 'Indigo Plateau',
  'Victory Road': 'Indigo Plateau',
  'Indigo Plateau': 'Indigo Plateau',
  'Elite Four': 'Indigo Plateau',
  'Champion': 'Indigo Plateau',
};

/** Return a source-index location's nearest modeled Center; unknown locations are never guessed. */
export function getNearestPokemonCenter(location: string): string {
  const center = NEAREST_POKEMON_CENTER_BY_LOCATION[location];
  if (!center) throw new Error('Nearest Pokémon Center is not verified for campaign location: ' + location);
  return center;
}

/** Recovery is required before every ordinary battle and the first E4 fight, but never inside a true B2B or E4 sequence. */
export function shouldRecoverBeforeCampaignBattle(input: {
  isTrueBackToBackBattle: boolean;
  isEliteFourBattle: boolean;
  previousWasEliteFour: boolean;
  hasRecoveryNeed: boolean;
}): boolean {
  return input.hasRecoveryNeed && !input.isTrueBackToBackBattle &&
    (!input.isEliteFourBattle || !input.previousWasEliteFour);
}

/**
 * Build the real battle callback used by the ten-trial campaign runner.
 * Ordinary checkpoints use the six-charge Poké Vial system. True B2B battles
 * carry HP, PP and status; the game heals between Elite Four battles.
 */
export function createCampaignTrialRunner(
  roster: TeamCheckSimulationRosterEntry[],
  inputProfiles: TeamCheckPlayerProfiles,
  randomizerContext: TeamCheckRandomizerContext,
): CampaignTrialRunner {
  // Hardcore forces MGM on for player Pokémon: 31 IVs and 0 EVs in every stat.
  const profiles: TeamCheckPlayerProfiles = randomizerContext.hardcore
    ? Object.fromEntries(Object.entries(inputProfiles).map(([id, profile]) => [id, {
        ...profile,
        ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
        evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
      }]))
    : inputProfiles;
  const speciesNames = Object.fromEntries(roster.map((entry) => [entry.id, entry.speciesName]));
  // Move availability depends on the caught profile and trainer data, not on
  // trial HP/PP. Reuse it across the ten independent trials instead of
  // rebuilding the same learnset candidates for every repeated trainer battle.
  const moveCandidateCache = new Map<string, TeamCheckMoveCandidate[]>();
  const lastOrderByTrial = new Map<number, number>();
  const lastSequenceByTrial = new Map<number, string | null>();
  const partySelections = new Map<string, string[]>();
  const evolvedProfilesByTrial = new Map<number, TeamCheckPlayerProfiles>();
  const partnerStates = new Map<string, RadicalRedBattlePokemonState[]>();
  const heldItemLocks = new Map<string, Map<string, string | null>>();
  const natureAbilityLocks = new Map<string, { natures: Map<string, string>; abilities: Map<string, string> }>();
  // Each trial starts with save-owned Ability Pills, supplemented by renewable
  // Saffron Fan Club stock once unlocked. Switching a Pokémon between regular
  // ability slots consumes one pill and keeps that slot active for the trial.
  const abilityPillsRemainingByTrial = new Map<number, number>();
  const dreamPatchesRemainingByTrial = new Map<number, number>();
  const abilitySlotsByTrial = new Map<number, Map<string, 'Primary' | 'Secondary' | 'Hidden'>>();
  const e4Resolved = resolveCampaignOpponentRecords(randomizerContext.starterBranch, 'west');
  const eliteFourRecords = e4Resolved.records.filter((entry) => entry.trainer.order >= 111 && entry.trainer.order <= 115);
  const eliteFourOpponentTeams = eliteFourRecords
    .flatMap((entry) => (entry.opponentVariants ?? [entry.opponent]).flatMap((opponent) =>
      opponent.team.map((pokemon) => toRadicalRedOpponentSet(pokemon, 85, entry.trainer.id)),
    ));
  const eliteFourBattleEffects = eliteFourRecords.flatMap((entry) =>
    (entry.opponentVariants ?? [entry.opponent]).flatMap((opponent) => opponent.battleEffects),
  );

  return async (battle, incomingState, trialNumber) => {
    const previousOrder = lastOrderByTrial.get(trialNumber);
    if (previousOrder !== undefined && battle.trainer.order <= previousOrder) {
      const prefix = trialNumber + ':';
      for (const key of partySelections.keys()) if (key.startsWith(prefix)) partySelections.delete(key);
      for (const key of partnerStates.keys()) if (key.startsWith(prefix)) partnerStates.delete(key);
      for (const key of natureAbilityLocks.keys()) if (key.startsWith(prefix)) natureAbilityLocks.delete(key);
      for (const key of heldItemLocks.keys()) if (key.startsWith(prefix)) heldItemLocks.delete(key);
      evolvedProfilesByTrial.delete(trialNumber);
      abilityPillsRemainingByTrial.delete(trialNumber);
      dreamPatchesRemainingByTrial.delete(trialNumber);
      abilitySlotsByTrial.delete(trialNumber);
      lastSequenceByTrial.delete(trialNumber);
    }

    const previousSequence = lastSequenceByTrial.get(trialNumber);
    const previousWasEliteFour = previousOrder !== undefined && previousOrder >= 111 && previousOrder <= 115;
    const isTrueBackToBackBattle = Boolean(battle.sequenceGroup && previousSequence === battle.sequenceGroup);
    const isE4Battle = isEliteFourBattle(battle);
    const sameBackToBackSequence = isTrueBackToBackBattle || (isE4Battle && previousWasEliteFour);
    const cap = getTeamCheckBattleLevelCap(battle);

    // Campaign recovery follows Radical Red's six-charge Poké Vial system.
    // A normal checkpoint uses one vial only when the living party needs care.
    // If all six charges have been used, the player can retreat to the nearest
    // Pokémon Center; that visit heals the party and refills all six charges.
    // E4 battles are the exception: the game restores the party after each E4
    // battle, without consuming a vial. True consecutive trainer sequences
    // never permit recovery between their battles.
    const hasRecoveryNeed = incomingState.pokemon.some((member) =>
      !member.fainted && (member.hp < member.maxHp || Boolean(member.status) ||
        Object.entries(member.pp).some(([move, pp]) => pp < (member.maxPp[move] ?? pp))),
    );
    let recovered = incomingState;
    let recoveryMethod: 'none' | 'poke-vial' | 'pokemon-center' | 'elite-four-auto-heal' = 'none';
    let recoveryCenter: string | null = null;
    if (shouldRecoverBeforeCampaignBattle({
      isTrueBackToBackBattle,
      isEliteFourBattle: isE4Battle,
      previousWasEliteFour,
      hasRecoveryNeed,
    })) {
      if (incomingState.usedVials < 6) {
        recovered = usePokeVial(incomingState);
        recoveryMethod = 'poke-vial';
      } else {
        recoveryCenter = getNearestPokemonCenter(battle.trainer.location);
        recovered = refillPokeVialsAtPokemonCenter(
          recoverBattleState(incomingState, { restoreHp: true, restorePp: true, clearStatus: true }),
        );
        recoveryMethod = 'pokemon-center';
      }
    } else if (isE4Battle && previousWasEliteFour) {
      recoveryMethod = 'elite-four-auto-heal';
    }
    const trialProfiles = evolvedProfilesByTrial.get(trialNumber) ?? { ...profiles };
    for (const member of recovered.pokemon) {
      const caughtProfile = profiles[member.id];
      if (!caughtProfile) continue;
      const evolvedProfile = getEvolutionAwareProfile(
        trialProfiles[member.id] ?? caughtProfile,
        speciesNames[member.id],
        cap,
        randomizerContext,
      );
      trialProfiles[member.id] = evolvedProfile;
    }
    evolvedProfilesByTrial.set(trialNumber, trialProfiles);
    let preparedState = preparePlayerStateForCap(
      recovered, trialProfiles, speciesNames, cap,
      false,
      !sameBackToBackSequence && !isE4Battle,
    );
    // Evolution changes base HP. Preserve damage already taken, but recalculate
    // the maximum using the evolved species at the current campaign cap.
    preparedState = {
      ...preparedState,
      pokemon: preparedState.pokemon.map((member) => {
        const profile = trialProfiles[member.id];
        const speciesName = profile?.form?.trim() || speciesNames[member.id];
        if (!profile || !speciesName) return member;
        const maxHp = calculateRadicalRedMaxHp(speciesName, cap, profile.ivs, profile.evs);
        const priorState = recovered.pokemon.find((entry) => entry.id === member.id) ?? member;
        const damageTaken = Math.max(0, priorState.maxHp - priorState.hp);
        const hp = member.fainted ? 0 : Math.max(1, Math.min(maxHp, maxHp - damageTaken));
        return { ...member, maxHp, hp, fainted: hp === 0 };
      }),
    };
    // TM and Move Relearner access is available between consecutive Elite Four battles,
    // including the transition from Lance to the Champion. Other B2B sequences stay locked.
    const canChangeMoves = !sameBackToBackSequence || (isEliteFourBattle(battle) && previousWasEliteFour);

    const selectedOpponent = randomizeRivalStarterSlot(
      getCampaignOpponentForTrial(battle, trialNumber), battle.trainer.name, randomizerContext,
    );
    const playerMaxLevel = Math.max(
      1,
      ...preparedState.pokemon.map((member) => trialProfiles[member.id]?.level ?? 1),
    );
    const opponentTeam = selectedOpponent.team.map((pokemon) =>
      toRadicalRedOpponentSet(pokemon, cap, battle.trainer.id, playerMaxLevel),
    );
    const partnerEntries = selectedOpponent.partnerTeam ?? [];
    const hasPartner = partnerEntries.length > 0;
    const partnerDouble = hasPartner || (selectedOpponent.battleEffects ?? []).some((effect) => /doubles battle with partner/i.test(effect));
    const gameType = hasPartner || (selectedOpponent.battleEffects ?? []).some((effect) => /doubles/i.test(effect))
      ? 'doubles'
      : 'singles';
    const partySize = partnerDouble ? 3 : 6;
    const isE4 = isEliteFourBattle(battle);
    const groupKey = battle.sequenceGroup ? trialNumber + ':' + battle.sequenceGroup : null;
    const partyKey = groupKey ?? (isE4 ? trialNumber + ':elite-four' : null);

    const moveCandidatesByPokemon = new Map<string, TeamCheckMoveCandidate[]>();
    for (const member of preparedState.pokemon) {
      const profile = trialProfiles[member.id];
      if (!profile) continue;
      const cacheKey = member.id + ':' + moveId(profile.form?.trim() || speciesNames[member.id]) + ':' +
        battle.trainer.id + ':' + (battle.routeChoice ?? battle.trainer.routeBranch ?? 'west');
      let candidates = moveCandidateCache.get(cacheKey);
      if (!candidates) {
        candidates = getMoveCandidatesForBattle(profile, speciesNames[member.id], battle, randomizerContext);
        moveCandidateCache.set(cacheKey, candidates);
      }
      moveCandidatesByPokemon.set(member.id, candidates);
    }

    let partyIds = partyKey ? partySelections.get(partyKey) : undefined;
    if (!partyIds) {
      partyIds = selectPlayerParty(
        preparedState,
        trialProfiles,
        speciesNames,
        isE4 ? eliteFourOpponentTeams : opponentTeam,
        partySize,
        cap,
        moveCandidatesByPokemon,
        isE4 ? eliteFourOpponentTeams : opponentTeam,
        selectedOpponent.battleEffects ?? [],
      );
      if (partyKey) partySelections.set(partyKey, partyIds);
    }

    let selectedMovesByPokemon = new Map<string, TeamCheckMoveCandidate[]>();
    if (sameBackToBackSequence && !isE4) {
      // No TM or Move Relearner access during other back-to-back sequences.
      selectedMovesByPokemon = new Map();
    } else if (canChangeMoves) {
      // The E4 party stays fixed, but legal moves can be changed between each
      // consecutive Elite Four battle and before the Champion.
      for (const playerId of partyIds) {
        const profile = trialProfiles[playerId];
        const candidates = moveCandidatesByPokemon.get(playerId) ?? [];
        if (!profile) continue;
        selectedMovesByPokemon.set(playerId, optimizeMoveSet(
          candidates, profile, speciesNames[playerId], opponentTeam, cap,
        ));
      }
    }

    const movePreparedState = selectedMovesByPokemon.size
      ? applySelectedMoveSets(preparedState, selectedMovesByPokemon)
      : preparedState;
    let heldItemLoadout = partyKey ? heldItemLocks.get(partyKey) : undefined;
    if (!heldItemLoadout) {
      const ownedInventory = randomizerContext.itemInventory ?? {};
      const shopInventory = getTeamCheckShopHeldItemInventory(battle.trainer.order, randomizerContext.hardcore);
      const availableInventory = { ...getTeamCheckCollectibleHeldItemInventory(
        battle.trainer.order,
        randomizerContext.reachedLocations ?? [],
        randomizerContext.availableFieldMoves ?? [],
        // Pickups are available in visited or passed areas, unless their
        // description puts them behind a trainer who is still unbeaten.
        [...(randomizerContext.reachedLocations ?? []),
          ...getTeamCheckPassedAreas(battle.trainer.order, randomizerContext.trainerVictories)],
        randomizerContext.trainerVictories ?? {},
      ) };
      // MGM gift checks use a living caught Pokémon's base stat (125+), not EVs.
      // A Pokémon in the box still qualifies; dead/failed encounters do not.
      if (randomizerContext.hardcore) {
        const eligibilityRoster = randomizerContext.itemEligibilityRoster ?? roster;
        const qualifyingBaseStats = eligibilityRoster.flatMap((entry) => {
          if (entry.dead) return [];
          const profile = trialProfiles[entry.id];
          const species = getRadicalRedSpecies(profile?.form?.trim() || entry.speciesName);
          return species?.exists ? [species.baseStats] : [];
        });
        const eligibleStatItems = getTeamCheckMgmStatEligibleHeldItems(qualifyingBaseStats);
        for (const itemKey of Object.keys(TEAM_CHECK_MGM_STAT_ITEM_REQUIREMENTS)) {
          if (!eligibleStatItems.has(itemKey)) delete availableInventory[itemKey];
        }
      }
      // Trainer-gift held items require that exact victory to be recorded.
      // Location access or earlier campaign order is not proof of a win.
      const trainerRewardGates: Record<string, string> = {
        eviolite: 'rr41-025',
        normalgem: 'rr41-025',
        shedshell: 'rr41-032',
        expertbelt: 'rr41-051',
        focussash: 'rr41-051',
        galladite: 'rr41-051',
        choicescarf: 'rr41-083',
        choiceband: 'rr41-085',
        assaultvest: 'rr41-085',
        steelixite: 'rr41-085',
        lifeorb: 'rr41-081',
        toxtricitite: 'rr41-081',
        choicespecs: 'rr41-091',
        charizarditex: 'rr41-091',
        charizarditey: 'rr41-091',
      };
      for (const [itemKey, trainerId] of Object.entries(trainerRewardGates)) {
        if (!randomizerContext.trainerVictories?.[trainerId]) delete availableInventory[itemKey];
      }
      // The save inventory is authoritative for owned Mega Rings; otherwise
      // the tracker can confirm the Silph Co. Giovanni victory.
      const hasMegaRing = battle.trainer.order >= 47 && (
        Number(ownedInventory.megaring ?? 0) > 0 ||
        Boolean(randomizerContext.trainerVictories?.['rr41-047'])
      );
      if (!hasMegaRing) {
        delete availableInventory.focussash;
        // Mega Stones are not collectible before the Mega Ring checkpoint.
        // Eviolite is an ordinary held item and is deliberately excluded.
        for (const itemKey of Object.keys(availableInventory)) {
          if (itemKey !== 'eviolite' && /ite(?:x|y)?$/.test(itemKey)) {
            delete availableInventory[itemKey];
          }
        }
      }
      // MGM base-stat qualification for Life Orb and the other stat-check gifts
      // was applied above. Save inventory counts may reflect items collected
      // later in the current run, so they may increase a count only after the
      // corresponding source has independently unlocked at this checkpoint.
      delete availableInventory.rockyhelmet;
      delete availableInventory.powerherb;
      delete availableInventory.thickclub;
      for (const [item, count] of Object.entries(ownedInventory)) {
        if (availableInventory[item] !== undefined) {
          availableInventory[item] = Math.max(availableInventory[item], count);
        }
      }
      for (const [item, count] of Object.entries(shopInventory)) {
        availableInventory[item] = Math.max(availableInventory[item] ?? 0, count);
      }
      heldItemLoadout = chooseHeldItemLoadout(
        movePreparedState, partyIds, trialProfiles, speciesNames, selectedMovesByPokemon,
        opponentTeam, availableInventory, selectedOpponent.battleEffects ?? [], battle.trainer.order,
        randomizerContext.hardcore,
      );
      if (partyKey) heldItemLocks.set(partyKey, heldItemLoadout);
    }
    const battleState = applyHeldItemLoadout(movePreparedState, heldItemLoadout, partyIds);

    const optimizationOpponentTeam = isE4 ? eliteFourOpponentTeams : opponentTeam;
    let lockedNatureAbility = partyKey ? natureAbilityLocks.get(partyKey) : undefined;
    if (!lockedNatureAbility) {
      const natures = new Map<string, string>();
      const abilities = new Map<string, string>();
      if (!abilityPillsRemainingByTrial.has(trialNumber)) {
        const ownedAbilityPills = Math.max(0, Math.floor(
          randomizerContext.itemInventory?.abilitycapsule ?? randomizerContext.itemInventory?.abilitypill ?? 0,
        ));
        const renewableSaffronAbilityPills = getTeamCheckShopHeldItemInventory(
          battle.trainer.order, randomizerContext.hardcore,
        ).abilitycapsule ?? 0;
        // Saffron stock is repeat-purchasable; it supplements, but never alters,
        // the actual save inventory. Before Saffron, only save-owned pills count.
        abilityPillsRemainingByTrial.set(
          trialNumber, Math.max(ownedAbilityPills, renewableSaffronAbilityPills),
        );
      }
      if (!dreamPatchesRemainingByTrial.has(trialNumber)) {
        const ownedDreamPatches = Math.max(0, Math.floor(
          randomizerContext.itemInventory?.dreampatch ?? randomizerContext.itemInventory?.dreammist ?? 0,
        ));
        const renewableSaffronDreamPatches = getTeamCheckShopHeldItemInventory(
          battle.trainer.order, randomizerContext.hardcore,
        ).dreampatch ?? 0;
        // The save parser's internal key is Dream Mist; Radical Red 4.1
        // presents this item as Dream Patch. Owned copies work before Saffron.
        dreamPatchesRemainingByTrial.set(
          trialNumber, Math.max(ownedDreamPatches, renewableSaffronDreamPatches),
        );
      }
      const newlyUnlockedAbilityShopStock = getTeamCheckNewlyUnlockedAbilityShopStock(
        previousOrder, battle.trainer.order, randomizerContext.hardcore,
      );
      let pillsRemaining = Math.max(
        abilityPillsRemainingByTrial.get(trialNumber) ?? 0,
        newlyUnlockedAbilityShopStock.abilitycapsule ?? 0,
      );
      let dreamPatchesRemaining = Math.max(
        dreamPatchesRemainingByTrial.get(trialNumber) ?? 0,
        newlyUnlockedAbilityShopStock.dreampatch ?? 0,
      );
      let activeAbilitySlots = abilitySlotsByTrial.get(trialNumber);
      if (!activeAbilitySlots) {
        activeAbilitySlots = new Map<string, 'Primary' | 'Secondary' | 'Hidden'>();
        abilitySlotsByTrial.set(trialNumber, activeAbilitySlots);
      }
      for (const playerId of partyIds) {
        const member = battleState.pokemon.find((entry) => entry.id === playerId);
        const profile = trialProfiles[playerId];
        if (!member || !profile) continue;
        const speciesName = profile.form?.trim() || speciesNames[playerId];
        const moveSet = selectedMovesByPokemon.get(playerId) ??
          Object.entries(member.maxPp).map(([moveId, maxPp]) => ({ moveId, maxPp, source: 'level-up' as const }));
        const optimizationProfile = { ...profile, heldItem: member.heldItem };
        const prediction = randomizerContext.getAbilityPredictionForSpecies?.(profile.speciesId);
        const currentSlot = activeAbilitySlots.get(playerId) ?? inferTeamCheckAbilitySlot(profile, prediction);
        const hiddenAbilityChangeAvailable = dreamPatchesRemaining > 0;
        const initialNature = chooseBestNature(
          optimizationProfile, speciesName, moveSet, optimizationOpponentTeam, isE4 ? 85 : cap, member.hp,
        );
        const abilityCandidates = getAbilityCandidates(
          { ...optimizationProfile, abilitySlot: currentSlot, nature: initialNature },
          randomizerContext, isE4 ? 110 : battle.trainer.order,
          pillsRemaining > 0, hiddenAbilityChangeAvailable,
        );

        // Nature and ability can change each other's damage/survival results.
        // Refine them together instead of freezing the ability at the caught
        // profile while choosing a nature, then freezing the nature afterward.
        let nature = initialNature;
        let ability = profile.ability;
        for (let pass = 0; pass < 3; pass += 1) {
          const abilityProfile = {
            ...optimizationProfile, abilitySlot: currentSlot, nature,
          };
          const nextAbility = chooseBestAbility(
            abilityCandidates, abilityProfile, moveSet, speciesName,
            optimizationOpponentTeam, isE4 ? 85 : cap,
          );
          const nextNature = chooseBestNature(
            { ...optimizationProfile, ability: nextAbility },
            speciesName, moveSet, optimizationOpponentTeam, isE4 ? 85 : cap, member.hp,
          );
          const stable = nextAbility === ability && nextNature === nature;
          ability = nextAbility;
          nature = nextNature;
          if (stable) break;
        }
        const selectedSlot = prediction?.slots.find((slot) => slot.slot === currentSlot && slot.randomizedName === ability)?.slot ??
          prediction?.slots.find((slot) => slot.randomizedName === ability)?.slot ?? currentSlot;
        if (selectedSlot !== currentSlot && (selectedSlot === 'Hidden' || currentSlot === 'Hidden')) {
          if (dreamPatchesRemaining > 0) dreamPatchesRemaining -= 1;
          activeAbilitySlots.set(playerId, selectedSlot);
        } else if (selectedSlot !== currentSlot && pillsRemaining > 0) {
          pillsRemaining -= 1;
          activeAbilitySlots.set(playerId, selectedSlot);
        } else if (!activeAbilitySlots.has(playerId)) {
          activeAbilitySlots.set(playerId, currentSlot);
        }
        natures.set(playerId, nature);
        abilities.set(playerId, ability);
      }
      abilityPillsRemainingByTrial.set(trialNumber, pillsRemaining);
      dreamPatchesRemainingByTrial.set(trialNumber, dreamPatchesRemaining);
      lockedNatureAbility = { natures, abilities };
      if (partyKey) natureAbilityLocks.set(partyKey, lockedNatureAbility);
    }
    const natureByPokemon = lockedNatureAbility.natures;
    const abilityByPokemon = lockedNatureAbility.abilities;

    const playerSets = partyIds.map((playerId) => {
      const member = battleState.pokemon.find((entry) => entry.id === playerId);
      const profile = trialProfiles[playerId];
      if (!member || !profile) throw new Error('Selected player Pokémon profile is unavailable: ' + playerId);
      const speciesName = profile.form?.trim() || speciesNames[playerId];
      const moves = Object.entries(member.maxPp).map(([id, maxPp]) => ({ id, maxPp }));
      return toRadicalRedPlayerSet({
        id: playerId,
        species: speciesName,
        level: cap,
        nature: natureByPokemon.get(playerId) ?? profile.nature,
        ability: abilityByPokemon.get(playerId) ?? profile.ability,
        heldItem: member.heldItem,
        ivs: profile.ivs,
        evs: profile.evs,
        moves,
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

    const captureReplay = trialNumber === 0;
    const outcome = await simulateRadicalRedBattle(playerSideTeam, opponentTeam, {
      gameType,
      seed: [trialNumber + 1, battle.trainer.order, battle.trainer.routeBranch === 'east' ? 2 : 1, 41],
      choosePlayerAction: chooseRadicalRedPlayerAction,
      chooseOpponentAction: chooseRadicalRedTrainerAction,
      battleEffects: selectedOpponent.battleEffects ?? [],
      captureLog: captureReplay,
    });

    const playerParty = outcome.playerParty.filter((member) => !member.id.startsWith('partner-'));
    const battleResultState = applyBattlePartyState(battleState, playerParty);
    // The game fully heals the party after every Elite Four battle, including
    // the transition from Lance to the Champion. Fainted Pokémon stay fainted.
    const nextState = isE4 ? recoverBattleState(
      battleResultState, { restoreHp: true, restorePp: true, clearStatus: true },
    ) : battleResultState;
    const snapshotState = (state: TeamCheckBattleState) => state.pokemon.map((member) => ({
      id: member.id,
      species: trialProfiles[member.id]?.form?.trim() || speciesNames[member.id] || 'N/A',
      hp: member.hp,
      maxHp: member.maxHp,
      status: member.status,
      fainted: member.fainted,
      heldItem: member.heldItem,
      pp: { ...member.pp },
    }));
    if (groupKey) {
      partnerStates.set(groupKey, outcome.playerParty.filter((member) => member.id.startsWith('partner-')));
    }
    // Consumed trainer-battle items return to the bag, not directly to the
    // Pokémon's held slot. Keep that state during locked sequences; ordinary
    // checkpoints may equip another item from the restored inventory.
    if (partyKey) {
      heldItemLocks.set(partyKey, new Map(nextState.pokemon.map((member) => [member.id, member.heldItem])));
    }
    lastSequenceByTrial.set(trialNumber, battle.sequenceGroup);
    lastOrderByTrial.set(trialNumber, battle.trainer.order);
    const matchupAnalysis = playerSets.map((playerSet) => {
      const playerId = String(playerSet.name ?? playerSet.species);
      const playerMoves = (playerSet.moves as any[]).map((move) =>
        typeof move === 'string' ? move : String(move.id ?? move.name ?? ''),
      ).filter(Boolean);
      const outgoing = opponentTeam.map((opponent) => ({
        opponent: opponent.species,
        level: opponent.level,
        moves: playerMoves.map((moveName) => {
          try {
            const damage = calculateRrCalcMoveDamage({
              attacker: {
                species: playerSet.species, level: playerSet.level,
                ability: playerSet.ability, item: playerSet.item || undefined,
                nature: playerSet.nature, ivs: HARDCORE_PLAYER_IVS, evs: HARDCORE_PLAYER_EVS,
              },
              defender: {
                species: opponent.species, level: opponent.level,
                ability: opponent.ability, item: opponent.item || undefined,
                nature: opponent.nature, ivs: opponent.ivs, evs: opponent.evs,
              },
              moveName,
            });
            return { move: moveName, ...damage, koChance: damage.minPercent >= 100 ? 'guaranteed' : damage.maxPercent >= 100 ? 'possible' : 'none' };
          } catch {
            return { move: moveName, unavailable: true, reason: 'Damage could not be resolved for this move interaction.' };
          }
        }),
      }));
      const incoming = opponentTeam.map((opponent) => ({
        opponent: opponent.species,
        level: opponent.level,
        moves: ((opponent.moves as any[]) ?? []).map((move) =>
          typeof move === 'string' ? move : String(move.id ?? move.name ?? ''),
        ).filter(Boolean).map((moveName) => {
          try {
            const damage = calculateRrCalcMoveDamage({
              attacker: {
                species: opponent.species, level: opponent.level,
                ability: opponent.ability, item: opponent.item || undefined,
                nature: opponent.nature, ivs: opponent.ivs, evs: opponent.evs,
              },
              defender: {
                species: playerSet.species, level: playerSet.level,
                ability: playerSet.ability, item: playerSet.item || undefined,
                nature: playerSet.nature, ivs: HARDCORE_PLAYER_IVS, evs: HARDCORE_PLAYER_EVS,
              },
              moveName,
            });
            return { move: moveName, ...damage, koChance: damage.minPercent >= 100 ? 'guaranteed' : damage.maxPercent >= 100 ? 'possible' : 'none' };
          } catch {
            return { move: moveName, unavailable: true, reason: 'Damage could not be resolved for this move interaction.' };
          }
        }),
      }));
      return {
        pokemonId: playerId,
        species: playerSet.species,
        level: playerSet.level,
        nature: playerSet.nature,
        ability: playerSet.ability,
        heldItem: playerSet.item || null,
        outgoing,
        incoming,
      };
    });
    return {
      // The battle engine's end result uses the player name (outcome.p1), not the protocol side id ('p1').
      won: isNoDeathBattleWin(outcome.winner, outcome.p1, playerParty),
      nextState,
      ...(captureReplay ? { replay: {
        recovery: { method: recoveryMethod, center: recoveryCenter },
        turns: outcome.turns,
        winner: outcome.winner,
        battleLog: outcome.battleLog,
        choiceLog: outcome.choiceLog,
        matchupAnalysis,
        playerTeam: playerSets.map(({ name, species, level, nature, ability, item, moves }) => ({
          name, species, level, nature, ability, item, moves,
          shopSource: item ? getTeamCheckShopHeldItemSource(moveId(item), battle.trainer.order) : null,
        })),
        partnerTeam: partnerSets.map(({ name, species, level, nature, ability, item, moves }) => ({
          name, species, level, nature, ability, item, moves,
        })),
        opponentTeam: opponentTeam.map(({ species, level, nature, ability, item, moves }) => ({
          species, level, nature, ability, item, moves,
        })),
        carryoverState: {
          before: snapshotState(battleState),
          after: snapshotState(nextState),
        },
      } } : {}),
    };
  };
}
