import { rrDex } from '@/vendor/rrshowdown/gen9rr';
import { calculateRrCalcMoveDamage, getTeamCheckMoveMetadata, getTeamCheckTypeEffectiveness } from './team-check-move-data';
import type { RadicalRedBattleSide, RadicalRedChoicePolicy } from './team-check-sim-engine';

/**
 * Reverse-engineered Radical Red trainer-AI approximation.
 *
 * Reference: https://github.com/senorale/radical-red-battle-ai
 * That research project documents decompiled move/switch scoring and labels
 * later-game and doubles behavior as beta/hypothesis. This policy uses the
 * documented scoring signals with the live RR battle state and RRCalc damage;
 * it is not claimed to be a byte-for-byte ROM AI emulator.
 */
/** Radical Red's KO estimator: max damage roll, then floor(max × 93%). */
export function estimateRadicalRedTrainerAiDamage(maxDamageRoll: number): number {
  if (!Number.isFinite(maxDamageRoll) || maxDamageRoll <= 0) return 0;
  return Math.floor(maxDamageRoll * 93 / 100);
}

export { RR_TRAINER_AI_MODEL } from './team-check-ai-model';

type HardcoreSwitchState = {
  counter: number;
  lastTurn: number;
  faintedCount: number;
  lastSwitchedOut: any[];
  lastSwitchTurn: number;
};
const hardcoreSwitchStates = new WeakMap<object, HardcoreSwitchState>();

function countFaintedPokemon(battle: any): number {
  return (battle?.sides ?? []).reduce((sum: number, side: any) =>
    sum + (side?.pokemon ?? []).filter((pokemon: any) => pokemon?.fainted || pokemon?.hp <= 0).length, 0);
}

export function getHardcoreRepickChance(counter: number): [number, number] | null {
  if (counter >= 16) return [1, 2];
  if (counter >= 12) return [1, 3];
  if (counter >= 9) return [1, 4];
  return null;
}

/**
 * Hardcore re-pick: after a player switch, RR may discard the trainer's
 * preselected move and choose again against the incoming Pokemon. The
 * counter/probability behavior is source-derived and remains beta because
 * the public reverse-engineering notes have not validated it in late-game
 * Hardcore boss battles.
 */
export function mergeHardcoreRepickChoices(
  originalChoice: string,
  repickedChoice: string,
  pursuitChoices: Set<number>,
): string {
  const originalParts = originalChoice.split(',').map((choice) => choice.trim());
  const repickedParts = repickedChoice.split(',').map((choice) => choice.trim());
  return originalParts.map((choice, index) =>
    /^switch\s+\d+/.test(choice) || pursuitChoices.has(index)
      ? choice
      : (repickedParts[index] ?? choice),
  ).join(', ');
}

function maybeHardcoreRepick(
  request: any,
  side: RadicalRedBattleSide,
  battle: any,
  originalChoice: string | null,
): string | null {
  if (side !== 'p2' || !battle?.teamCheckHardcore || battle?.teamCheckPendingPlayerSwitchWasForced || !Array.isArray(request.active)) return originalChoice;
  const pendingPlayerChoice = String(battle?.teamCheckPendingPlayerChoice ?? '');
  const playerChoices = pendingPlayerChoice.split(',').map((choice: string) => choice.trim());
  const turn = Number(battle?.turn ?? 0);
  const faintedCount = countFaintedPokemon(battle);
  let state = hardcoreSwitchStates.get(battle);
  if (!state) {
    state = { counter: 0, lastTurn: turn, faintedCount, lastSwitchedOut: [], lastSwitchTurn: -1 };
    hardcoreSwitchStates.set(battle, state);
  }
  if (turn > state.lastTurn) state.counter = Math.max(0, state.counter - (turn - state.lastTurn));
  if (faintedCount > state.faintedCount) {
    state.counter = 0;
    state.lastSwitchedOut = [];
  }
  state.lastTurn = turn;
  state.faintedCount = faintedCount;
  if (!playerChoices.some((choice: string) => /^switch\s+\d+/.test(choice)) || !originalChoice) return originalChoice;

  const trainerChoices = originalChoice.split(',').map((choice) => choice.trim());
  const trainerAlsoSwitches = trainerChoices.some((choice) => /^switch\s+\d+/.test(choice));
  const pursuitChoices = new Set<number>(
    trainerChoices.flatMap((choice, index) => isPursuitMoveChoice(request, choice, index) ? [index] : []),
  );
  const trainerHasMoveToRepick = trainerChoices.some((choice, index) =>
    /^move\s+\d+/.test(choice) && !pursuitChoices.has(index),
  );
  if (!trainerHasMoveToRepick) return originalChoice;

  const playerSide = battle?.sides?.[0];
  const replacements: Array<{ activeIndex: number; pokemon: any }> = [];
  for (let activeIndex = 0; activeIndex < playerChoices.length; activeIndex += 1) {
    const switchMatch = playerChoices[activeIndex].match(/^switch\s+(\d+)/);
    if (!switchMatch) continue;
    const slot = Number(switchMatch[1]) - 1;
    const incoming = playerSide?.pokemon?.[slot];
    const outgoing = playerSide?.active?.[activeIndex];
    if (!incoming || !outgoing || incoming.fainted || incoming.hp <= 0) continue;
    replacements.push({ activeIndex, pokemon: incoming });
  }
  if (!replacements.length) return originalChoice;

  const switchedBack = replacements.some(({ activeIndex, pokemon }) =>
    state!.lastSwitchTurn === turn - 1 && state!.lastSwitchedOut[activeIndex] === pokemon,
  );
  if (!trainerAlsoSwitches) state.counter += replacements.length * 3;
  for (const { activeIndex } of replacements) {
    state.lastSwitchedOut[activeIndex] = playerSide.active[activeIndex];
  }
  state.lastSwitchTurn = turn;

  const chance = getHardcoreRepickChance(state.counter);
  let shouldRepick = switchedBack;
  if (!shouldRepick && chance) {
    const [numerator, denominator] = chance;
    if (typeof battle.randomChance === 'function') shouldRepick = battle.randomChance(numerator, denominator);
    else if (typeof battle.prng?.randomChance === 'function') shouldRepick = battle.prng.randomChance(numerator, denominator);
    else shouldRepick = ((turn + state.counter + replacements.length) % denominator) < numerator;
  }
  if (!shouldRepick) return originalChoice;

  const repickBattle = Object.create(Object.getPrototypeOf(battle));
  Object.assign(repickBattle, battle);
  repickBattle.sides = [...battle.sides];
  repickBattle.sides[0] = { ...playerSide, active: [...playerSide.active] };
  for (const { activeIndex, pokemon } of replacements) {
    repickBattle.sides[0].active[activeIndex] = pokemon;
  }
  const repickedChoice = chooseAction(request, 'p2', repickBattle, true);
  return mergeHardcoreRepickChoices(originalChoice, String(repickedChoice ?? ''), pursuitChoices);
}

export type CandidateMove = {
  choice: string;
  score: number;
  maxDamage: number;
  targetIndex: number | null;
  targetedDamage: Array<{ targetIndex: number; damage: number }>;
  moveId: string;
  randomTarget: boolean;
  partnerTarget?: boolean;
};

function id(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function getEffectiveAbility(
  pokemon: any,
  battle: any,
  additionalActive: any[] = [],
): string {
  if (!pokemon || pokemon.fainted || Number(pokemon.hp ?? 1) <= 0) return 'none';
  const active = [
    ...(battle?.sides ?? []).flatMap((side: any) => side?.active ?? []),
    ...(pokemon?.side?.active ?? []),
    ...additionalActive,
  ].filter((entry: any, index: number, all: any[]) =>
    entry && all.indexOf(entry) === index && !entry.fainted && Number(entry.hp ?? 1) > 0,
  );
  const neutralizingGasActive = active.some((entry: any) =>
    !entry.abilityState?.suppressed && !entry.volatiles?.gastroacid &&
    id(String(entry.ability ?? '')) === 'neutralizinggas',
  );
  const abilityId = id(String(pokemon.ability ?? ''));
  if (pokemon.abilityState?.suppressed || pokemon.volatiles?.gastroacid ||
      (neutralizingGasActive && abilityId !== 'neutralizinggas')) return 'none';
  return String(pokemon.ability ?? 'none');
}

// These fixed-damage and half-HP families are resolved explicitly below.
// Stateful damage families remain unsupported until their battle history is modeled.
const RR_CALC_ZERO_POWER_DAMAGE_MOVE_IDS = new Set([
  'finalgambit', 'guardianofalola', 'seismictoss', 'nightshade', 'dragonrage', 'sonicboom',
  'superfang', 'endeavor', 'psywave', 'fissure', 'guillotine', 'horndrill', 'sheercold',
  'naturesmadness', 'ruination',
]);
const RR_CALC_UNSUPPORTED_DAMAGE_MOVE_IDS = new Set([
  'counter', 'mirrorcoat', 'metalburst', 'bide',
  // These require party state, hit history, PP, turn history, or random power
  // that is not supplied to the single-action RRCalc resolver.
  'beatup', 'rollout', 'iceball', 'furycutter', 'echoedvoice', 'ragefist', 'lastrespects',
  'trumpcard', 'spitup', 'magnitude', 'revenge', 'avalanche', 'retaliate', 'round',
  'fusionbolt', 'fusionflare', 'assurance', 'waterpledge', 'firepledge', 'grasspledge',
]);

export function isRrCalcDamageMove(move: any): boolean {
  const moveId = id(String(move?.id ?? move?.name ?? ''));
  if (!move || move.exists === false || id(String(move.category ?? '')) === 'status' || RR_CALC_UNSUPPORTED_DAMAGE_MOVE_IDS.has(moveId)) return false;
  return Number(move.basePower ?? 0) > 0 || RR_CALC_ZERO_POWER_DAMAGE_MOVE_IDS.has(moveId);
}

/** Identify a selected Pursuit move so Hardcore anti-switch logic leaves it intact. */
export function isPursuitMoveChoice(request: any, choice: string, activeIndex = 0): boolean {
  const match = choice.match(/^move\s+(\d+)/i);
  if (!match) return false;
  const selectedMove = request?.active?.[activeIndex]?.moves?.[Number(match[1]) - 1];
  return id(String(selectedMove?.id ?? '')) === 'pursuit';
}

function sideIndex(side: RadicalRedBattleSide): number {
  return side === 'p1' ? 0 : 1;
}

export function isPartnerControlledPokemon(pokemon: any): boolean {
  return String(pokemon?.set?.name ?? '').startsWith('partner-');
}

/** Keep player and tag-partner replacements in their own three-Pokémon parties. */
export function getOwnedBenchCandidates(
  party: any[],
  active: any,
  activePartyMembers: Set<any>,
  separatePartnerParty: boolean,
  usedSwitches: Set<number> = new Set(),
): Array<{ pokemon: any; index: number }> {
  const activeIsPartner = isPartnerControlledPokemon(active);
  return party.map((pokemon, index) => ({ pokemon, index })).filter(({ pokemon, index }) =>
    !activePartyMembers.has(pokemon) &&
    !pokemon?.fainted &&
    Number(pokemon?.hp ?? 0) > 0 &&
    !usedSwitches.has(index) &&
    (!separatePartnerParty || isPartnerControlledPokemon(pokemon) === activeIsPartner),
  );
}

function pokemonName(pokemon: any): string {
  return pokemon?.species?.name ?? pokemon?.name ?? 'Unknown';
}

function pokemonStat(pokemon: any, stat: string): number {
  // Test doubles and detached data objects may safely provide a getStat
  // function. A live Showdown Pokemon has a battle/side reference; its
  // getStat() dispatches battle events and can recursively request moves.
  if (!pokemon?.battle && !pokemon?.side?.battle && typeof pokemon?.getStat === 'function') {
    try {
      return Number(pokemon.getStat(stat));
    } catch {
      // Fall through to the event-free stored-stat estimate.
    }
  }
  const base = Number(pokemon?.storedStats?.[stat] ?? pokemon?.stats?.[stat] ?? 0);
  if (!Number.isFinite(base) || base <= 0) return 0;
  const stage = Math.max(-6, Math.min(6, Number(pokemon?.boosts?.[stat] ?? 0)));
  const boosted = stage >= 0
    ? base * (2 + stage) / 2
    : base * 2 / (2 - stage);
  return Math.floor(boosted);
}

/** Return the move forced by a lock-in volatile, if one is active. */
export function getForcedMoveId(pokemon: any): string | null {
  const volatiles = pokemon?.volatiles ?? {};
  const forcedMove = volatiles.lockedmove?.move ??
    volatiles.twoturnmove?.move ??
    volatiles.choicelock?.move ??
    volatiles.encore?.move;
  return forcedMove ? id(String(forcedMove)) : null;
}

/** Move slots must have PP, be enabled, and respect any active move lock. */
export function getUsableMoveSlots(pokemon: any): any[] {
  const slots = (pokemon?.moveSlots ?? []).filter((slot: any) =>
    Number(slot?.pp ?? 0) > 0 && !slot?.disabled,
  );
  const forcedMoveId = getForcedMoveId(pokemon);
  if (!forcedMoveId) return slots;
  return slots.filter((slot: any) => id(String(slot?.id ?? slot?.move ?? '')) === forcedMoveId);
}

function getFieldOptions(
  battle: any,
  attacker: any,
  defender: any,
  defenderSwitching?: 'in' | 'out',
): any {
  const weatherNames: Record<string, string> = {
    raindance: 'Rain',
    primordialsea: 'Rain',
    sunnyday: 'Sun',
    desolateland: 'Sun',
    sandstorm: 'Sand',
    hail: 'Hail',
    snowscape: 'Snow',
  };
  const terrainNames: Record<string, string> = {
    electricterrain: 'Electric',
    grassyterrain: 'Grassy',
    mistyterrain: 'Misty',
    psychicterrain: 'Psychic',
  };
  const hasAbility = (pokemon: any, ability: string) =>
    id(getEffectiveAbility(pokemon, battle, defenderSwitching === 'in' ? [defender] : [])) === id(ability);
  const hasActiveAllyAbility = (side: any, actor: any, ability: string) =>
    (side?.active ?? []).some((pokemon: any) => pokemon !== actor && hasAbility(pokemon, ability));
  const allActive = [
    ...(attacker?.side?.active ?? []),
    ...(defender?.side?.active ?? []),
    attacker,
    ...(defenderSwitching === 'in' ? [defender] : []),
  ].filter((pokemon: any, index: number, all: any[]) => pokemon && all.indexOf(pokemon) === index);
  const anyActiveAbility = (ability: string) => allActive.some((pokemon: any) => hasAbility(pokemon, ability));
  const sideOptions = (side: any, actor: any, isDefenderSide: boolean) => {
    const conditions = side?.sideConditions ?? {};
    return {
      isSR: Boolean(conditions.stealthrock),
      spikes: Number(conditions.spikes?.layers ?? conditions.spikes ?? 0),
      isReflect: Boolean(conditions.reflect),
      isLightScreen: Boolean(conditions.lightscreen),
      isAuroraVeil: Boolean(conditions.auroraveil),
      isTailwind: Boolean(conditions.tailwind),
      isHelpingHand: !isDefenderSide && Boolean(actor?.volatiles?.helpinghand),
      isFlowerGift: !isDefenderSide && hasActiveAllyAbility(side, actor, 'Flower Gift'),
      isBattery: !isDefenderSide && hasActiveAllyAbility(side, actor, 'Battery'),
      isPowerSpot: !isDefenderSide && hasActiveAllyAbility(side, actor, 'Power Spot'),
      isFriendGuard: isDefenderSide && hasActiveAllyAbility(side, actor, 'Friend Guard'),
      isForesight: isDefenderSide && Boolean(actor?.volatiles?.foresight || actor?.volatiles?.miracleeye),
      isProtected: isDefenderSide && Boolean(actor?.volatiles?.protect),
      isSeeded: Boolean(actor?.volatiles?.leechseed),
      isSwitching: isDefenderSide ? defenderSwitching : undefined,
    };
  };
  return {
    gameType: battle?.gameType === 'doubles' ? 'Doubles' : 'Singles',
    weather: weatherNames[battle?.field?.weather] ?? undefined,
    terrain: terrainNames[battle?.field?.terrain] ?? undefined,
    isGravity: Boolean(battle?.field?.pseudoWeather?.gravity),
    isMagicRoom: Boolean(battle?.field?.pseudoWeather?.magicroom),
    isWonderRoom: Boolean(battle?.field?.pseudoWeather?.wonderroom),
    isAuraBreak: anyActiveAbility('Aura Break'),
    isFairyAura: anyActiveAbility('Fairy Aura'),
    isDarkAura: anyActiveAbility('Dark Aura'),
    isBeadsOfRuin: anyActiveAbility('Beads of Ruin'),
    isSwordOfRuin: anyActiveAbility('Sword of Ruin'),
    isTabletsOfRuin: anyActiveAbility('Tablets of Ruin'),
    isVesselOfRuin: anyActiveAbility('Vessel of Ruin'),
    attackerSide: sideOptions(attacker?.side, attacker, false),
    defenderSide: sideOptions(defender?.side, defender, true),
  };
}

/** Approximate fallback damage is intentionally not used for strategic decisions. */
export function getDamage(
  attacker: any,
  defender: any,
  moveName: string,
  battle: any,
  options: { defenderSwitching?: 'in' | 'out'; predictedDefenderMove?: any | null; skipTurnOrder?: boolean } = {},
): {
  min: number; max: number; accuracy: number; effectiveness: number; type: string;
} | null {
  const metadata = getTeamCheckMoveMetadata(moveName);
  const moveId = id(String(metadata?.id ?? moveName));
  if (!metadata || metadata.category === 'status' ||
      RR_CALC_UNSUPPORTED_DAMAGE_MOVE_IDS.has(moveId) ||
      (metadata.power <= 0 && !RR_CALC_ZERO_POWER_DAMAGE_MOVE_IDS.has(moveId))) return null;
  const attackerSet = attacker?.set ?? {};
  const defenderSet = defender?.set ?? {};
  const fixedMove = rrDex.moves.get(moveName);
  const attackerLevel = Math.max(1, Number(attacker?.level ?? 1));
  const defenderLevel = Math.max(1, Number(defender?.level ?? 1));
  const fixedDamage = (() => {
    const targetHp = Math.max(0, Number(defender?.hp ?? 0));
    const attackerHp = Math.max(0, Number(attacker?.hp ?? 0));
    switch (moveId) {
      case 'seismictoss':
      case 'nightshade':
        return { min: attackerLevel, max: attackerLevel };
      case 'dragonrage':
        return { min: 40, max: 40 };
      case 'sonicboom':
        return { min: 20, max: 20 };
      case 'finalgambit':
        return { min: attackerHp, max: attackerHp };
      case 'guardianofalola': {
        const damage = Math.floor(targetHp * 3 / 4);
        return { min: damage, max: damage };
      }
      case 'superfang':
      case 'naturesmadness':
      case 'ruination': {
        const damage = Math.floor(targetHp / 2);
        return { min: damage, max: damage };
      }
      case 'endeavor': {
        const damage = Math.max(0, targetHp - attackerHp);
        return { min: damage, max: damage };
      }
      case 'psywave':
        return {
          min: Math.max(1, Math.floor(attackerLevel / 2)),
          max: Math.max(1, Math.floor(attackerLevel * 1.5)),
        };
      case 'fissure':
      case 'guillotine':
      case 'horndrill':
      case 'sheercold':
        return { min: targetHp, max: targetHp };
      default:
        return null;
    }
  })();
  if (fixedDamage !== null) {
    const canonicalFixedType: Record<string, string> = {
      seismictoss: 'Fighting',
      nightshade: 'Ghost',
      dragonrage: 'Dragon',
      sonicboom: 'Normal',
      finalgambit: 'Fighting',
      guardianofalola: 'Fairy',
      superfang: 'Normal',
      endeavor: 'Normal',
      psywave: 'Psychic',
      fissure: 'Ground',
      guillotine: 'Normal',
      horndrill: 'Normal',
      sheercold: 'Ice',
      naturesmadness: 'Fairy',
      ruination: 'Dark',
    };
    const canonicalFixedAccuracy: Record<string, number> = {
      seismictoss: 100,
      nightshade: 100,
      dragonrage: 100,
      sonicboom: 90,
      finalgambit: 100,
      guardianofalola: 100,
      superfang: 90,
      endeavor: 100,
      psywave: 100,
      fissure: 30,
      guillotine: 30,
      horndrill: 30,
      sheercold: 20,
      naturesmadness: 90,
      ruination: 90,
    };
    let fixedAccuracy = canonicalFixedAccuracy[moveId] ??
      metadata.accuracy ??
      (typeof fixedMove?.accuracy === 'number' ? fixedMove.accuracy :
        fixedMove?.accuracy === true ? 100 : null);
    const ohkoMove = ['fissure', 'guillotine', 'horndrill', 'sheercold'].includes(moveId);
    if (ohkoMove) {
      if (attackerLevel < defenderLevel) {
        fixedAccuracy = 0;
      } else {
        const noGuard = id(getEffectiveAbility(attacker, battle)) === 'noguard' ||
          id(getEffectiveAbility(defender, battle)) === 'noguard';
        const lockOn = Boolean(attacker?.volatiles?.lockon || attacker?.volatiles?.mindreader);
        fixedAccuracy = noGuard || lockOn
          ? 100
          : Math.max(0, Math.min(100,
              Number(fixedAccuracy ?? 0) + attackerLevel - defenderLevel,
            ));
      }
    }
    const fixedType = canonicalFixedType[moveId] || metadata.type || fixedMove?.type;
    if (!fixedType || fixedAccuracy === null || fixedAccuracy === undefined) return null;
    const defenderTypes = getSafePokemonTypes(defender);
    const canonicalDefenderTypes = rrDex.species.get(pokemonName(defender))?.types ?? [];
    const resolvedDefenderTypes = defenderTypes.length ? defenderTypes : canonicalDefenderTypes;
    const effectiveness = getTeamCheckTypeEffectiveness(fixedType, resolvedDefenderTypes);
    const typeImmune = typeof effectiveness === 'number' && effectiveness === 0;
    const abilityBlocked = isMoveAbsorbedByAbility(
      defender, fixedMove ?? { type: fixedType }, battle, attacker, fixedType,
    );
    const ohkoBlocked = ohkoMove && (
      id(getEffectiveAbility(defender, battle)) === 'sturdy' ||
      (moveId === 'sheercold' && resolvedDefenderTypes.includes('Ice'))
    );
    const wonderGuardBlocked = id(getEffectiveAbility(defender, battle)) === 'wonderguard' &&
      !(typeof effectiveness === 'number' && effectiveness > 1) &&
      moveId !== 'guardianofalola';
    const blocked = fixedAccuracy <= 0 || typeImmune || abilityBlocked || ohkoBlocked || wonderGuardBlocked;
    return {
      min: blocked ? 0 : fixedDamage.min,
      max: blocked ? 0 : fixedDamage.max,
      accuracy: fixedAccuracy,
      effectiveness: blocked || fixedDamage.max <= 0 ? 0 : 1,
      type: fixedType,
    };
  }
  try {
    const rrField = getFieldOptions(battle, attacker, defender, options.defenderSwitching);
    const rrMove = rrDex.moves.get(moveName);
    // Secondary AI viability checks compare raw damage thresholds only.
    // Skipping turn-order resolution here avoids recursively dispatching
    // battle events while the trainer is already constructing its move request.
    const moveOrder = !options.skipTurnOrder && rrMove?.exists
      ? actsBefore(attacker, rrMove, defender, battle, options.predictedDefenderMove)
      : null;
    if (moveOrder !== null) rrField.turnOrder = moveOrder ? 'first' : 'last';
    const result = calculateRrCalcMoveDamage({
      attacker: {
        species: pokemonName(attacker),
        level: Number(attacker.level),
        ability: rrDex.abilities.get(getEffectiveAbility(attacker, battle, options.defenderSwitching === 'in' ? [defender] : []))?.name ?? getEffectiveAbility(attacker, battle, options.defenderSwitching === 'in' ? [defender] : []),
        item: attacker.item ? (rrDex.items.get(attacker.item)?.name ?? String(attacker.item)) : undefined,
        nature: attackerSet.nature ?? 'Serious',
        ivs: attackerSet.ivs,
        evs: attackerSet.evs,
        boosts: attacker.boosts,
        status: attacker.status || undefined,
        curHP: typeof attacker?.hp === 'number' ? attacker.hp : undefined,
      },
      defender: {
        species: pokemonName(defender),
        level: Number(defender.level),
        ability: rrDex.abilities.get(getEffectiveAbility(defender, battle, options.defenderSwitching === 'in' ? [defender] : []))?.name ?? getEffectiveAbility(defender, battle, options.defenderSwitching === 'in' ? [defender] : []),
        item: defender.item ? (rrDex.items.get(defender.item)?.name ?? String(defender.item)) : undefined,
        nature: defenderSet.nature ?? 'Serious',
        ivs: defenderSet.ivs,
        evs: defenderSet.evs,
        boosts: defender.boosts,
        status: defender.status || undefined,
        curHP: typeof defender?.hp === 'number' ? defender.hp : undefined,
      },
      moveName,
      field: rrField,
    });
    const effectiveness = result.typeEffectiveness;
    // Missing calculator effectiveness/accuracy data is not neutral damage or guaranteed accuracy.
    if (effectiveness === null || metadata.accuracy === null) return null;
    return {
      min: result.minDamage,
      max: result.maxDamage,
      accuracy: metadata.accuracy,
      effectiveness,
      type: result.moveType,
    };
  } catch {
    // Unknown RRCalc interactions must not be replaced with an approximate result.
    return null;
  }
}

/** CFRU item-quality table for Trick and Switcheroo. */
export function getRadicalRedTrickMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
): number {
  const moveId = id(String(move?.id ?? move?.name ?? ''));
  if (!['trick', 'switcheroo'].includes(moveId)) return 0;
  const itemId = id(String(attacker?.item ?? ''));
  const targetItemId = id(String(target?.item ?? ''));
  if (!itemId || isRadicalRedItemUnremovable(itemId, rrDex.items.get(itemId)) ||
      (targetItemId && isRadicalRedItemUnremovable(targetItemId, rrDex.items.get(targetItemId)))) {
    return -8;
  }

  const attackerAbility = id(getEffectiveAbility(attacker, battle));
  const targetAbility = id(getEffectiveAbility(target, battle));
  const targetTypes = getSafePokemonTypes(target);
  const targetMoves = getUsableMoveSlots(target).map((slot: any) => rrDex.moves.get(slot.id));
  const hasPhysicalMove = targetMoves.some((candidate: any) =>
    String(candidate?.category ?? '').toLowerCase() === 'physical',
  );
  const hasSpecialMove = targetMoves.some((candidate: any) =>
    String(candidate?.category ?? '').toLowerCase() === 'special',
  );
  const targetCanBePoisoned = !target?.status &&
    !targetTypes.some((type) => ['Poison', 'Steel'].includes(type)) &&
    !['immunity', 'pastelveil', 'purifyingsalt', 'poisonheal', 'toxicboost', 'quickfeet'].includes(targetAbility) &&
    !target?.side?.sideConditions?.safeguard &&
    !(id(String(battle?.field?.terrain ?? '')) === 'mistyterrain' &&
      isStaticGroundedForSwitch(target, battle));
  const targetCanBeBurned = !target?.status && !targetTypes.includes('Fire') &&
    !['waterveil', 'waterbubble', 'thermalexchange', 'purifyingsalt', 'guts', 'flareboost', 'quickfeet'].includes(targetAbility) &&
    !target?.side?.sideConditions?.safeguard &&
    !(id(String(battle?.field?.terrain ?? '')) === 'mistyterrain' &&
      isStaticGroundedForSwitch(target, battle));

  if (itemId === 'choicescarf') return 2;
  if (itemId === 'choiceband') return hasPhysicalMove ? 0 : 2;
  if (itemId === 'choicespecs') return hasSpecialMove ? 0 : 2;
  if (itemId === 'toxicorb') {
    return ['poisonheal', 'toxicboost', 'quickfeet', 'magicguard'].includes(attackerAbility)
      ? 0 : targetCanBePoisoned ? 2 : -8;
  }
  if (itemId === 'flameorb') {
    return ['guts', 'flareboost', 'quickfeet', 'magicguard'].includes(attackerAbility)
      ? 0 : targetCanBeBurned ? 2 : -8;
  }
  if (itemId === 'blacksludge') return targetTypes.includes('Poison') ? 0 : 3;
  if (itemId === 'laggingtail' || itemId === 'stickybarb') return 3;
  if (itemId === 'ironball') {
    const targetHasFling = targetMoves.some((candidate: any) => id(String(candidate?.id)) === 'fling');
    const targetIsAirborne = targetTypes.includes('Flying') ||
      targetAbility === 'levitate' || Boolean(target?.volatiles?.magnetrise);
    return targetIsAirborne && !targetHasFling ? 2 : 0;
  }
  if (itemId === 'utilityumbrella') {
    const weather = id(String(battle?.field?.weather ?? ''));
    if ((targetAbility === 'swiftswim' && weather === 'raindance') ||
        (targetAbility === 'chlorophyll' && weather === 'sunnyday') ||
        (targetAbility === 'flowergift' && weather === 'sunnyday')) return 3;
  }
  if (itemId === 'assaultvest' && targetMoves.some((candidate: any) =>
    String(candidate?.category ?? '').toLowerCase() === 'status',
  )) return 2;
  return -8;
}

/** CFRU weather-move viability, including team ability/move synergy. */
export function getRadicalRedWeatherMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
): number {
  const moveId = id(String(move?.id ?? move?.name ?? ''));
  const weatherByMove: Record<string, string> = {
    raindance: 'raindance',
    sunnyday: 'sunnyday',
    sandstorm: 'sandstorm',
    hail: 'hail',
    snowscape: 'snow',
  };
  const weather = weatherByMove[moveId];
  if (!weather) return 0;
  const currentWeather = id(String(battle?.field?.weather ?? ''));
  if (currentWeather === weather || (weather === 'snow' && currentWeather === 'hail')) return -8;

  const ability = id(getEffectiveAbility(attacker, battle));
  const item = id(String(attacker?.item ?? ''));
  const ownTypes = getSafePokemonTypes(attacker);
  const ownMoves = getUsableMoveSlots(attacker).map((slot: any) => rrDex.moves.get(slot.id));
  const foeMoves = getUsableMoveSlots(target).map((slot: any) => rrDex.moves.get(slot.id));
  const ownMoveIds = new Set(ownMoves.map((candidate: any) => id(String(candidate?.id))));
  const hasOwnMoveType = (type: string) => ownMoves.some((candidate: any) =>
    id(String(candidate?.type ?? '')) === id(type),
  );
  const targetHasMove = (moveId: string) => foeMoves.some((candidate: any) =>
    id(String(candidate?.id ?? '')) === moveId,
  );
  let synergy = false;

  if (weather === 'raindance') {
    synergy = ['swiftswim', 'forecast', 'hydration', 'raindish', 'dryskin'].includes(ability) ||
      ownMoveIds.has('thunder') || ownMoveIds.has('hurricane') || ownMoveIds.has('weatherball') ||
      hasOwnMoveType('Water') || targetHasMove('morningsun') || item === 'damprock';
    if (item === 'utilityumbrella') synergy = false;
  } else if (weather === 'sunnyday') {
    synergy = ['chlorophyll', 'flowergift', 'forecast', 'leafguard', 'solarpower', 'harvest'].includes(ability) ||
      ownMoveIds.has('solarbeam') || ownMoveIds.has('morningsun') || ownMoveIds.has('weatherball') ||
      ownMoveIds.has('growth') || hasOwnMoveType('Fire') || targetHasMove('thunder') || item === 'heatrock';
    if (item === 'utilityumbrella') synergy = false;
  } else if (weather === 'sandstorm') {
    synergy = ['sandveil', 'sandrush', 'sandforce', 'overcoat', 'magicguard'].includes(ability) ||
      ownTypes.some((type) => ['Rock', 'Steel', 'Ground'].includes(type)) ||
      ownMoveIds.has('shoreup') || ownMoveIds.has('weatherball') || item === 'smoothrock';
  } else {
    if (ownMoveIds.has('auroraveil')) {
      if (battle?.gameType === 'doubles' &&
          getRadicalRedDoublesAiRole(attacker, battle) === 'team-support') return 17;
      if (getRadicalRedSinglesAiRole(attacker, battle) === 'screens-support') return 8;
    }
    synergy = ['snowcloak', 'slushrush', 'icebody', 'forecast', 'magicguard', 'overcoat'].includes(ability) ||
      ownMoveIds.has('blizzard') || ownMoveIds.has('auroraveil') ||
      ownMoveIds.has('weatherball') || targetHasMove('morningsun') || item === 'icyrock';
  }

  if (!synergy) return -8;
  if (battle?.gameType === 'doubles') {
    const doublesRole = getRadicalRedDoublesAiRole(attacker, battle);
    if (doublesRole === 'team-support') return 17;
    if (doublesRole === 'setup-attacker') return 9;
  }
  return getRadicalRedStatusViabilityBonus(attacker, target, battle, 2);
}

/** Toxic-specific status viability, including Corrosion and status-benefiting targets. */
export function getRadicalRedToxicMoveBonus(
  attacker: any,
  target: any,
  battle: any,
): number {
  const types = getSafePokemonTypes(target);
  const ability = id(getEffectiveAbility(target, battle));
  const attackerAbility = id(getEffectiveAbility(attacker, battle));
  const corrosion = attackerAbility === 'corrosion';
  const grounded = isStaticGroundedForSwitch(target, battle);
  const terrain = id(String(battle?.field?.terrain ?? ''));
  const weather = id(String(battle?.field?.weather ?? ''));
  if ((ability === 'hydration' && ['raindance', 'primordialsea'].includes(weather)) ||
      target?.status || target?.statusState?.status ||
      target?.volatiles?.substitute || target?.side?.sideConditions?.safeguard ||
      (terrain === 'mistyterrain' && grounded) ||
      ['immunity', 'pastelveil', 'purifyingsalt', 'magicguard', 'poisonheal',
        'toxicboost', 'guts', 'quickfeet', 'marvelscale', 'comatose'].includes(ability)) {
    return -8;
  }
  if (!corrosion && types.some((type) => ['Poison', 'Steel'].includes(type))) return -8;
  return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
}

/** Destiny Bond is valuable only when the predicted attack can trigger the faint. */
export function getRadicalRedDestinyBondBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
  predictedDefenderMove?: any,
): number {
  if (target?.volatiles?.destinybond) return -8;
  const trainerMovesFirst = actsBefore(attacker, move, target, battle, predictedDefenderMove);
  // CFRU uses the foe's strongest usable move for this threat check, even
  // though predicted move order still decides whether a 1HKO or 2HKO is needed.
  const canTriggerBond = trainerMovesFirst === true
    ? canTargetKnockOutTrainer(target, attacker, battle, 1)
    : canTargetKnockOutTrainer(target, attacker, battle, 2);
  return canTriggerBond
    ? getRadicalRedStatusViabilityBonus(attacker, target, battle, 3)
    : -8;
}

/** CFRU terrain-setting viability, including Yawn prevention and doubles partner support. */
export function getRadicalRedTerrainMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
): number {
  const moveId = id(String(move?.id ?? move?.name ?? ''));
  const terrainByMove: Record<string, string> = {
    electricterrain: 'electricterrain',
    grassyterrain: 'grassyterrain',
    mistyterrain: 'mistyterrain',
    psychicterrain: 'psychicterrain',
  };
  const terrain = terrainByMove[moveId];
  if (!terrain) return 0;
  if (id(String(battle?.field?.terrain ?? '')) === terrain) return -8;

  if (attacker?.volatiles?.yawn && isStaticGroundedForSwitch(attacker, battle) &&
      ['electricterrain', 'mistyterrain'].includes(terrain)) {
    return 9;
  }
  if (battle?.gameType === 'doubles') {
    const role = getRadicalRedDoublesAiRole(attacker, battle);
    if (role === 'setup-attacker') return 17;
    if (role === 'team-support' || role === 'utility') {
      const partnerHasExpandingForce = (attacker?.side?.active ?? []).some((pokemon: any) =>
        pokemon && pokemon !== attacker && !pokemon.fainted &&
        getUsableMoveSlots(pokemon).some((slot: any) => id(String(slot.id)) === 'expandingforce'),
      );
      if (partnerHasExpandingForce) return 15;
    }
  }
  return getRadicalRedStatusViabilityBonus(attacker, target, battle, 2);
}

/** Active-side average Speed used by the CFRU Trick Room and Tailwind checks. */
function getRadicalRedActiveSideAverageSpeed(pokemon: any, battle: any): number {
  const active = (pokemon?.side?.active ?? [pokemon]).filter((member: any) =>
    member && !member.fainted && Number(member.hp ?? 1) > 0,
  );
  if (!active.length) return pokemonStat(pokemon, 'spe');
  const speeds = active.map((member: any) =>
    getRadicalRedEffectiveSpeed(member, battle),
  );
  return Math.floor(speeds.reduce((sum: number, speed: number) => sum + speed, 0) / speeds.length);
}

/** CFRU field-effect move viability: Trick Room, Tailwind, Gravity, and Wonder Room. */
export function getRadicalRedFieldEffectMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
  predictedDefenderMove?: any,
): number {
  const moveId = id(String(move?.id ?? move?.name ?? ''));
  const pseudo = battle?.field?.pseudoWeather ?? {};
  const attackerAbility = id(getEffectiveAbility(attacker, battle));
  const attackerMoves = getUsableMoveSlots(attacker).map((slot: any) => rrDex.moves.get(slot.id));
  const targetMoves = getUsableMoveSlots(target).map((slot: any) => rrDex.moves.get(slot.id));

  if (moveId === 'trickroom') {
    if (pseudo.trickroom) {
      const ownSpeed = getRadicalRedActiveSideAverageSpeed(attacker, battle);
      const foeSpeed = getRadicalRedActiveSideAverageSpeed(target, battle);
      return ownSpeed < foeSpeed ? -10 : 0;
    }
    if (getRadicalRedActiveSideAverageSpeed(attacker, battle) >=
        getRadicalRedActiveSideAverageSpeed(target, battle)) return 0;
    const role = battle?.gameType === 'doubles'
      ? getRadicalRedDoublesAiRole(attacker, battle)
      : 'utility';
    return ['trick-room-setter', 'trick-room-attacker'].includes(role)
      ? 19
      : getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
  }

  if (moveId === 'tailwind') {
    if (attacker?.side?.sideConditions?.tailwind) return -8;
    if (battle?.gameType === 'doubles') {
      const role = getRadicalRedDoublesAiRole(attacker, battle);
      if (role === 'setup-attacker') {
        return pokemonStat(attacker, 'spe') < pokemonStat(target, 'spe') ? 18 : 0;
      }
      if (role === 'utility') return 11;
      if (role === 'team-support') return 18;
      return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
    }
    const role = getRadicalRedSinglesAiRole(attacker, battle);
    if (['screens-support', 'cleric', 'baton-pass-support', 'phazing-support'].includes(role)) {
      return getRadicalRedStatusViabilityBonus(attacker, target, battle, 2);
    }
    return getRadicalRedStatusViabilityBonus(attacker, target, battle, 1);
  }

  if (moveId === 'gravity') {
    if (!pseudo.gravity) {
      const lowAccuracySleep = attackerMoves.find((candidate: any) =>
        ['slp', 'yawn'].includes(id(String(candidate?.status ?? candidate?.volatileStatus ?? ''))) &&
        Number(candidate?.accuracy ?? 100) < 90,
      );
      if (lowAccuracySleep) return getRadicalRedSleepMoveBonus(lowAccuracySleep, attacker, target, battle);
      if (attackerAbility !== 'levitate' && !attacker?.volatiles?.magnetrise) {
        const lowAccuracyMove = attackerMoves.some((candidate: any) =>
          Number(candidate?.accuracy ?? 100) < 90 && candidate?.category !== 'Status',
        );
        return getRadicalRedStatusViabilityBonus(attacker, target, battle, lowAccuracyMove ? 2 : 1);
      }
      return 0;
    }
    return attackerAbility === 'levitate' || attacker?.volatiles?.magnetrise
      ? getRadicalRedStatusViabilityBonus(attacker, target, battle, 2)
      : 0;
  }

  if (moveId === 'wonderroom') {
    const hasPhysical = targetMoves.some((candidate: any) =>
      String(candidate?.category ?? '').toLowerCase() === 'physical',
    );
    const hasSpecial = targetMoves.some((candidate: any) =>
      String(candidate?.category ?? '').toLowerCase() === 'special',
    );
    const defense = pokemonStat(attacker, 'def');
    const specialDefense = pokemonStat(attacker, 'spd');
    if ((hasPhysical && defense < specialDefense) ||
        (hasSpecial && specialDefense < defense)) {
      return getRadicalRedStatusViabilityBonus(attacker, target, battle, 2);
    }
    return 0;
  }

  if (moveId === 'magicroom') {
    return getRadicalRedStatusViabilityBonus(attacker, target, battle, 1);
  }

  if (moveId === 'magnetrise') {
    if (attackerAbility === 'levitate' || attacker?.volatiles?.magnetrise ||
        !isStaticGroundedForSwitch(attacker, battle) ||
        !targetMoves.some((candidate: any) =>
          String(candidate?.category ?? '').toLowerCase() !== 'status' &&
          id(String(candidate?.type ?? '')) === 'ground')) return 0;
    const predictedType = id(String(predictedDefenderMove?.type ?? ''));
    const predictsGround = predictedType === 'ground';
    const weight = predictsGround &&
      actsBefore(attacker, move, target, battle, predictedDefenderMove) === true ? 3 :
      predictsGround ? 2 : 1;
    return getRadicalRedStatusViabilityBonus(attacker, target, battle, weight);
  }

  if (moveId === 'iondeluge') {
    if (!['voltabsorb', 'motordrive', 'lightningrod'].includes(attackerAbility) ||
        id(String(battle?.field?.pseudoWeather?.iondeluge ?? ''))) return 0;
    const predictedType = id(String(predictedDefenderMove?.type ?? ''));
    return predictedType === 'normal'
      ? getRadicalRedStatusViabilityBonus(attacker, target, battle, 2)
      : 0;
  }

  if (moveId === 'courtchange') {
    const own = attacker?.side?.sideConditions ?? {};
    const foe = target?.side?.sideConditions ?? {};
    if (attacker?.side === target?.side) return -10;
    const beneficial = ['reflect', 'lightscreen', 'auroraveil', 'safeguard', 'mist', 'tailwind'];
    const harmful = ['stealthrock', 'spikes', 'toxicspikes', 'stickyweb', 'steelsurge'];
    const ownHasBad = harmful.some((key) => Boolean(own[key]));
    const foeHasGood = beneficial.some((key) => Boolean(foe[key]));
    const foeHasBad = harmful.some((key) => Boolean(foe[key]));
    const ownHasGood = beneficial.some((key) => Boolean(own[key]));
    const helpsAttacker = ownHasBad || foeHasGood;
    const helpsDefender = foeHasBad || ownHasGood;
    if (helpsAttacker && !helpsDefender) {
      return getRadicalRedStatusViabilityBonus(attacker, target, battle, 2);
    }
    return -10;
  }
  return 0;
}

/** Role-aware scoring for status-locking moves based on the foe's last/predicted action. */
export function getRadicalRedLockMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
  predictedDefenderMove?: any,
): number {
  const moveId = id(String(move?.id ?? move?.name ?? ''));
  if (predictedDefenderMove === null) return -8;
  const targetItem = id(String(target?.item ?? ''));
  const mentalHerb = targetItem === 'mentalherb';
  const lastMoveId = id(String(
    target?.lastMove?.id ?? target?.lastMove?.name ??
    target?.lastMove ?? target?.lastMoveUsed?.id ?? target?.lastMoveUsed ?? '',
  ));
  const lastMove = lastMoveId ? rrDex.moves.get(lastMoveId) : null;
  const predictedMoveId = id(String(predictedDefenderMove?.id ?? predictedDefenderMove?.name ?? ''));
  const targetAlreadyHasVolatile = Boolean(target?.volatiles?.[moveId]);
  const choiceLocked = ['choiceband', 'choicespecs', 'choicescarf'].includes(targetItem) ||
    id(getEffectiveAbility(target, battle)) === 'gorillatactics' ||
    Boolean(target?.volatiles?.choicelock);

  if (moveId === 'taunt') {
    if (targetAlreadyHasVolatile || mentalHerb) return -8;
    const targetHasStatusMove = getUsableMoveSlots(target).some((slot: any) =>
      String(rrDex.moves.get(slot.id)?.category ?? '').toLowerCase() === 'status',
    );
    if (choiceLocked && !targetHasStatusMove) return -8;
    if (String(predictedDefenderMove?.category ?? '').toLowerCase() === 'status') {
      return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
    }
    return targetHasStatusMove
      ? getRadicalRedStatusViabilityBonus(attacker, target, battle, 2)
      : -5;
  }

  if (moveId === 'encore') {
    if (targetAlreadyHasVolatile || mentalHerb) return -8;
    const movesFirst = actsBefore(attacker, move, target, battle, predictedDefenderMove);
    if (movesFirst === true && lastMove &&
        (String(lastMove.category ?? '').toLowerCase() === 'status' ||
          (isRrCalcDamageMove(lastMove) &&
            getDamage(target, attacker, lastMove.name, battle, { skipTurnOrder: true })?.effectiveness === 0))) {
      return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
    }
    if (movesFirst !== true &&
        String(predictedDefenderMove?.category ?? '').toLowerCase() === 'status') {
      return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
    }
    return -8;
  }

  if (moveId === 'disable') {
    if (targetAlreadyHasVolatile || mentalHerb) return -8;
    const movesFirst = actsBefore(attacker, move, target, battle, predictedDefenderMove);
    if (movesFirst === true && lastMoveId && lastMove) {
      if (lastMoveId === predictedMoveId) {
        return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
      }
      const lastMoveDamage = isRrCalcDamageMove(lastMove)
        ? getDamage(target, attacker, lastMove.name, battle, { skipTurnOrder: true })
        : null;
      if (lastMoveDamage &&
          estimateRadicalRedTrainerAiDamage(lastMoveDamage.max) >= Number(attacker?.hp ?? Infinity)) {
        return getRadicalRedStatusViabilityBonus(attacker, target, battle, 2);
      }
    } else if (String(predictedDefenderMove?.category ?? '').toLowerCase() === 'status') {
      return getRadicalRedStatusViabilityBonus(attacker, target, battle, 1);
    }
    return -8;
  }

  if (moveId === 'torment') {
    if (targetAlreadyHasVolatile || mentalHerb) return -8;
    return choiceLocked ? getRadicalRedStatusViabilityBonus(attacker, target, battle, 2) : 0;
  }
  return 0;
}

/** CFRU ShouldPhaze: only force a switch when it removes a real threat or exploits hazards. */
export function getRadicalRedPhazingMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
): number {
  const moveId = id(String(move?.id ?? move?.name ?? ''));
  const isHaze = moveId === 'haze';
  const isClearSmog = moveId === 'clearsmog';
  const isPhazingMove = ['roar', 'whirlwind', 'dragontail', 'circlethrow'].includes(moveId);
  if (!isHaze && !isClearSmog && !isPhazingMove) return 0;
  if (target?.volatiles?.dynamax || target?.volatiles?.gigantamax) return isClearSmog ? 0 : -8;

  const boosts = target?.boosts ?? {};
  const hasUsefulBoost = Object.values(boosts).some((stage: any) => Number(stage) > 0);
  const ownDebuffs = Object.values(attacker?.boosts ?? {}).some((stage: any) => Number(stage) < 0);
  const attackerCanKo = getUsableMoveSlots(attacker).some((slot: any) => {
    const candidate = rrDex.moves.get(slot.id);
    if (id(String(slot.id)) === moveId || !isRrCalcDamageMove(candidate)) return false;
    const damage = getDamage(attacker, target, candidate.name, battle, { skipTurnOrder: true });
    return Boolean(damage && estimateRadicalRedTrainerAiDamage(damage.max) >= Number(target?.hp ?? Infinity));
  });
  if (attackerCanKo) return -8;

  if (isHaze || isClearSmog) {
    const partnerHasUsefulBoost = isHaze && battle?.gameType === 'doubles' &&
      (attacker?.side?.active ?? []).some((ally: any) =>
        ally && ally !== attacker && Number(ally.hp ?? 0) > 0 &&
        Object.values(ally.boosts ?? {}).some((stage: any) => Number(stage) > 0),
      );
    if (partnerHasUsefulBoost) {
      return ownDebuffs ? getRadicalRedStatusViabilityBonus(attacker, target, battle, 1) : -8;
    }
    if (!hasUsefulBoost) {
      return isHaze && ownDebuffs
        ? getRadicalRedStatusViabilityBonus(attacker, target, battle, 1)
        : isClearSmog ? 0 : -8;
    }
    if (battle?.gameType === 'doubles' && isHaze) {
      const doublesRole = getRadicalRedDoublesAiRole(attacker, battle);
      if (doublesRole === 'phazer') return 15;
      if (doublesRole === 'setup-attacker') return 12;
    }
    return getRadicalRedSinglesAiRole(attacker, battle) === 'phazing-support'
      ? 8 : getRadicalRedStatusViabilityBonus(attacker, target, battle, 2);
  }

  const perishSongTimer = Number(target?.volatiles?.perishsong?.[0] ??
    target?.volatiles?.perishsong?.turns ?? target?.perishSongTimer ?? 0);
  if (perishSongTimer === 1) return -8;

  const conditions = target?.side?.sideConditions ?? {};
  const hasEntryHazards = Boolean(conditions.stealthrock || conditions.stickyweb ||
    Number(conditions.spikes?.layers ?? conditions.spikes ?? 0) > 0 ||
    Number(conditions.toxicspikes?.layers ?? conditions.toxicspikes ?? 0) > 0);
  const role = getRadicalRedSinglesAiRole(attacker, battle);
  const isPhazer = role === 'phazing-support' ||
    getUsableMoveSlots(attacker).some((slot: any) => ['roar', 'whirlwind'].includes(id(String(slot.id))));
  if (battle?.gameType === 'doubles') {
    return isPhazer && (hasEntryHazards || hasUsefulBoost)
      ? getRadicalRedStatusViabilityBonus(attacker, target, battle, 3)
      : -8;
  }
  if (hasUsefulBoost || (isPhazer && hasEntryHazards)) {
    return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
  }
  return -8;
}

/** CFRU entry-hazard value, using known opposing party members when available. */
export function getRadicalRedEntryHazardBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
): number {
  const hazard = id(String(move?.sideCondition ?? ''));
  if (!['stealthrock', 'spikes', 'toxicspikes', 'stickyweb'].includes(hazard)) return 0;
  const targetConditions = target?.side?.sideConditions ?? {};
  const attackerConditions = attacker?.side?.sideConditions ?? {};
  if (hazard === 'stealthrock' && (targetConditions.stealthrock || attackerConditions.stealthrock)) return -8;
  if (hazard === 'stickyweb' && (targetConditions.stickyweb || attackerConditions.stickyweb)) return -8;
  if (hazard === 'spikes' &&
      (sideConditionLayers(target?.side, 'spikes') >= 3 || sideConditionLayers(attacker?.side, 'spikes') >= 3)) return -8;
  if (hazard === 'toxicspikes' &&
      (sideConditionLayers(target?.side, 'toxicspikes') >= 2 || sideConditionLayers(attacker?.side, 'toxicspikes') >= 2)) return -8;
  const recentTargetMoves = [
    ...(Array.isArray(target?.moveHistory) ? target.moveHistory : []),
    target?.lastMove,
    target?.lastMoveUsed,
  ];
  if (recentTargetMoves.some((recent: any) =>
    id(String(recent?.id ?? recent?.move ?? recent?.name ?? recent ?? '')) === 'magiccoat',
  )) return 0;

  const role = getRadicalRedSinglesAiRole(attacker, battle);
  if (role !== 'hazard-setter') {
    return getRadicalRedStatusViabilityBonus(attacker, target, battle, 2);
  }
  const party = target?.side?.pokemon;
  if (!Array.isArray(party)) {
    return getRadicalRedStatusViabilityBonus(attacker, target, battle, 2);
  }
  const living = party.filter((pokemon: any) =>
    pokemon && Number(pokemon.hp ?? 0) > 0 &&
    !pokemon.fainted && !pokemon.isEgg,
  );
  const activeFoes = target?.side?.active ?? [target];
  const reserveFoes = living.filter((pokemon: any) => !activeFoes.includes(pokemon));
  if (reserveFoes.length === 0) return 0;
  const canBeAffected = (pokemon: any) =>
    id(String(pokemon?.item ?? '')) !== 'heavydutyboots';
  const grounded = reserveFoes.filter((pokemon: any) =>
    isStaticGroundedForSwitch(pokemon, battle) && canBeAffected(pokemon),
  );

  if (hazard === 'stickyweb') {
    const attackerSpeed = getRadicalRedEffectiveSpeed(attacker, battle);
    const fasterFoeExists = grounded.some((pokemon: any) =>
      getSwitchInEffectiveSpeed(pokemon, battle) > attackerSpeed,
    );
    return fasterFoeExists ? 7 : 0;
  }
  if (hazard === 'toxicspikes') {
    // A grounded Poison type can absorb Toxic Spikes on entry, so do not
    // spend the setup turn if one is present in the opposing party.
    if (reserveFoes.some((pokemon: any) =>
      getSafePokemonTypes(pokemon).includes('Poison') &&
      isStaticGroundedForSwitch(pokemon, battle) && canBeAffected(pokemon),
    )) return 0;
    const susceptible = grounded.some((pokemon: any) => {
      const types = getSafePokemonTypes(pokemon);
      const ability = id(getEffectiveAbility(pokemon, battle));
      return !types.includes('Steel') &&
        !['immunity', 'pastelveil', 'purifyingsalt', 'comatose'].includes(ability);
    });
    return susceptible ? 5 : 0;
  }
  if (hazard === 'stealthrock') return reserveFoes.some(canBeAffected) ? 6 : 0;
  return grounded.length > 0 ? 4 : 0;
}

/** CFRU ShouldSetUpScreens: choose the screen that best matches the foe's real threat. */
export function getRadicalRedScreenMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
  predictedDefenderMove?: any,
): number {
  const moveId = id(String(move?.id ?? move?.name ?? ''));
  const screenId = moveId === 'reflect' ? 'reflect' :
    moveId === 'lightscreen' ? 'lightscreen' :
    moveId === 'auroraveil' ? 'auroraveil' : '';
  if (!screenId) return 0;
  const conditions = attacker?.side?.sideConditions ?? {};
  if (screenId === 'auroraveil') {
    const weather = id(String(battle?.field?.weather ?? ''));
    if (!['hail', 'snow'].includes(weather) ||
        conditions.auroraveil || (conditions.reflect && conditions.lightscreen)) return -8;
  } else {
    if (conditions[screenId] || conditions.auroraveil) return -8;
  }

  const activeOpponents = target?.side?.active ?? [];
  const opposingActive = [
    ...activeOpponents.filter((pokemon: any) =>
      pokemon && Number(pokemon.hp ?? 0) > 0,
    ),
    ...(activeOpponents.includes(target) ? [] :
      (target && Number(target.hp ?? 0) > 0 ? [target] : [])),
  ];
  const opposingMoves = opposingActive.flatMap((pokemon: any) =>
    getUsableMoveSlots(pokemon).map((slot: any) => rrDex.moves.get(slot.id)),
  ).filter((candidate: any) => isRrCalcDamageMove(candidate));
  const hasPhysical = opposingMoves.some((candidate: any) =>
    String(candidate.category ?? '').toLowerCase() === 'physical',
  );
  const hasSpecial = opposingMoves.some((candidate: any) =>
    String(candidate.category ?? '').toLowerCase() === 'special',
  );
  const role = getRadicalRedSinglesAiRole(attacker, battle);
  const doublesSupport = battle?.gameType === 'doubles' &&
    getRadicalRedDoublesAiRole(attacker, battle) === 'team-support';
  const roleBonus = doublesSupport ? 15 :
    (screenId === 'auroraveil' && role === 'screens-support' ? 8 :
      role === 'screens-support' ? 7 :
        getRadicalRedStatusViabilityBonus(attacker, target, battle, 2));
  if (screenId !== 'auroraveil' && !hasPhysical && !hasSpecial) return roleBonus;
  if (screenId !== 'auroraveil') {
    const wanted = screenId === 'reflect' ? 'physical' : 'special';
    const other = wanted === 'physical' ? 'special' : 'physical';
    const hasWanted = wanted === 'physical' ? hasPhysical : hasSpecial;
    const hasOther = other === 'physical' ? hasPhysical : hasSpecial;
    if (!hasWanted) return -8;
    if (hasOther) {
      const predictedCategory = String(predictedDefenderMove?.category ?? '').toLowerCase();
      if (predictedCategory === other) return -8;
      if (predictedCategory !== wanted) return 0;
    }
  }

  return roleBonus;
}

export function moveStatusScore(
  move: any, attacker: any, target: any, battle: any, predictedDefenderMove?: any,
): number {
  const targetTypes = getSafePokemonTypes(target);

  // Do not spend a turn on status moves that the target's ability or field
  // conditions make ineffective. These checks are deliberately limited to
  // mechanics represented by the live battle state and canonical move data.
  const targetAbility = id(getEffectiveAbility(target, battle));
  const status = id(String(move?.status ?? ''));
  const volatile = id(String(move?.volatileStatus ?? ''));
  const inflictsSleep = status === 'slp' || volatile === 'yawn';
  const powderBlocked = Boolean(move?.flags?.powder &&
    (targetTypes.includes('Grass') || targetAbility === 'overcoat' ||
      id(String(target?.item ?? '')) === 'safetygoggles'));
  const statDropPenalty = getRadicalRedStatDropPenalty(attacker, target, move, battle);
  // Pokemon.isGrounded() dispatches Battle.runEvent('Type'). Calling it
  // from trainer move scoring re-enters the AI policy and can overflow the stack.
  const grounded = isStaticGroundedForSwitch(target, battle);
  const statusImmunities: Record<string, string[]> = {
    par: ['limber'],
    slp: ['insomnia', 'vitalspirit', 'sweetveil'],
    psn: ['immunity', 'pastelveil'],
    tox: ['immunity', 'pastelveil'],
    brn: ['waterveil', 'waterbubble', 'thermalexchange'],
    frz: ['magmarmor'],
  };
  if (status && (statusImmunities[status] ?? []).includes(targetAbility)) return 90;
  if (inflictsSleep && ['insomnia', 'vitalspirit', 'sweetveil'].includes(targetAbility)) return 90;
  if ((status || move?.volatileStatus) && targetAbility === 'goodasgold' &&
      ['normal', 'adjacentFoe', 'any'].includes(String(move?.target ?? ''))) return 90;
  if ((status || move?.volatileStatus) && move?.flags?.reflectable &&
      targetAbility === 'magicbounce') return 80;
  const mentalVolatiles = ['taunt', 'encore', 'torment', 'disable', 'healblock', 'infatuation'];
  const allies = target?.side?.active ?? [];
  const aromaVeilProtects = allies.some((ally: any) =>
    id(getEffectiveAbility(ally, battle)) === 'aromaveil',
  );
  const sweetVeilProtects = allies.some((ally: any) =>
    id(getEffectiveAbility(ally, battle)) === 'sweetveil',
  );
  const pastelVeilProtects = allies.some((ally: any) =>
    id(getEffectiveAbility(ally, battle)) === 'pastelveil',
  );
  const flowerVeilProtects = targetTypes.includes('Grass') && allies.some((ally: any) =>
    id(getEffectiveAbility(ally, battle)) === 'flowerveil',
  );
  if (volatile === 'taunt' && targetAbility === 'oblivious') return 90;
  if (mentalVolatiles.includes(volatile) &&
      (targetAbility === 'aromaveil' || aromaVeilProtects)) return 90;
  if (inflictsSleep && sweetVeilProtects) return 90;
  if (status && ['psn', 'tox'].includes(status) && pastelVeilProtects) return 90;
  if ((status || inflictsSleep) && flowerVeilProtects) return 90;
  const corrosionBypassesTypeImmunity = status === 'tox' &&
    id(getEffectiveAbility(attacker, battle)) === 'corrosion';
  const immuneByType =
    (status === 'par' && targetTypes.includes('Electric')) ||
    (['psn', 'tox'].includes(status) &&
      (targetTypes.includes('Poison') || targetTypes.includes('Steel')) &&
      !corrosionBypassesTypeImmunity) ||
    (status === 'brn' && targetTypes.includes('Fire')) ||
    (status === 'frz' && targetTypes.includes('Ice'));
  if (status && immuneByType) return 85;
  if (status === 'par' && move?.type === 'Electric' && targetTypes.includes('Ground')) return 85;
  const weather = id(String(battle?.field?.weather ?? ''));
  if ((status || inflictsSleep) && targetAbility === 'leafguard' &&
      ['sunnyday', 'desolateland'].includes(weather)) return 90;
  if ((status || inflictsSleep) && ['purifyingsalt', 'comatose'].includes(targetAbility)) return 90;
  if ((status || inflictsSleep) && target?.side?.sideConditions?.safeguard) return 90;
  const terrain = id(String(battle?.field?.terrain ?? ''));
  if ((status || inflictsSleep) && grounded && terrain === 'mistyterrain') return 90;
  if (inflictsSleep && grounded && terrain === 'electricterrain') return 90;
  if ((status || inflictsSleep) && target?.volatiles?.substitute) return 90;
  if ((status || inflictsSleep) && target?.status) return 90;

  // CFRU's powder-move check is a -10 viability penalty, not a hard
  // rejection; the move can still be selected if every alternative is worse.
  let score = (powderBlocked ? 90 : 100) + statDropPenalty;
  const moveId = id(String(move.id ?? move.name ?? ''));
  if (moveId === 'painsplit') {
    score += getRadicalRedPainSplitMoveBonus(move, attacker, target, battle, predictedDefenderMove);
  }
  if (moveId === 'spite') {
    score += getRadicalRedSpiteMoveBonus(move, attacker, target, battle, predictedDefenderMove);
  }
  if (moveId === 'imprison') {
    score += getRadicalRedImprisonMoveBonus(attacker, target, battle, predictedDefenderMove);
  }
  if (moveId === 'laserfocus') {
    score += getRadicalRedLaserFocusMoveBonus(move, attacker, target, battle, predictedDefenderMove);
  }
  if (moveId === 'snatch') {
    score += getRadicalRedSnatchMoveBonus(attacker, target, battle, predictedDefenderMove);
  }
  if (moveId === 'psychup') {
    score += getRadicalRedPsychUpMoveBonus(attacker, target, battle);
  }
  if (moveId === 'substitute') {
    score += getRadicalRedSubstituteMoveBonus(move, attacker, target, battle, predictedDefenderMove);
  }
  if (moveId === 'wish' || moveId === 'healbell' || moveId === 'aromatherapy') {
    score += getRadicalRedClericMoveBonus(move, attacker, target, battle);
  } else if (moveId === 'rest' || (
    move.heal && (move.target === 'self' ||
      ['strengthsap', 'junglehealing', 'lifedew', 'lunarblessing'].includes(moveId))
  )) {
    score += getRadicalRedRecoveryMoveBonus(move, attacker, target, battle);
  }
  if (moveId === 'bellydrum') {
    score += getRadicalRedBellyDrumMoveBonus(move, attacker, target, battle);
  } else if (moveId === 'stockpile' || moveId === 'charge') {
    score += getRadicalRedChargeStockpileMoveBonus(move, attacker, target, battle);
  } else if (move.boosts && Object.values(move.boosts).some((value: any) => Number(value) > 0)) {
    score += getRadicalRedStatBoostMoveBonus(move, attacker, target, battle);
    if (target?.hp && target.hp / Math.max(1, target.maxhp) < 0.25) score -= 5;
  }
  if (inflictsSleep) {
    if (move.id === 'yawn' || id(String(move.name ?? '')) === 'yawn') {
      const canKoNow = getUsableMoveSlots(attacker).some((slot: any) => {
        const candidate = rrDex.moves.get(slot.id);
        if (!isRrCalcDamageMove(candidate)) return false;
        const damage = getDamage(attacker, target, candidate.name, battle, { skipTurnOrder: true });
        return Boolean(damage && estimateRadicalRedTrainerAiDamage(damage.max) >= Number(target?.hp ?? Infinity));
      });
      const predictedId = id(String(predictedDefenderMove?.id ?? predictedDefenderMove?.name ?? ''));
      const predictedSwitch = predictedDefenderMove === null;
      const predictedHealing = Boolean(predictedDefenderMove?.heal) ||
        ['rest', 'wish'].includes(predictedId);
      if (canKoNow && !predictedSwitch && !predictedHealing) return -1000;
      if (shouldRejectRadicalRedLastMonYawn(
        move, attacker, target, battle, predictedDefenderMove,
      )) return -1000;
    }
    score += getRadicalRedSleepMoveBonus(move, attacker, target, battle);
  } else if (move.status || move.volatileStatus) {
    const lockVolatile = ['taunt', 'encore', 'disable', 'torment', 'destinybond', 'spite', 'substitute', 'imprison', 'laserfocus', 'snatch', 'psychup'].includes(volatile);
    if (!lockVolatile && (target?.status || target?.statusState?.status)) score -= 10;
    else if (!lockVolatile &&
        !['toxic', 'leechseed'].includes(id(String(move.id ?? move.name ?? '')))) {
      score += getRadicalRedStatusViabilityBonus(attacker, target, battle, 1);
    }
  }
  if (id(String(move.id ?? move.name ?? '')) === 'leechseed') {
    score += getRadicalRedLeechSeedMoveBonus(attacker, target, battle);
  }
  if (id(String(move.id ?? move.name ?? '')) === 'toxic') {
    score += getRadicalRedToxicMoveBonus(attacker, target, battle);
  }
  if (volatile === 'destinybond') {
    score += getRadicalRedDestinyBondBonus(move, attacker, target, battle, predictedDefenderMove);
  }
  if (['roar', 'whirlwind', 'dragontail', 'circlethrow', 'haze', 'clearsmog'].includes(moveId)) {
    score += getRadicalRedPhazingMoveBonus(move, attacker, target, battle);
  }
  if (['trick', 'switcheroo'].includes(id(String(move.id ?? move.name ?? ''))) ) {
    score += getRadicalRedTrickMoveBonus(move, attacker, target, battle);
  }
  if (['raindance', 'sunnyday', 'sandstorm', 'hail', 'snowscape'].includes(id(String(move.id ?? move.name ?? '')))) {
    score += getRadicalRedWeatherMoveBonus(move, attacker, target, battle);
  }
  if (['electricterrain', 'grassyterrain', 'mistyterrain', 'psychicterrain'].includes(id(String(move.id ?? move.name ?? '')))) {
    score += getRadicalRedTerrainMoveBonus(move, attacker, target, battle);
  }
  if (['trickroom', 'tailwind', 'gravity', 'magicroom', 'wonderroom', 'magnetrise', 'iondeluge', 'courtchange'].includes(id(String(move.id ?? move.name ?? '')))) {
    score += getRadicalRedFieldEffectMoveBonus(move, attacker, target, battle, predictedDefenderMove);
  }
  if (['taunt', 'encore', 'disable', 'torment'].includes(volatile)) {
    score += getRadicalRedLockMoveBonus(move, attacker, target, battle, predictedDefenderMove);
  }
  if (move.sideCondition) {
    const conditions = attacker?.side?.sideConditions ?? {};
    const conditionId = id(String(move.sideCondition));
    if (['reflect', 'lightscreen', 'auroraveil'].includes(conditionId)) {
      score += getRadicalRedScreenMoveBonus(move, attacker, target, battle, predictedDefenderMove);
    } else if (['stealthrock', 'spikes', 'toxicspikes', 'stickyweb'].includes(conditionId)) {
      score += getRadicalRedEntryHazardBonus(move, attacker, target, battle);
    } else if (conditions[conditionId]) {
      score -= 8;
    } else {
      score += getRadicalRedStatusViabilityBonus(attacker, target, battle, 2);
    }
  }
  if (move.weather && battle?.field?.weather === id(move.weather)) score -= 5;
  if (move.selfSwitch || ['uturn', 'voltswitch', 'flipturn', 'partingshot', 'teleport',
    'batonpass', 'shedtail', 'chillyreception'].includes(id(String(move.id ?? move.name ?? ''))) ) {
    score += getRadicalRedPivotMoveBonus(move, attacker, target, battle);
  }
  if (willFaintFromContactDamage(attacker, target, move, battle)) score -= 12;
  if (move.stallingMove) {
    score += getRadicalRedProtectMoveBonus(move, attacker, target, battle);
  }
  return score;
}

export function getEffectiveMovePriority(pokemon: any, move: any, battle: any): number {
  let priority = Number(move?.priority ?? 0);
  const ability = id(getEffectiveAbility(pokemon, battle, [pokemon]));
  const moveId = id(String(move?.id ?? move?.name ?? ''));
  if (ability === 'prankster' && move?.category === 'Status') priority += 1;
  if (ability === 'triage' && (move?.heal || move?.drain)) priority += 3;
  if (ability === 'galewings' && move?.type === 'Flying' &&
      Number(pokemon?.hp ?? 0) >= Number(pokemon?.maxhp ?? 1)) priority += 1;
  // Stall, Lagging Tail and Full Incense move last within the same
  // priority bracket; they do not drop into the next priority bracket.
  if (ability === 'stall' ||
      (ability === 'myceliummight' && move?.category === 'Status')) priority -= 0.1;
  const item = id(String(pokemon?.item ?? ''));
  const itemActive = !battle?.field?.pseudoWeather?.magicroom &&
    !pokemon?.volatiles?.embargo && ability !== 'klutz';
  if (itemActive && ['laggingtail', 'fullincense'].includes(item)) priority -= 0.1;
  if (moveId === 'grassyglide' && id(String(battle?.field?.terrain ?? '')) === 'grassyterrain') priority += 1;
  return priority;
}

/** Priority blockers and Prankster's Dark-type restriction are battle rules, not Speed ties. */
export function isMovePriorityBlocked(
  attacker: any,
  move: any,
  target: any,
  battle: any,
): boolean {
  const priority = getEffectiveMovePriority(attacker, move, battle);
  if (priority <= 0) return false;
  const attackerAbility = id(getEffectiveAbility(attacker, battle));
  const targetAbility = id(getEffectiveAbility(target, battle));
  const targetTypes = getSafePokemonTypes(target);
  if (attackerAbility === 'prankster' && move?.category === 'Status' && targetTypes.includes('Dark')) {
    return true;
  }
  const terrain = id(String(battle?.field?.terrain ?? ''));
  // Use static battle-state grounding here too; live isGrounded() recursively dispatches Type events.
  const grounded = isStaticGroundedForSwitch(target, battle);
  if (terrain === 'psychicterrain' && grounded) return true;
  const priorityBlockers = ['queenlymajesty', 'dazzling', 'armortail'];
  return priorityBlockers.includes(targetAbility) ||
    (target?.side?.active ?? []).some((ally: any) =>
      ally !== target && priorityBlockers.includes(id(getEffectiveAbility(ally, battle))),
    );
}

/** CFRU viability penalty for moves blocked by a priority rule. */
function getRadicalRedPriorityBlockPenalty(
  attacker: any,
  move: any,
  target: any,
  battle: any,
): number {
  const targetAbility = id(getEffectiveAbility(target, battle));
  const priorityBlockers = ['queenlymajesty', 'dazzling', 'armortail'];
  const allyBlocks = (target?.side?.active ?? []).some((ally: any) =>
    ally !== target && priorityBlockers.includes(id(getEffectiveAbility(ally, battle))),
  );
  if (priorityBlockers.includes(targetAbility) || allyBlocks) return -10;
  const attackerAbility = id(getEffectiveAbility(attacker, battle));
  if (attackerAbility === 'prankster' && move?.category === 'Status' &&
      getSafePokemonTypes(target).includes('Dark')) return -10;
  if (id(String(battle?.field?.terrain ?? '')) === 'psychicterrain' &&
      isStaticGroundedForSwitch(target, battle)) return -10;
  return -10;
}

/** Priority brackets resolve before Speed; Trick Room reverses Speed only within a bracket. */
/**
 * Event-free approximation of Showdown's effective Speed for trainer turn-order
 * decisions. pokemonStat supplies the staged stat; these explicit modifiers
 * cover common weather, terrain, status, side-condition and held-item rules.
 */
export function getRadicalRedEffectiveSpeed(pokemon: any, battle: any): number {
  let speed = pokemonStat(pokemon, 'spe');
  if (speed <= 0) return 0;
  const ability = id(getEffectiveAbility(pokemon, battle, [pokemon]));
  const status = id(String(pokemon?.status ?? ''));
  const item = id(String(pokemon?.item ?? ''));
  const field = battle?.field ?? {};
  const weather = id(String(field.weather ?? ''));
  const terrain = id(String(field.terrain ?? ''));
  const weatherActive = field.weatherState?.suppressed !== true;
  const terrainActive = field.terrainState?.suppressed !== true;
  const magicRoom = Boolean(field.pseudoWeather?.magicroom);
  const itemActive = !magicRoom && !pokemon?.volatiles?.embargo && ability !== 'klutz';
  const sideConditions = pokemon?.side?.sideConditions ?? {};

  if (status === 'par' && ability !== 'quickfeet') speed = Math.floor(speed / 2);
  if (ability === 'quickfeet' && status) speed = Math.floor(speed * 1.5);
  if (weatherActive) {
    if (ability === 'swiftswim' && ['raindance', 'primordialsea'].includes(weather)) speed *= 2;
    if (ability === 'chlorophyll' && ['sunnyday', 'desolateland'].includes(weather)) speed *= 2;
    if (ability === 'sandrush' && ['sandstorm', 'sandstormstrong'].includes(weather)) speed *= 2;
    if (ability === 'slushrush' && ['hail', 'snow', 'snowscape'].includes(weather)) speed *= 2;
  }
  if (terrainActive && ability === 'surgesurfer' && terrain === 'electricterrain') speed *= 2;
  if (sideConditions.tailwind) speed *= 2;
  if (ability === 'unburden' && pokemon?.volatiles?.unburden) speed *= 2;
  if (ability === 'slowstart' && pokemon?.volatiles?.slowstart) speed = Math.floor(speed / 2);
  if (itemActive && item === 'choicescarf') speed = Math.floor(speed * 1.5);
  if (itemActive && [
    'ironball', 'machobrace', 'powerweight', 'powerbracer', 'powerbelt',
    'powerlens', 'powerband', 'poweranklet',
  ].includes(item)) speed = Math.floor(speed / 2);
  if (itemActive && item === 'quickpowder' &&
      id(String(pokemon?.species?.name ?? pokemon?.species ?? '')) === 'ditto' &&
      !pokemon?.volatiles?.transform) speed *= 2;
  return Math.max(1, Math.floor(speed));
}

export function actsBefore(
  attacker: any,
  attackerMove: any,
  defender: any,
  battle: any,
  predictedDefenderMove?: any | null,
): boolean | null {
  const attackerPriority = getEffectiveMovePriority(attacker, attackerMove, battle);
  // When the trainer has a prediction, compare against that one action rather
  // than the highest-priority move the opponent could theoretically choose.
  // A null prediction means the AI expects a switch (priority -6).
  const defenderMoves = predictedDefenderMove === undefined
    ? getUsableMoveSlots(defender)
        .map((slot: any) => rrDex.moves.get(slot.id))
        .filter((move: any) => move?.exists && !isMovePriorityBlocked(defender, move, attacker, battle))
    : predictedDefenderMove ? [predictedDefenderMove] : [];
  const defenderPriority = predictedDefenderMove === null
    ? -6
    : defenderMoves.length
      ? Math.max(...defenderMoves.map((move: any) => getEffectiveMovePriority(defender, move, battle)))
      : 0;
  if (attackerPriority !== defenderPriority) return attackerPriority > defenderPriority;
  const attackerSpeed = getRadicalRedEffectiveSpeed(attacker, battle);
  const defenderSpeed = getRadicalRedEffectiveSpeed(defender, battle);
  if (attackerSpeed === defenderSpeed) return null;
  const trickRoom = Boolean(battle?.field?.pseudoWeather?.trickroom);
  return trickRoom ? attackerSpeed < defenderSpeed : attackerSpeed > defenderSpeed;
}

/**
 * Radical Red 4.1 sometimes gives a damaging Speed-drop move +3 on a 50%
 * roll in singles, when the drop could help the slower AI act first later.
 * This is a source-derived behavior; unknown or blocked secondary effects
 * receive no bonus rather than being assumed to work.
 */
export function getRadicalRedSpeedDropMoveBonus(
  attacker: any,
  target: any,
  move: any,
  battle: any,
): number {
  if (!attacker || !target || !move?.exists || battle?.gameType === 'doubles') return 0;
  const secondaries = Array.isArray(move.secondaries)
    ? move.secondaries
    : move.secondary ? [move.secondary] : [];
  const speedDrop = secondaries.find((effect: any) =>
    Number(effect?.boosts?.spe ?? 0) < 0,
  );
  if (!speedDrop) return 0;

  const attackerAbility = id(getEffectiveAbility(attacker, battle));
  const targetAbility = id(getEffectiveAbility(target, battle));
  if (attackerAbility === 'sheerforce' || targetAbility === 'contrary' ||
      Number(target?.boosts?.spe ?? 0) <= -6) return 0;
  const ignoresAbility = ['moldbreaker', 'teravolt', 'turboblaze'].includes(attackerAbility);
  if (!ignoresAbility && ['clearbody', 'whitesmoke', 'fullmetalbody', 'mirrorarmor',
    'shielddust', 'frozenmist'].includes(targetAbility)) return 0;

  const targetTypes = getSafePokemonTypes(target);
  const flowerVeil = targetTypes.includes('Grass') &&
    (target?.side?.active ?? []).some((ally: any) =>
      id(getEffectiveAbility(ally, battle)) === 'flowerveil',
    );
  const magicRoom = Boolean(battle?.field?.pseudoWeather?.magicroom);
  if (target?.side?.sideConditions?.mist || flowerVeil ||
      (!magicRoom && id(String(target?.item ?? '')) === 'clearamulet') ||
      (!magicRoom && id(String(target?.item ?? '')) === 'covertcloak')) return 0;
  if (target?.volatiles?.substitute && !move.infiltrates && !move.flags?.sound) return 0;

  let secondaryChance = Number(speedDrop.chance ?? 100);
  if (attackerAbility === 'serenegrace') secondaryChance = Math.min(100, secondaryChance * 2);
  if (secondaryChance < 50) return 0;
  // The bonus is useful when the target currently acts before the AI.
  if (actsBefore(attacker, move, target, battle, predictPlayerMove(target, attacker, battle)) === true) return 0;
  return typeof battle?.randomChance === 'function' && battle.randomChance(1, 2) ? 3 : 0;
}

/**
 * Radical Red singles fighting-style classifier. Priority rules are evaluated
 * before move counts, matching the order documented by the ROM research.
 * Battle-dependent role changes (already-set hazards/screens and available
 * Baton Pass recipients) are evaluated from the live side state.
 */
export type RadicalRedSinglesAiRole =
  | 'pure-attacker'
  | 'setup-stats-sweeper'
  | 'setup-status-sweeper'
  | 'stall'
  | 'baton-pass-support'
  | 'cleric'
  | 'screens-support'
  | 'phazing-support'
  | 'hazard-setter';

function hasPositiveBoosts(boosts: any): boolean {
  return Boolean(boosts && Object.values(boosts).some((value: any) => Number(value) > 0));
}

function hasAnotherLivingTeammate(attacker: any): boolean {
  const party = attacker?.side?.pokemon;
  return Array.isArray(party) && party.some((pokemon: any) =>
    pokemon && pokemon !== attacker && !pokemon.fainted && Number(pokemon.hp ?? 0) > 0,
  );
}

function sideConditionLayers(side: any, condition: string): number {
  const value = side?.sideConditions?.[condition];
  return Number(value?.layers ?? value ?? 0);
}

export function getRadicalRedSinglesAiRole(attacker: any, battle?: any): RadicalRedSinglesAiRole {
  const slots = getUsableMoveSlots(attacker);
  const moves = slots.map((slot: any) => rrDex.moves.get(slot.id)).filter((move: any) => move?.exists);
  const moveIds = new Set(moves.map((move: any) => id(String(move.id ?? move.name ?? ''))));
  const attacks = moves.filter((move: any) => move.category !== 'Status').length;
  const activeSideConditions = attacker?.side?.sideConditions ?? {};
  const hasStatusMove = moves.some((move: any) =>
    move.category === 'Status' &&
    (!move.sideCondition || !activeSideConditions[id(String(move.sideCondition))]),
  );
  // RR 4.1 ROM (role function 0x090C40C4): status boosts count, and so do the
  // damaging Attack-raising moves (effect 139). Flame Charge (effect 96) does not.
  const attackUpHitMoves = ['metalclaw', 'meteormash', 'fellstinger', 'poweruppunch'];
  const hasBoostingMove = moves.some((move: any) =>
    (move.category === 'Status' && hasPositiveBoosts(move.boosts)) ||
    attackUpHitMoves.includes(id(String(move.id ?? move.name ?? ''))),
  );

  // Immediate-return roles in the ROM's singles classifier.
  if (moveIds.has('batonpass') && hasAnotherLivingTeammate(attacker)) return 'baton-pass-support';
  if (moveIds.has('haze') || moveIds.has('clearsmog')) return 'phazing-support';
  if (moveIds.has('wish') || moveIds.has('healbell')) return 'cleric';
  const hasTrappingMove = moves.some((move: any) =>
    ['meanlook', 'block', 'spiderweb', 'jawlock', 'anchorshot', 'spiritshackle',
      'thousandwaves', 'octolock'].includes(id(String(move.id ?? move.name ?? ''))) ||
    id(String(move.volatileStatus ?? '')) === 'partiallytrapped' ||
    id(String(move.volatileStatus ?? '')) === 'trapped',
  );
  if (hasTrappingMove) return 'stall';

  const itemId = id(String(attacker?.item ?? ''));
  const abilityId = id(String(attacker?.ability ?? ''));
  if (['choiceband', 'choicespecs', 'choicescarf', 'assaultvest'].includes(itemId) ||
      ['gorillatactics'].includes(abilityId)) return 'pure-attacker';

  const side = attacker?.side;
  const conditions = side?.sideConditions ?? {};
  if (moveIds.has('reflect') || moveIds.has('lightscreen') ||
      (moveIds.has('auroraveil') && !conditions.auroraveil)) return 'screens-support';

  const hasUnfinishedHazard = (
    (moveIds.has('stealthrock') && !conditions.stealthrock) ||
    (moveIds.has('stickyweb') && !conditions.stickyweb) ||
    (moveIds.has('toxicspikes') && sideConditionLayers(side, 'toxicspikes') < 2) ||
    (moveIds.has('spikes') && sideConditionLayers(side, 'spikes') < 3)
  );
  if (hasUnfinishedHazard) {
    return moveIds.has('roar') || moveIds.has('whirlwind') ? 'phazing-support' : 'hazard-setter';
  }

  if (attacks >= 3 && attacks <= 4) {
    if (hasBoostingMove) return 'setup-stats-sweeper';
    if (hasStatusMove) return 'setup-status-sweeper';
    return 'pure-attacker';
  }
  if (attacks === 2 && !(moveIds.has('leechseed') && moveIds.has('protect'))) {
    if (hasBoostingMove) return 'setup-stats-sweeper';
    if (hasStatusMove || moveIds.has('roar')) return 'setup-status-sweeper';
  }
  return 'stall';
}

/**
 * The ROM's CanKnockOut/Can2HKO checks compare the target's strongest usable
 * move against the trainer Pokemon. Use the same RRCalc damage path and 93%
 * trainer estimate used by move scoring; unknown damage is not treated as a KO.
 */
function getTargetTrainerDamage(target: any, attacker: any, battle: any): number {
  return Math.max(0, ...getUsableMoveSlots(target).map((slot: any) => {
    const move = rrDex.moves.get(slot.id);
    if (!isRrCalcDamageMove(move)) return 0;
    const damage = getDamage(target, attacker, move.name, battle, { skipTurnOrder: true });
    return damage ? estimateRadicalRedTrainerAiDamage(damage.max) : 0;
  }));
}

function canTargetKnockOutTrainer(target: any, attacker: any, battle: any, hits: 1 | 2): boolean {
  const hp = Number(attacker?.hp ?? 0);
  if (hp <= 0) return false;
  const damage = getTargetTrainerDamage(target, attacker, battle);
  return damage > 0 && damage * hits >= hp;
}

function isBetterToKnockOutLastFoe(attacker: any, target: any, battle: any): boolean {
  const party = target?.side?.pokemon;
  if (!Array.isArray(party)) return false;
  const livingTargets = party.filter((pokemon: any) =>
    pokemon && !pokemon.fainted && Number(pokemon.hp ?? 0) > 0,
  ).length;
  return livingTargets === 1 &&
    (canTargetKnockOutTrainer(target, attacker, battle, 1) ||
      canTargetKnockOutTrainer(target, attacker, battle, 2));
}

/** Role-dependent slow-KO bonus transcribed from CFRU IncreaseViabilityForSlowKOMove. */
export function getRadicalRedSlowKoBonus(attacker: any, target: any, battle?: any): number {
  const role = getRadicalRedSinglesAiRole(attacker, battle);
  const betterToKoLastFoe = isBetterToKnockOutLastFoe(attacker, target, battle);

  switch (role) {
    case 'pure-attacker':
    case 'setup-status-sweeper':
      return 8;
    case 'setup-stats-sweeper':
      return betterToKoLastFoe ? 8 : 6;
    case 'stall':
      return betterToKoLastFoe ? 9 : 8;
    case 'phazing-support':
      return betterToKoLastFoe ? 9 : 8;
    case 'baton-pass-support':
      if (betterToKoLastFoe) return 9;
      return canTargetKnockOutTrainer(target, attacker, battle, 2) ? 8 : 3;
    case 'cleric':
      if (betterToKoLastFoe) return 9;
      return canTargetKnockOutTrainer(target, attacker, battle, 2) ? 7 : 6;
    case 'screens-support':
      if (betterToKoLastFoe) return 9;
      return canTargetKnockOutTrainer(target, attacker, battle, 2) ? 9 : 6;
    case 'hazard-setter':
      if (betterToKoLastFoe) return 9;
      return canTargetKnockOutTrainer(target, attacker, battle, 2) ? 6 : 3;
  }
  return 3;
}

/** CFRU GetContactDamage / WillFaintFromContactDamage. */
export function getRadicalRedContactDamage(
  attacker: any,
  defender: any,
  move: any,
  battle: any,
): number {
  if (!move?.flags?.contact || defender?.volatiles?.substitute) return 0;
  const attackerAbility = id(getEffectiveAbility(attacker, battle));
  const attackerItem = id(String(attacker?.item ?? ''));
  if (attackerAbility === 'magicguard' || attackerAbility === 'longreach' ||
      (!battle?.field?.pseudoWeather?.magicroom && attackerItem === 'protectivepads') ||
      (move?.flags?.punch && !battle?.field?.pseudoWeather?.magicroom && attackerItem === 'punchingglove')) {
    return 0;
  }
  const maxHp = Math.max(1, Number(attacker?.maxhp ?? attacker?.maxHp ?? attacker?.hp ?? 1));
  const defenderAbility = id(getEffectiveAbility(defender, battle));
  const defenderItem = id(String(defender?.item ?? ''));
  let damage = 0;
  if (['roughskin', 'ironbarbs'].includes(defenderAbility)) {
    damage += Math.floor(maxHp / 8);
  }
  if (!battle?.field?.pseudoWeather?.magicroom && defenderItem === 'rockyhelmet') {
    damage += Math.floor(maxHp / 6);
  }
  return damage;
}

export function willFaintFromContactDamage(
  attacker: any,
  defender: any,
  move: any,
  battle: any,
): boolean {
  const hp = Number(attacker?.hp);
  return Number.isFinite(hp) && hp > 0 &&
    getRadicalRedContactDamage(attacker, defender, move, battle) >= hp;
}

/**
 * Conservative model of the ROM's WillFaintFromSecondaryDamage gate.
 * Perish Song is an immediate KO at its final count; other supported residual
 * sources are accumulated before the known end-of-turn recovery items.
 */
export function willFaintFromSecondaryDamage(attacker: any, battle: any): boolean {
  if (shouldSwitchForPerishSong(attacker, 0)) return true;
  const ability = id(getEffectiveAbility(attacker, battle));
  if (ability === 'magicguard') return false;

  const maxHp = Math.max(1, Number(attacker?.maxhp ?? attacker?.maxHp ?? 1));
  const rawHp = Number(attacker?.hp);
  if (!Number.isFinite(rawHp)) return false;
  const hp = Math.max(0, rawHp);
  if (hp <= 0) return true;
  const volatiles = attacker?.volatiles ?? {};
  const types = getSafePokemonTypes(attacker);
  const item = id(String(attacker?.item ?? ''));
  const magicRoom = Boolean(battle?.field?.pseudoWeather?.magicroom);
  let residual = 0;

  if (volatiles.curse) residual += Math.floor(maxHp / 4);
  if (volatiles.nightmare && id(String(attacker?.status ?? '')) === 'slp') {
    residual += Math.floor(maxHp / 4);
  }
  if (volatiles.leechseed) residual += Math.floor(maxHp / 8);
  if (volatiles.partiallytrapped) {
    residual += Math.floor(maxHp / (!magicRoom && item === 'bindingband' ? 6 : 8));
  }
  if (volatiles.saltcure) {
    residual += Math.floor(maxHp * (types.some((type) => ['Water', 'Steel'].includes(type)) ? 1 / 4 : 1 / 8));
  }
  if (attacker?.side?.sideConditions?.seaoffire && !types.includes('Fire')) {
    residual += Math.floor(maxHp / 8);
  }

  const status = id(String(attacker?.status ?? ''));
  const opposingSide = (battle?.sides ?? []).find((side: any) => side && side !== attacker?.side);
  if (status === 'slp' && opposingSide?.active?.some((pokemon: any) =>
    id(getEffectiveAbility(pokemon, battle)) === 'baddreams',
  )) {
    residual += Math.floor(maxHp / 8);
  }
  if (status === 'tox' && ability !== 'poisonheal') {
    const toxicTurns = Math.max(1, Number(
      attacker?.statusState?.toxicTurns ?? attacker?.statusState?.time ?? 1,
    ));
    residual += Math.floor(maxHp * toxicTurns / 16);
  } else if (status === 'psn' && ability !== 'poisonheal') {
    residual += Math.floor(maxHp / 8);
  }
  if (status === 'brn') residual += Math.floor(maxHp / 16);

  const weather = id(String(battle?.field?.weather ?? ''));
  const weatherDuration = Number(battle?.field?.weatherState?.duration ?? 0);
  const weatherEndsThisTurn = weatherDuration === 1;
  const weatherProtected = ability === 'overcoat' || ability === 'magicguard' ||
    (weather === 'hail' && ability === 'icebody') ||
    (!magicRoom && item === 'safetygoggles');
  if (!weatherEndsThisTurn && !weatherProtected) {
    if (weather === 'sandstorm' &&
        !types.some((type) => ['Rock', 'Ground', 'Steel'].includes(type)) &&
        !['sandrush', 'sandveil', 'sandforce'].includes(ability)) {
      residual += Math.floor(maxHp / 16);
    } else if (weather === 'hail' && !types.includes('Ice')) {
      residual += Math.floor(maxHp / 16);
    }
  }

  let recovery = 0;
  if (!magicRoom && (item === 'leftovers' ||
      (item === 'blacksludge' && types.includes('Poison')))) {
    recovery += Math.floor(maxHp / 16);
  } else if (!magicRoom && item === 'blacksludge' && !types.includes('Poison')) {
    residual += Math.floor(maxHp / 8);
  }
  if (ability === 'poisonheal' && ['psn', 'tox'].includes(status)) {
    recovery += Math.floor(maxHp / 8);
  }
  if (volatiles.aquaring || volatiles.ingrain) recovery += Math.floor(maxHp / 16);
  const terrain = id(String(battle?.field?.terrain ?? ''));
  if (terrain === 'grassyterrain' && isStaticGroundedForSwitch(attacker, battle)) {
    recovery += Math.floor(maxHp / 16);
  }
  if (weather === 'raindance' && ability === 'raindish') recovery += Math.floor(maxHp / 16);
  if (weather === 'raindance' && ability === 'dryskin') recovery += Math.floor(maxHp / 8);
  if (weather === 'hail' && ability === 'icebody') recovery += Math.floor(maxHp / 16);
  if (weather === 'sunnyday' && ability === 'dryskin') residual += Math.floor(maxHp / 8);
  if (weather === 'sunnyday' && ability === 'solarpower') residual += Math.floor(maxHp / 8);
  const effectiveHp = Math.min(maxHp, hp + recovery);
  return residual >= effectiveHp;
}

/**
 * Role-specific status-move viability from CFRU IncreaseStatusViability.
 * The boost parameter is the effect-specific weight supplied by the ROM;
 * callers use 1 only for generic status/volatile effects not yet mapped to
 * a more specific effect handler.
 */
export function getRadicalRedStatusViabilityBonus(
  attacker: any,
  target: any,
  battle: any,
  boost = 1,
): number {
  if (battle?.gameType === 'doubles') {
    switch (getRadicalRedDoublesAiRole(attacker, battle)) {
      case 'all-out-attacker': return 0;
      case 'setup-attacker':
      case 'trick-room-attacker': return 4 + boost;
      case 'trick-room-setter': return 7 + boost;
      case 'utility': return 3 + boost;
      case 'phazer': return 8 + boost;
      case 'team-support': return 2 + boost;
    }
  }
  const role = getRadicalRedSinglesAiRole(attacker, battle);
  switch (role) {
    case 'pure-attacker':
      return 0;
    case 'setup-stats-sweeper':
      return canTargetKnockOutTrainer(target, attacker, battle, 2) ? 0 : 3;
    case 'setup-status-sweeper':
    case 'phazing-support':
      return 4 + boost;
    case 'stall':
    case 'cleric':
      return 3 + boost;
    case 'baton-pass-support':
      return boost >= 3 ? 1 : 0;
    case 'screens-support':
      return 2 + boost;
    case 'hazard-setter':
      return 3;
  }
  return 0;
}

/** CFRU IncreaseSleepViability role table, with conservative low-accuracy fallback. */
export function getRadicalRedSleepMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
): number {
  const accuracy = move?.accuracy === true ? 100 : Number(move?.accuracy ?? 100);
  if (battle?.gameType === 'doubles') {
    const role = getRadicalRedDoublesAiRole(attacker, battle);
    const targetId = id(String(move?.target ?? ''));
    const spreadTarget = ['alladjacentfoes', 'alladjacent', 'all'].includes(targetId);
    const partner = (target?.side?.active ?? []).find((pokemon: any) =>
      pokemon && pokemon !== target && !pokemon.fainted && Number(pokemon.hp ?? 0) > 0,
    );
    const partnerAbility = partner ? id(getEffectiveAbility(partner, battle)) : '';
    const partnerTypes = partner ? getSafePokemonTypes(partner) : [];
    const partnerGrounded = partner ? isStaticGroundedForSwitch(partner, battle) : false;
    const partnerSleepBlocked = !partner || Boolean(partner.status || partner.statusState?.status ||
      partner.volatiles?.substitute ||
      ['insomnia', 'vitalspirit', 'sweetveil', 'comatose', 'purifyingsalt'].includes(partnerAbility) ||
      partner.side?.sideConditions?.safeguard ||
      (partnerGrounded && ['mistyterrain', 'electricterrain'].includes(id(String(battle?.field?.terrain ?? '')))) ||
      (move?.flags?.powder && (partnerTypes.includes('Grass') ||
        partnerAbility === 'overcoat' || id(String(partner.item ?? '')) === 'safetygoggles')));
    const spreadSleep = spreadTarget && !partnerSleepBlocked;
    if (role === 'utility' && accuracy >= 80) return 17;
    if (accuracy < 80) return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
    if (role === 'setup-attacker') return spreadSleep ? 18 : getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
    if (role === 'trick-room-attacker' || role === 'trick-room-setter') {
      return spreadSleep ? 16 : getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
    }
    if (role === 'phazer') return spreadSleep ? 17 : getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
    if (role === 'team-support') return spreadSleep ? 19 : getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
    return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
  }
  if (accuracy < 80) return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
  switch (getRadicalRedSinglesAiRole(attacker, battle)) {
    case 'setup-stats-sweeper': return 9;
    case 'setup-status-sweeper': return 8;
    case 'stall': return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
    case 'baton-pass-support': return 9;
    case 'cleric': return 7;
    case 'screens-support': return 8;
    case 'phazing-support': return 9;
    case 'hazard-setter': return 8;
    case 'pure-attacker':
      return 0;
  }
  return 0;
}

/** CFRU last-usable-Pokemon Yawn survival guard. */
export function shouldRejectRadicalRedLastMonYawn(
  move: any,
  attacker: any,
  target: any,
  battle: any,
  predictedDefenderMove?: any,
): boolean {
  const party = attacker?.side?.pokemon;
  if (!Array.isArray(party)) return false;
  const livingParty = party.filter((pokemon: any) =>
    pokemon && !pokemon.fainted && Number(pokemon.hp ?? 0) > 0,
  );
  if (livingParty.length !== 1 ||
      id(getEffectiveAbility(attacker, battle)) === 'truant') return false;
  const moveIds = new Set(getUsableMoveSlots(attacker).map((slot: any) =>
    id(String(slot.id ?? slot.move ?? '')),
  ));
  const protectionMoves = [
    'protect', 'detect', 'kingsshield', 'spikyshield', 'banefulbunker',
    'obstruct', 'silktrap', 'burningbulwark', 'maxguard',
  ];
  if (protectionMoves.some((moveId) => moveIds.has(moveId))) return false;

  const targetDamage = getTargetTrainerDamage(target, attacker, battle);
  const hp = Number(attacker?.hp ?? 0);
  const targetCanKo = targetDamage >= hp;
  const targetCan2Hko = targetDamage * 2 >= hp;
  const movesFirst = actsBefore(attacker, move, target, battle, predictedDefenderMove);
  if (movesFirst === true) {
    if (targetCanKo) return true;
    const healingMoves = [
      'recover', 'roost', 'slackoff', 'softboiled', 'milkdrink', 'moonlight',
      'morningsun', 'synthesis', 'shoreup', 'rest', 'wish', 'healorder',
      'lifedew', 'pollenpuff',
    ];
    const canHeal = healingMoves.some((moveId) => moveIds.has(moveId));
    if (targetCan2Hko && !canHeal) return true;
  } else if (movesFirst === false && targetCan2Hko) {
    return true;
  }
  return false;
}

/** CFRU ShouldRecover + recovery-role viability, using the RR 93% damage estimate. */
export function getRadicalRedRecoveryMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
): number {
  const maxHp = Math.max(1, Number(attacker?.maxhp ?? attacker?.maxHp ?? 1));
  const hp = Math.max(0, Number(attacker?.hp ?? 0));
  if (hp >= maxHp) return -10;

  const moveId = id(String(move?.id ?? move?.name ?? ''));
  let healAmount = 0;
  if (moveId === 'rest') {
    healAmount = maxHp - hp;
  } else if (moveId === 'wish') {
    healAmount = Math.floor(maxHp / 2);
  } else if (Array.isArray(move?.heal) && Number(move.heal[1]) > 0) {
    healAmount = Math.floor(maxHp * Number(move.heal[0]) / Number(move.heal[1]));
  }
  healAmount = Math.max(0, Math.min(maxHp - hp, healAmount));
  if (healAmount <= 0) return -8;

  const targetIncapacitated = ['slp', 'frz'].includes(id(String(target?.status ?? ''))) ||
    Boolean(target?.volatiles?.flinch);
  const targetDamage = targetIncapacitated ? 0 : getTargetTrainerDamage(target, attacker, battle);
  if (targetDamage <= 0) return -8;

  const targetCanKo = targetDamage >= hp;
  const targetCan2Hko = targetDamage * 2 >= hp;
  const attackerPriority = getEffectiveMovePriority(attacker, move, battle);
  const targetPriority = Math.max(0, ...getUsableMoveSlots(target).map((slot: any) => {
    const candidate = rrDex.moves.get(slot.id);
    return isRrCalcDamageMove(candidate)
      ? getEffectiveMovePriority(target, candidate, battle)
      : 0;
  }));
  const attackerMovesFirst = attackerPriority > targetPriority ||
    (attackerPriority === targetPriority &&
      pokemonStat(attacker, 'spe') > pokemonStat(target, 'spe'));

  let shouldRecover = false;
  if (attackerMovesFirst) {
    if (targetCanKo && hp + healAmount > targetDamage) {
      shouldRecover = true;
    } else if (targetCan2Hko && !targetIncapacitated && healAmount > hp) {
      shouldRecover = true;
    }
  } else if (!targetCanKo && !targetIncapacitated && targetCan2Hko &&
      hp - targetDamage + healAmount > targetDamage) {
    shouldRecover = true;
  }

  if (!shouldRecover) return -8;
  const role = getRadicalRedSinglesAiRole(attacker, battle);
  if (role === 'stall' || role === 'phazing-support') return 8;
  return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
}

/** CFRU Substitute viability, including predicted incoming damage and role priority. */
export function getRadicalRedSubstituteMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
  predictedDefenderMove?: any | null,
): number {
  if (attacker?.volatiles?.substitute) return -8;
  let shouldUse = false;
  if (['slp', 'frz'].includes(id(String(target?.status ?? ''))) ||
      target?.volatiles?.flinch) {
    shouldUse = true;
  } else if (predictedDefenderMove === null) {
    shouldUse = true;
  } else if (predictedDefenderMove) {
    const predictedIsStatus = String(predictedDefenderMove.category ?? '').toLowerCase() === 'status';
    let predictedDamage = 0;
    if (!predictedIsStatus) {
      if (!isRrCalcDamageMove(predictedDefenderMove)) return -8;
      const damage = getDamage(target, attacker, predictedDefenderMove.name, battle, { skipTurnOrder: true });
      if (!damage) return -8;
      predictedDamage = damage.max;
    }
    const maxHp = Math.max(1, Number(attacker?.maxhp ?? attacker?.maxHp ?? 1));
    const movesFirst = actsBefore(attacker, move, target, battle, predictedDefenderMove);
    if (movesFirst === true) {
      shouldUse = predictedDamage < maxHp / 4;
    } else if (movesFirst === false) {
      shouldUse = Number(attacker?.hp ?? 0) - predictedDamage > maxHp / 4;
    }
  }
  if (!shouldUse) return -8;

  if (battle?.gameType === 'doubles') {
    switch (getRadicalRedDoublesAiRole(attacker, battle)) {
      case 'all-out-attacker': return 0;
      case 'setup-attacker':
      case 'trick-room-attacker': return 5;
      case 'trick-room-setter': return 8;
      case 'utility': return 4;
      case 'phazer': return 9;
      case 'team-support': return 3;
    }
  }
  switch (getRadicalRedSinglesAiRole(attacker, battle)) {
    case 'pure-attacker': return 0;
    case 'setup-stats-sweeper': return 8;
    case 'baton-pass-support': return 4;
    case 'setup-status-sweeper':
    case 'stall':
      return getRadicalRedStatusViabilityBonus(attacker, target, battle, 2);
    case 'cleric':
    case 'screens-support':
    case 'phazing-support':
    case 'hazard-setter':
      return getRadicalRedStatusViabilityBonus(attacker, target, battle, 1);
  }
  return 0;
}

/** CFRU Laser Focus viability: only spend the turn if the user can survive to cash in. */
export function getRadicalRedLaserFocusMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
  predictedDefenderMove?: any,
): number {
  if (canTargetKnockOutTrainer(attacker, target, battle, 1)) return 0;
  const movesFirst = actsBefore(attacker, move, target, battle, predictedDefenderMove);
  if (movesFirst === true) {
    if (canTargetKnockOutTrainer(target, attacker, battle, 1)) return 0;
  } else if (canTargetKnockOutTrainer(target, attacker, battle, 2)) {
    return 0;
  }
  return getRadicalRedStatusViabilityBonus(attacker, target, battle, 1);
}

/** CFRU Snatch viability: reward only a predicted move with the Snatch flag. */
export function getRadicalRedSnatchMoveBonus(
  attacker: any,
  target: any,
  battle: any,
  predictedDefenderMove?: any,
): number {
  if (!predictedDefenderMove?.flags?.snatch) return 0;
  return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
}

/** CFRU Psych Up viability: copy a meaningful +2-or-higher foe stat stage. */
export function getRadicalRedPsychUpMoveBonus(
  attacker: any,
  target: any,
  battle: any,
): number {
  if (id(getEffectiveAbility(attacker, battle)) === 'contrary') return -8;
  const targetBoosts = target?.boosts ?? {};
  const attackerBoosts = attacker?.boosts ?? {};
  const usefulBoosts = Object.entries(targetBoosts).filter(([stat, amount]) =>
    Number(amount) >= 2 && Number(amount) > Number(attackerBoosts[stat] ?? 0),
  );
  if (!usefulBoosts.length) return -8;
  const role = getRadicalRedSinglesAiRole(attacker, battle);
  if (role === 'pure-attacker' || role === 'setup-stats-sweeper') return 6;
  return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
}

/** CFRU Imprison viability: strongest when the foe is predicted to use a shared move. */
export function getRadicalRedImprisonMoveBonus(
  attacker: any,
  target: any,
  battle: any,
  predictedDefenderMove?: any,
): number {
  if (!predictedDefenderMove) return getRadicalRedStatusViabilityBonus(attacker, target, battle, 1);
  const predictedId = id(String(predictedDefenderMove.id ?? predictedDefenderMove.name ?? ''));
  const attackerMoveIds = new Set(getUsableMoveSlots(attacker).map((slot: any) =>
    id(String(slot.id ?? slot.move ?? '')),
  ));
  return getRadicalRedStatusViabilityBonus(
    attacker, target, battle, attackerMoveIds.has(predictedId) ? 3 : 1,
  );
}

/** CFRU Spite viability: punish low remaining PP or a predicted status action. */
export function getRadicalRedSpiteMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
  predictedDefenderMove?: any,
): number {
  if (!predictedDefenderMove) return 0;
  if (String(predictedDefenderMove.category ?? '').toLowerCase() === 'status') {
    return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
  }
  const movesFirst = actsBefore(attacker, move, target, battle, predictedDefenderMove);
  if (movesFirst !== true) return 0;
  const predictedId = id(String(predictedDefenderMove.id ?? predictedDefenderMove.name ?? ''));
  const predictedSlot = getUsableMoveSlots(target).find((slot: any) =>
    id(String(slot.id ?? slot.move ?? '')) === predictedId,
  );
  return predictedSlot && Number(predictedSlot.pp ?? 0) <= 4
    ? getRadicalRedStatusViabilityBonus(attacker, target, battle, 3)
    : 0;
}

/** CFRU Charge and Stockpile move-effect decisions. */
export function getRadicalRedChargeStockpileMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
): number {
  const moveId = id(String(move?.id ?? move?.name ?? ''));
  const moves = getUsableMoveSlots(attacker).map((slot: any) => rrDex.moves.get(slot.id));
  if (moveId === 'stockpile') {
    if (moves.some((candidate: any) =>
      ['swallow', 'spitup'].includes(id(String(candidate?.id ?? ''))),
    )) return getRadicalRedStatusViabilityBonus(attacker, target, battle, 2);
    if (id(getEffectiveAbility(attacker, battle)) === 'contrary') return -8;
    return getRadicalRedStatBoostMoveBonus(
      { ...move, boosts: move?.boosts ?? { def: 1, spd: 1 } }, attacker, target, battle,
    );
  }
  if (moveId === 'charge') {
    if (moves.some((candidate: any) => isRrCalcDamageMove(candidate) &&
        id(String(candidate?.type ?? '')) === 'electric')) {
      return getRadicalRedStatusViabilityBonus(attacker, target, battle, 2);
    }
    return getRadicalRedStatBoostMoveBonus(
      { ...move, boosts: move?.boosts ?? { spd: 1 } }, attacker, target, battle,
    );
  }
  return 0;
}

/** CFRU Belly Drum: require a usable physical follow-up and enough HP to pay the cost. */
export function getRadicalRedBellyDrumMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
): number {
  const maxHp = Math.max(1, Number(attacker?.maxhp ?? attacker?.maxHp ?? 1));
  if (Number(attacker?.hp ?? 0) <= Math.floor(maxHp / 2) ||
      id(getEffectiveAbility(attacker, battle)) === 'contrary' ||
      Number(attacker?.boosts?.atk ?? 0) >= 6) return -8;
  const hasPhysicalFollowUp = getUsableMoveSlots(attacker).some((slot: any) => {
    const candidate = rrDex.moves.get(slot.id);
    return isRrCalcDamageMove(candidate) &&
      String(candidate?.category ?? '').toLowerCase() === 'physical';
  });
  if (!hasPhysicalFollowUp) return -8;

  const setupScore = getRadicalRedStatBoostMoveBonus(
    { ...move, boosts: { atk: 6 } }, attacker, target, battle,
  );
  if (setupScore <= -8) return -8;
  const role = getRadicalRedSinglesAiRole(attacker, battle);
  return ['pure-attacker', 'setup-stats-sweeper'].includes(role)
    ? setupScore + 1
    : setupScore;
}

/** Role-aware scoring for positive stat-boost secondaries on damaging moves. */
/** CFRU Leech Seed viability: reject Grass, existing seeds, Rapid Spin, and healing counterplay. */
export function getRadicalRedLeechSeedMoveBonus(
  attacker: any,
  target: any,
  battle: any,
): number {
  const targetAbility = id(getEffectiveAbility(target, battle));
  const targetMoves = getUsableMoveSlots(target).map((slot: any) => id(String(slot.id)));
  if (getSafePokemonTypes(target).includes('Grass') ||
      target?.volatiles?.leechseed ||
      targetMoves.includes('rapidspin') ||
      ['liquidooze', 'magicguard'].includes(targetAbility)) return -8;
  return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
}

/** CFRU Pain Split's HP-equalization threshold and recovery turn-order checks. */
export function getRadicalRedPainSplitMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
  predictedDefenderMove?: any,
): number {
  const hp = Math.max(0, Number(attacker?.hp ?? 0));
  const targetHp = Math.max(0, Number(target?.hp ?? 0));
  const maxHp = Math.max(1, Number(attacker?.maxhp ?? attacker?.maxHp ?? 1));
  const newHealth = Math.floor((hp + targetHp) / 2);
  const healthBenchmark = Math.floor(hp * 12 / 10);
  if (newHealth <= healthBenchmark || hp >= maxHp) return -8;
  const healAmount = Math.min(maxHp - hp, Math.max(0, newHealth - hp));
  if (healAmount <= 0) return -8;

  const incapacitated = ['slp', 'frz'].includes(id(String(target?.status ?? ''))) ||
    Boolean(target?.volatiles?.flinch);
  const targetDamage = incapacitated ? 0 : getTargetTrainerDamage(target, attacker, battle);
  if (targetDamage <= 0) return -8;
  const targetCanKo = targetDamage >= hp;
  const targetCan2Hko = targetDamage * 2 >= hp;
  const movesFirst = actsBefore(attacker, move, target, battle, predictedDefenderMove);
  let shouldRecover = false;
  if (movesFirst === true) {
    if (targetCanKo && hp + healAmount > targetDamage) shouldRecover = true;
    else if (targetCan2Hko && !incapacitated && healAmount > hp) shouldRecover = true;
  } else if (movesFirst === false && !targetCanKo && !incapacitated &&
      targetCan2Hko && hp - targetDamage + healAmount > targetDamage) {
    shouldRecover = true;
  }
  if (!shouldRecover) return -8;

  if (battle?.gameType === 'doubles') {
    const role = getRadicalRedDoublesAiRole(attacker, battle);
    if (role === 'trick-room-setter') return 16;
    return doublesRoleBonus(role, 5);
  }
  return getRadicalRedSinglesAiRole(attacker, battle) === 'stall'
    ? getRadicalRedStatusViabilityBonus(attacker, target, battle, 2)
    : 3;
}

/** CFRU ShouldUseWishAromatherapy and cleric refresh viability. */
export function getRadicalRedClericMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
): number {
  const moveId = id(String(move?.id ?? move?.name ?? ''));
  const role = getRadicalRedSinglesAiRole(attacker, battle);
  const party = Array.isArray(attacker?.side?.pokemon) ? attacker.side.pokemon : [];
  const livingParty = party.filter((pokemon: any) =>
    pokemon && !pokemon.fainted && Number(pokemon.hp ?? 0) > 0,
  );
  if (moveId === 'wish') {
    if (role !== 'cleric' || !livingParty.length) return -8;
    const partyNeedsHealing = livingParty.some((pokemon: any) => {
      const maxHp = Math.max(1, Number(pokemon.maxhp ?? pokemon.maxHp ?? 1));
      return Number(pokemon.hp ?? 0) / maxHp < 0.65;
    });
    if (!partyNeedsHealing) return -8;
    if (livingParty.length === 1) {
      const targetDamage = getTargetTrainerDamage(target, attacker, battle);
      const targetCan2Hko = targetDamage * 2 >= Number(attacker?.hp ?? 0);
      const hasProtection = getUsableMoveSlots(attacker).some((slot: any) =>
        ['protect', 'detect', 'kingsshield', 'spikyshield', 'banefulbunker', 'silktrap', 'burningbulwark']
          .includes(id(String(slot.id))),
      );
      if ((targetCan2Hko && !hasProtection) || willFaintFromSecondaryDamage(attacker, battle)) return -8;
    }
    const targetParty = Array.isArray(target?.side?.pokemon)
      ? target.side.pokemon.filter((pokemon: any) =>
          pokemon && !pokemon.fainted && Number(pokemon.hp ?? 0) > 0,
        )
      : [];
    if (targetParty.length === 1 && canTargetKnockOutTrainer(attacker, target, battle, 1)) return -8;
    return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
  }

  if (moveId === 'healbell' || moveId === 'aromatherapy') {
    const hasCureTarget = livingParty.some((pokemon: any) =>
      Boolean(pokemon.status || pokemon.statusState?.status) &&
      !(moveId === 'healbell' && id(getEffectiveAbility(pokemon, battle)) === 'soundproof'),
    );
    const attackerNeedsCure = Boolean(attacker?.status || attacker?.statusState?.status);
    if (!hasCureTarget && !attackerNeedsCure) return -8;
    if (role === 'cleric' || attackerNeedsCure) {
      return getRadicalRedStatusViabilityBonus(attacker, target, battle, 3);
    }
  }
  return -8;
}

/** CFRU ShouldPivot + IncreasePivotViability, using the current bench switch scorer. */
export function getRadicalRedPivotMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
): number {
  const moveId = id(String(move?.id ?? move?.name ?? ''));
  const pivotIds = new Set([
    'uturn', 'voltswitch', 'flipturn', 'partingshot', 'teleport',
    'batonpass', 'shedtail', 'chillyreception',
  ]);
  if (!move?.selfSwitch && !pivotIds.has(moveId)) return 0;
  if (willFaintFromContactDamage(attacker, target, move, battle)) return -9;

  const party = Array.isArray(attacker?.side?.pokemon) ? attacker.side.pokemon : [];
  const active = attacker?.side?.active ?? [attacker];
  const bench = party.filter((pokemon: any) =>
    pokemon && pokemon !== attacker && !active.includes(pokemon) &&
    !pokemon.fainted && Number(pokemon.hp ?? 0) > 0,
  );
  // CFRU permits a pivot move to remain a damaging option even when no
  // replacement exists; it simply cannot receive a switch bonus.
  if (!bench.length) return 0;

  const maxHp = Math.max(1, Number(attacker?.maxhp ?? attacker?.maxHp ?? 1));
  const activeEntryHp = getSwitchInHpAfterEntry(attacker, battle);
  if (activeEntryHp <= 0 || maxHp - activeEntryHp >= Math.ceil(maxHp / 4)) return -9;

  const scoredBench = bench.map((pokemon: any) => ({
    pokemon,
    score: switchInScore(pokemon, [target], battle),
  }));
  const best = chooseHighestSwitchScore<{ pokemon: any; score: number }>(
    scoredBench, battle, true,
  );
  if (!best || getSwitchInHpAfterEntry(best.pokemon, battle) <= 0) return -9;

  const activeScore = switchInScore(attacker, [target], battle);
  const candidateScore = best.score;
  const candidateOutspeeds =
    getSwitchInEffectiveSpeed(best.pokemon, battle) >= getRadicalRedEffectiveSpeed(target, battle);
  const candidateResistsAll = candidateScore >= 17;
  const candidateCanRemoveHazards = getUsableMoveSlots(best.pokemon).some((slot: any) =>
    ['rapidspin', 'defog', 'mortalspin'].includes(id(String(slot.id))),
  );

  const targetMoves = getUsableMoveSlots(target)
    .map((slot: any) => rrDex.moves.get(slot.id))
    .filter((candidate: any) => isRrCalcDamageMove(candidate));
  const targetPriority = Math.max(0, ...targetMoves.map((candidate: any) =>
    getEffectiveMovePriority(target, candidate, battle),
  ));
  const attackerPriority = getEffectiveMovePriority(attacker, move, battle);
  const attackerMovesFirst = attackerPriority > targetPriority ||
    (attackerPriority === targetPriority &&
      pokemonStat(attacker, 'spe') > pokemonStat(target, 'spe'));

  const targetDamage = getTargetTrainerDamage(target, attacker, battle);
  const hp = Number(attacker?.hp ?? 0);
  const targetCanKo = targetDamage >= hp;
  const targetCan2Hko = targetDamage > 0 && targetDamage * 2 >= hp;
  const role = getRadicalRedSinglesAiRole(attacker, battle);
  const hasUsefulStatBoost = ['pure-attacker', 'setup-stats-sweeper', 'setup-status-sweeper'].includes(role) &&
    (Number(attacker?.boosts?.atk ?? 0) > 0 ||
      Number(attacker?.boosts?.spa ?? 0) > 0 ||
      Number(attacker?.boosts?.spe ?? 0) > 0);
  const targetHasLargeEvasionBoost = Number(target?.boosts?.evasion ?? 0) >= 6;
  const shouldAvoidPivotForBoost = hasUsefulStatBoost && !targetHasLargeEvasionBoost;

  const pivotDamage = isRrCalcDamageMove(move)
    ? getDamage(attacker, target, move.name, battle, { skipTurnOrder: true })
    : null;
  const pivotMaxDamage = pivotDamage
    ? estimateRadicalRedTrainerAiDamage(pivotDamage.max)
    : 0;
  const otherMaxDamage = Math.max(0, ...getUsableMoveSlots(attacker)
    .filter((slot: any) => id(String(slot.id)) !== moveId)
    .map((slot: any) => rrDex.moves.get(slot.id))
    .filter((candidate: any) => isRrCalcDamageMove(candidate))
    .map((candidate: any) => {
      const damage = getDamage(attacker, target, candidate.name, battle, { skipTurnOrder: true });
      return damage ? estimateRadicalRedTrainerAiDamage(damage.max) : 0;
    }));
  const pivotIsOnlyKoMove = pivotMaxDamage >= Number(target?.hp ?? Infinity) &&
    otherMaxDamage < Number(target?.hp ?? Infinity);

  if (shouldAvoidPivotForBoost) return pivotMaxDamage >= otherMaxDamage && pivotMaxDamage > 0 ? -9 : 0;

  let shouldPivot = false;
  let pivotImmediately = false;
  if (targetCanKo && attackerMovesFirst) {
    if (pivotIsOnlyKoMove || otherMaxDamage >= Number(target?.hp ?? Infinity)) return 0;
    // If another move can KO, keep it; pivoting is only useful when the
    // trainer cannot finish the opponent before it retaliates.
    shouldPivot = candidateScore >= activeScore + 8 || candidateResistsAll;
    pivotImmediately = shouldPivot;
  } else if (targetCanKo && !attackerMovesFirst) {
    return 0; // A slower pivot cannot escape the incoming KO.
  } else if (targetCan2Hko && !attackerMovesFirst) {
    shouldPivot = ['pure-attacker', 'setup-stats-sweeper', 'setup-status-sweeper'].includes(role) &&
      candidateOutspeeds && (candidateResistsAll || candidateCanRemoveHazards);
  } else if (targetCan2Hko && attackerMovesFirst) {
    const targetAbility = id(getEffectiveAbility(target, battle));
    const targetHasSashOrSturdy = id(String(target?.item ?? '')) === 'focussash' ||
      ['sturdy', 'multiscale', 'shadowshield'].includes(targetAbility);
    shouldPivot = role === 'pure-attacker' || role === 'setup-stats-sweeper' ||
      role === 'setup-status-sweeper'
      ? isRrCalcDamageMove(move) && candidateResistsAll && targetHasSashOrSturdy
      : false;
  } else if (candidateScore >= activeScore + 8 &&
      (candidateOutspeeds || candidateResistsAll || candidateCanRemoveHazards)) {
    shouldPivot = true;
  }

  if (willFaintFromSecondaryDamage(attacker, battle) &&
      candidateScore >= activeScore + 8 && !shouldAvoidPivotForBoost) {
    shouldPivot = true;
  }

  if (!shouldPivot) {
    return pivotMaxDamage > 0 && pivotMaxDamage >= otherMaxDamage ? -9 : 0;
  }
  if (pivotImmediately) return 9;
  switch (role) {
    case 'pure-attacker': return 3;
    case 'setup-stats-sweeper':
    case 'setup-status-sweeper':
    case 'stall':
    case 'baton-pass-support': return 9;
    case 'cleric':
    case 'screens-support': return 7;
    case 'phazing-support': return 4;
    case 'hazard-setter': return 3;
  }
  return 0;
}

/** CFRU ShouldProtect decision gates, expressed as move-score adjustments. */
export function getRadicalRedProtectMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
): number {
  const moveId = id(String(move?.id ?? move?.name ?? ''));
  const lastMoveId = id(String(attacker?.lastMove?.id ?? attacker?.lastMove?.name ?? attacker?.lastMove ?? ''));
  if (lastMoveId === moveId) return -12;

  const targetIncapacitated = ['slp', 'frz'].includes(id(String(target?.status ?? ''))) ||
    Boolean(target?.volatiles?.flinch);
  if (targetIncapacitated) return -8;
  if (willFaintFromSecondaryDamage(attacker, battle)) return -8;

  const ability = id(getEffectiveAbility(attacker, battle));
  const item = id(String(attacker?.item ?? ''));
  const attackerMoves = getUsableMoveSlots(attacker).map((slot: any) => id(String(slot.id)));
  const hasFacade = attackerMoves.includes('facade');
  const holdingUsefulStatusOrb =
    (item === 'toxicorb' && ['poisonheal', 'toxicboost', 'quickfeet', 'magicguard'].includes(ability)) ||
    (item === 'flameorb' && ['guts', 'flareboost', 'magicguard'].includes(ability)) ||
    ((item === 'toxicorb' || item === 'flameorb') && hasFacade);
  if (holdingUsefulStatusOrb) return 8;
  if (ability === 'moody' && Object.values(attacker?.boosts ?? {}).some((stage: any) => Number(stage) < 6)) {
    return 8;
  }
  if (ability === 'speedboost' &&
      pokemonStat(attacker, 'spe') <= pokemonStat(target, 'spe') &&
      Number(attacker?.boosts?.spe ?? 0) < 6) {
    return 8;
  }

  if (Number(target?.hp ?? 0) > 0 && willFaintFromSecondaryDamage(target, battle)) return 6;
  const targetHasResidual = Boolean(
    target?.status || target?.volatiles?.leechseed || target?.volatiles?.curse ||
    target?.volatiles?.partiallytrapped || target?.volatiles?.saltcure ||
    target?.side?.sideConditions?.seaoffire,
  );
  if (targetHasResidual) return 6;

  const targetMoves = getUsableMoveSlots(target)
    .map((slot: any) => rrDex.moves.get(slot.id))
    .filter((candidate: any) => candidate?.exists);
  if (targetMoves.some((candidate: any) =>
    ['explosion', 'selfdestruct', 'mistyexplosion'].includes(id(String(candidate.id))),
  )) return 8;
  if (target?.volatiles?.fly || target?.volatiles?.dig ||
      target?.volatiles?.dive || target?.volatiles?.bounce) return 6;

  const targetDamage = getTargetTrainerDamage(target, attacker, battle);
  if (targetDamage >= Number(attacker?.hp ?? 0)) return 8;
  if (targetDamage > 0 && targetDamage * 2 >= Number(attacker?.hp ?? 0)) return 6;

  const party = attacker?.side?.pokemon;
  const livingParty = Array.isArray(party)
    ? party.filter((pokemon: any) => pokemon && !pokemon.fainted && Number(pokemon.hp ?? 0) > 0).length
    : 0;
  if (attacker?.volatiles?.yawn && livingParty === 1 &&
      !canTargetKnockOutTrainer(attacker, target, battle, 1) &&
      canTargetKnockOutTrainer(target, attacker, battle, 1)) {
    return 8;
  }
  return -4;
}

/**
 * Approximate CFRU ShouldTryToSetUpStat + IncreaseStatViability.
 * The ROM-specific checks that depend on turn prediction are conservative:
 * do not set up into an immediate KO, a slower 2HKO, Unaware, or Haze/Clear Smog.
 */
export function getRadicalRedStatBoostMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
  predictedDefenderMove?: any,
): number {
  const boosts = Object.entries((move?.boosts ?? {}) as Record<string, number>)
    .filter(([stat, amount]) =>
      Number(amount) > 0 && Number(attacker?.boosts?.[stat] ?? 0) < 6,
    );
  if (!boosts.length) return -8;

  const attackerAbility = id(getEffectiveAbility(attacker, battle));
  if (attackerAbility === 'contrary' || willFaintFromSecondaryDamage(attacker, battle)) return -8;

  const attackerMoves = getUsableMoveSlots(attacker).map((slot: any) => id(String(slot.id)));
  const hasStoredPowerSynergy = attackerMoves.some((moveId) =>
    ['storedpower', 'powertrip'].includes(moveId),
  );
  const targetAbility = id(getEffectiveAbility(target, battle));
  if (targetAbility === 'unaware' && !hasStoredPowerSynergy) return -8;

  const targetUsableMoves = getUsableMoveSlots(target)
    .map((slot: any) => rrDex.moves.get(slot.id))
    .filter((candidate: any) => candidate?.exists);
  const targetMoves = targetUsableMoves.filter((candidate: any) => isRrCalcDamageMove(candidate));
  const targetCanResetBoosts = targetUsableMoves.some((candidate: any) =>
    ['haze', 'clearsmog'].includes(id(String(candidate.id))),
  );
  if (targetCanResetBoosts && !hasStoredPowerSynergy) return -8;

  if (canTargetKnockOutTrainer(target, attacker, battle, 1)) return -8;

  const attackerMovesFirst = actsBefore(
    attacker, move, target, battle, predictedDefenderMove,
  );
  const speedBoost = boosts.find(([stat]) => stat === 'spe');
  let fasterAfterSpeedBoost = false;
  if (speedBoost && !battle?.field?.pseudoWeather?.trickroom) {
    const currentStage = Number(attacker?.boosts?.spe ?? 0);
    const simpleMultiplier = attackerAbility === 'simple' ? 2 : 1;
    const nextStage = Math.min(6, currentStage + Number(speedBoost[1]) * simpleMultiplier);
    if (nextStage > currentStage) {
      const boostedAttacker = {
        ...attacker,
        boosts: { ...(attacker?.boosts ?? {}), spe: nextStage },
      };
      fasterAfterSpeedBoost =
        getRadicalRedEffectiveSpeed(boostedAttacker, battle) >=
        getRadicalRedEffectiveSpeed(target, battle);
    }
  }
  if (attackerMovesFirst !== true &&
      canTargetKnockOutTrainer(target, attacker, battle, 2) &&
      !fasterAfterSpeedBoost) return -8;

  const role = getRadicalRedSinglesAiRole(attacker, battle);
  if (role === 'pure-attacker' || role === 'setup-stats-sweeper') return 4;

  if (role === 'baton-pass-support') {
    const statNames = boosts.map(([stat]) => stat);
    if (statNames.includes('evasion')) return 6;
    if (statNames.some((stat) => ['atk', 'spa', 'spe', 'accuracy'].includes(stat))) return 5;
    if (statNames.some((stat) => ['def', 'spd'].includes(stat))) return 4;
    return 0;
  }

  return getRadicalRedStatusViabilityBonus(attacker, target, battle, 1);
}

/** Score a damaging move's beneficial self-boost secondary (e.g. Flame Charge, Power-Up Punch). */
export function getRadicalRedDamagingStatBoostMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
  predictedDefenderMove?: any,
): number {
  if (!isRrCalcDamageMove(move) || !attacker || !target || battle?.gameType === 'doubles') return 0;
  // A pending voluntary switch is scored against the outgoing target.
  // Preserve the observed pre-switch choice instead of valuing a boost
  // against a Pokémon that is leaving.
  const pendingPlayerChoices = String(battle?.teamCheckPendingPlayerChoice ?? '')
    .split(',').map((choice: string) => choice.trim());
  if (pendingPlayerChoices.some((choice: string) => /^switch\s+\d+/.test(choice))) return 0;
  const attackerAbility = id(getEffectiveAbility(attacker, battle));
  if (attackerAbility === 'sheerforce') return 0;
  const secondaries = Array.isArray(move.secondaries)
    ? move.secondaries
    : move.secondary ? [move.secondary] : [];
  let bestBonus = 0;
  for (const secondary of secondaries) {
    const rawBoosts = secondary?.self?.boosts;
    if (!rawBoosts || typeof rawBoosts !== 'object') continue;
    let chance = Number(secondary?.chance ?? 100);
    if (attackerAbility === 'serenegrace') chance = Math.min(100, chance * 2);
    if (chance < 75) continue;
    const boosts = Object.fromEntries(Object.entries(rawBoosts as Record<string, unknown>)
      .filter(([stat, amount]) =>
        Number(amount) > 0 && Number(attacker?.boosts?.[stat] ?? 0) < 6,
      ));
    if (!Object.keys(boosts).length) continue;
    const setupScore = getRadicalRedStatBoostMoveBonus(
      { ...move, boosts }, attacker, target, battle, predictedDefenderMove,
    );
    if (setupScore <= -8) continue;
    const role = getRadicalRedSinglesAiRole(attacker, battle);
    let bonus = setupScore;
    if (role === 'pure-attacker' || role === 'setup-stats-sweeper') {
      if (Number(boosts.spe ?? 0) > 0) {
        // EFFECT_SPEED_UP uses IncreaseStatViability(..., boost=3): +6.
        // CFRU GetTeamMaxSpeed includes every non-empty, non-egg party slot.
        // It does not exclude fainted Pokemon; only the active battler uses
        // current battle Speed while benched Pokemon use their calculated Speed.
        const opposingParty = target?.side?.pokemon?.filter((pokemon: any) =>
          pokemon && pokemon.species && !pokemon.isEgg && !pokemon.egg,
        ) ?? [target];
        const fastestOpponent = Math.max(0, ...opposingParty.map((pokemon: any) =>
          getRadicalRedEffectiveSpeed(pokemon, battle),
        ));
        if (getRadicalRedEffectiveSpeed(attacker, battle) > fastestOpponent) continue;
        bonus = 6;
      } else if (Number(boosts.atk ?? 0) > 0 || Number(boosts.spa ?? 0) > 0) {
        // EFFECT_ATTACK_UP_HIT / the offensive setup path uses boost=2: +5.
        bonus = 5;
      }
    }
    bestBonus = Math.max(bestBonus, bonus);
  }
  return bestBonus;
}

/** CFRU gate for the slow-KO bonus: the predicted foe must not faint on its own. */
export function shouldApplyRadicalRedSlowKoBonus(
  attacker: any,
  target: any,
  predictedDefenderMove: any,
  battle: any,
): boolean {
  if (!predictedDefenderMove) return false;
  if (getUsableMoveSlots(attacker).some((slot: any) => id(String(slot.id)) === 'protect')) return false;

  const predictedMoveId = id(String(predictedDefenderMove.id ?? predictedDefenderMove.name ?? ''));
  const predictedMoveHeals = Boolean(predictedDefenderMove.heal) ||
    ['rest', 'wish'].includes(predictedMoveId);
  const trainerHasMoxie = id(getEffectiveAbility(attacker, battle)) === 'moxie';
  const predictedFoeWillFaint = willFaintFromSecondaryDamage(target, battle) ||
    willFaintFromContactDamage(target, attacker, predictedDefenderMove, battle);
  return !predictedFoeWillFaint || predictedMoveHeals || trainerHasMoxie;
}

/** CFRU's self-destruct scoring: only reward a sacrifice when its context justifies it. */
export function getRadicalRedExplosionMoveBonus(
  move: any,
  attacker: any,
  target: any,
  battle: any,
  predictedDefenderMove?: any,
): number {
  const moveId = id(String(move?.id ?? move?.name ?? ''));
  if (!['explosion', 'selfdestruct', 'mistyexplosion'].includes(moveId)) return 0;

  const attackerAbility = id(getEffectiveAbility(attacker, battle));
  const activePokemon = [
    ...(attacker?.side?.active ?? []),
    ...(target?.side?.active ?? []),
    attacker,
    target,
  ];
  const dampActive = activePokemon.some((pokemon: any) =>
    pokemon && id(getEffectiveAbility(pokemon, battle)) === 'damp',
  );
  const moldBreaker = ['moldbreaker', 'teravolt', 'turboblaze'].includes(attackerAbility);
  const semiInvulnerable = Boolean(
    target?.volatiles?.fly || target?.volatiles?.dig || target?.volatiles?.dive ||
    target?.volatiles?.bounce || target?.volatiles?.phantomforce ||
    target?.volatiles?.shadowforce || target?.volatiles?.skydrop,
  );
  const movesFirst = actsBefore(attacker, move, target, battle, predictedDefenderMove);
  let bonus = 0;
  if (dampActive && !moldBreaker) bonus -= 10;
  else if (semiInvulnerable && movesFirst === true) bonus -= 10;

  const explosionDamage = getDamage(attacker, target, move.name, battle, { skipTurnOrder: true });
  const explosionCanKo = Boolean(explosionDamage &&
    estimateRadicalRedTrainerAiDamage(explosionDamage.max) >= Number(target?.hp ?? Infinity));
  const targetParty = target?.side?.pokemon;
  const livingTargets = Array.isArray(targetParty)
    ? targetParty.filter((pokemon: any) =>
        pokemon && !pokemon.fainted && Number(pokemon.hp ?? 0) > 0,
      ).length
    : 0;
  const otherMoveCanKo = getUsableMoveSlots(attacker).some((slot: any) => {
    const candidateId = id(String(slot.id));
    if (['explosion', 'selfdestruct', 'mistyexplosion'].includes(candidateId)) return false;
    const candidate = rrDex.moves.get(slot.id);
    if (!isRrCalcDamageMove(candidate)) return false;
    const candidateDamage = getDamage(attacker, target, candidate.name, battle, { skipTurnOrder: true });
    return Boolean(candidateDamage &&
      estimateRadicalRedTrainerAiDamage(candidateDamage.max) >= Number(target?.hp ?? Infinity));
  });

  if (battle?.gameType === 'doubles') {
    const partner = (target?.side?.active ?? []).find((pokemon: any) =>
      pokemon && pokemon !== target && !pokemon.fainted && Number(pokemon.hp ?? 0) > 0,
    );
    const partnerDamage = partner
      ? getDamage(attacker, partner, move.name, battle, { skipTurnOrder: true })
      : null;
    const partnerCanKo = Boolean(partnerDamage &&
      estimateRadicalRedTrainerAiDamage(partnerDamage.max) >= Number(partner?.hp ?? Infinity));
    if (!explosionCanKo || !partnerCanKo || livingTargets >= 3) bonus -= 4;
  } else if (!(livingTargets === 1 && explosionCanKo)) {
    if (!explosionCanKo || (livingTargets >= 2 && otherMoveCanKo)) bonus -= 4;
  }

  const item = id(String(attacker?.item ?? ''));
  const moveType = id(String(move?.type ?? ''));
  const gemBoost = item === `${moveType}gem`;
  const hp = Number(attacker?.hp ?? 0);
  const maxHp = Math.max(1, Number(attacker?.maxhp ?? hp));
  const custapBoost = item === 'custapberry' && hp * 4 <= maxHp;
  const predictedActionIsNotProtect = Boolean(predictedDefenderMove) &&
    id(String(predictedDefenderMove.id ?? predictedDefenderMove.name ?? '')) !== 'protect';
  if (predictedActionIsNotProtect) {
    if (gemBoost || custapBoost) {
      bonus += 4;
    } else if (!otherMoveCanKo) {
      const attackerCan2Hko = getTargetTrainerDamage(attacker, target, battle) * 2 >=
        Number(target?.hp ?? Infinity);
      const targetCanKo = canTargetKnockOutTrainer(target, attacker, battle, 1);
      const targetCan2Hko = canTargetKnockOutTrainer(target, attacker, battle, 2);
      const safeToAvoidExplosion = movesFirst === true
        ? attackerCan2Hko && !targetCanKo
        : attackerCan2Hko && !targetCan2Hko;
      if (!safeToAvoidExplosion) bonus += 4;
    }
  }
  return bonus;
}

function isRadicalRedItemUnremovable(itemId: string, itemData: any): boolean {
  return Boolean(itemData?.megaStone || itemData?.isMegaStone ||
    itemData?.zMove || itemData?.isZ || itemData?.isMail) ||
    itemId.endsWith('iumz') ||
    ['mail', 'griseousorb', 'rustedsword', 'rustedshield', 'redorb', 'blueorb'].includes(itemId);
}

export function getRadicalRedKnockOffBonus(attacker: any, target: any): number {
  const itemId = id(String(target?.item ?? ''));
  if (!itemId || target?.itemState?.knockedOff) return 0;
  const itemData = rrDex.items.get(itemId);
  if (isRadicalRedItemUnremovable(itemId, itemData)) return 0;
  if (['stickybarb', 'laggingtail', 'ironball'].includes(itemId)) return 0;
  if (getUsableMoveSlots(attacker).some((slot: any) => id(String(slot.id)) === 'poltergeist')) return 0;
  return 3;
}

/** Counter-family moves need a predicted, damaging hit of the matching category first. */
export function isRadicalRedCounterMoveValid(
  move: any,
  attacker: any,
  target: any,
  predictedDefenderMove: any,
  battle: any,
): boolean {
  if (!predictedDefenderMove || target?.volatiles?.substitute) return false;
  const moveId = id(String(move?.id ?? move?.name ?? ''));
  const predictedCategory = String(predictedDefenderMove.category ?? '').toLowerCase();
  if (!['physical', 'special'].includes(predictedCategory)) return false;
  if (moveId === 'counter' && predictedCategory !== 'physical') return false;
  if (moveId === 'mirrorcoat' && predictedCategory !== 'special') return false;
  if (!['counter', 'mirrorcoat', 'metalburst'].includes(moveId)) return false;
  const predictedDamage = getDamage(
    target, attacker, predictedDefenderMove.name, battle, { skipTurnOrder: true },
  );
  if (!predictedDamage || predictedDamage.max <= 0) return false;
  if (moveId === 'metalburst' &&
      actsBefore(attacker, move, target, battle, predictedDefenderMove) === true) return false;
  return true;
}

/** Sucker Punch only works if the predicted target action deals damage this turn. */
export function isRadicalRedSuckerPunchValid(predictedMove: any, battle?: any): boolean {
  if (!predictedMove) return false;
  const category = String(predictedMove.category ?? '').toLowerCase();
  if (!['physical', 'special'].includes(category)) return false;
  const moveId = id(String(predictedMove.id ?? predictedMove.name ?? ''));
  if (['bide', 'futuresight', 'doomdesire'].includes(moveId)) return false;
  if (predictedMove.flags?.charge) {
    const weather = id(String(battle?.field?.weather ?? ''));
    if (!(['solarbeam', 'solarblade'].includes(moveId) &&
        ['sunnyday', 'desolateland'].includes(weather))) return false;
  }
  return true;
}

/** Fake Out and First Impression are only viable on the first active turn. */
export function getRadicalRedFirstTurnMoveBonus(
  move: any,
  isFirstTurn: boolean,
  isTrainer: boolean,
): number {
  const moveId = id(String(move?.id ?? move?.name ?? ''));
  if (!['fakeout', 'firstimpression'].includes(moveId)) return 0;
  return isFirstTurn ? (isTrainer ? 8 : 10) : (isTrainer ? -10 : -12);
}

/** CFRU's source-backed penalties for damaging moves blocked by abilities. */
function getRadicalRedAbsorbAbilityPenalty(
  attacker: any,
  target: any,
  move: any,
  battle: any,
): number | null {
  const attackerAbility = id(getEffectiveAbility(attacker, battle));
  if (['moldbreaker', 'teravolt', 'turboblaze'].includes(attackerAbility)) return null;
  const ability = id(getEffectiveAbility(target, battle, [target]));
  const resolvedType = move?.name
    ? getDamage(attacker, target, move.name, battle)?.type ?? move.type
    : move?.type;
  if ((ABSORB_ABILITIES_BY_TYPE[resolvedType] ?? []).includes(ability)) return -20;
  if (resolvedType === 'Ground' && ability === 'levitate' &&
      !battle?.field?.pseudoWeather?.gravity && id(String(move?.id ?? move?.name ?? '')) !== 'thousandarrows') {
    return -15;
  }
  if (move?.flags?.sound && ability === 'soundproof') return -10;
  if (move?.flags?.bullet && ability === 'bulletproof') return -10;
  if (move?.flags?.powder && ability === 'overcoat') return -10;
  return null;
}

/**
 * CFRU AI negative scoring for moves that activate an opposing ability.
 * The partner-target path is handled separately and intentionally does not
 * apply these penalties.
 */
function getRadicalRedAbilityTriggerPenalty(
  attacker: any,
  target: any,
  move: any,
  damage: any,
  battle: any,
): number {
  const ability = id(getEffectiveAbility(target, battle));
  const attackerAbility = id(getEffectiveAbility(attacker, battle));
  if (['moldbreaker', 'teravolt', 'turboblaze'].includes(attackerAbility)) return 0;
  const moveType = id(String(damage?.type ?? move?.type ?? ''));
  const targetHp = Number(target?.hp ?? 0);
  if (targetHp <= 0 || !Number.isFinite(targetHp)) return 0;
  const aiDamage = estimateRadicalRedTrainerAiDamage(Number(damage?.max ?? 0));
  const oneHitKo = aiDamage >= targetHp;
  const twoHitKo = aiDamage * 2 >= targetHp;
  const canRaise = (stat: string) =>
    ability !== 'contrary' && Number(target?.boosts?.[stat] ?? 0) < 6;
  const attackerFaster = getRadicalRedEffectiveSpeed(attacker, battle) >
    getRadicalRedEffectiveSpeed(target, battle);

  if (ability === 'justified' && moveType === 'dark' && canRaise('atk') &&
      !twoHitKo) {
    const hasRealPhysicalMove = getUsableMoveSlots(target).some((slot: any) => {
      const targetMove = rrDex.moves.get(slot.id);
      return targetMove?.category === 'Physical' && Number(targetMove.basePower ?? 0) > 0 &&
        !['counter', 'fakeout', 'foulplay', 'bodypress'].includes(id(String(targetMove.id ?? targetMove.name ?? '')));
    });
    if (hasRealPhysicalMove) return -4;
  }
  if (ability === 'rattled' && ['dark', 'ghost', 'bug'].includes(moveType) &&
      canRaise('spe') && !oneHitKo && attackerFaster) {
    return twoHitKo ? -1 : -9;
  }
  if (ability === 'steamengine' && ['fire', 'water'].includes(moveType) &&
      canRaise('spe') && !oneHitKo && attackerFaster) {
    return twoHitKo ? -5 : -9;
  }
  return 0;
}

/** CFRU viability penalties when a move's stat drop is blocked or backfires. */
function getRadicalRedStatDropPenalty(
  attacker: any,
  target: any,
  move: any,
  battle: any,
  targetIsPartner = false,
): number {
  const effects = [
    ...(move?.boosts ? [{ boosts: move.boosts, secondary: false }] : []),
    ...(move?.secondary ? [{ ...move.secondary, secondary: true }] : []),
    ...(Array.isArray(move?.secondaries)
      ? move.secondaries.map((effect: any) => ({ ...effect, secondary: true }))
      : []),
  ];
  const drops = effects.flatMap((effect: any) =>
    Object.entries(effect?.boosts ?? {})
      .filter(([, value]) => Number(value) < 0)
      .map(([stat]) => ({ stat, secondary: Boolean(effect.secondary) })),
  );
  if (!drops.length) return 0;

  const attackerAbility = id(getEffectiveAbility(attacker, battle));
  const bypassesAbilities = ['moldbreaker', 'teravolt', 'turboblaze'].includes(attackerAbility);
  const ability = bypassesAbilities ? '' : id(getEffectiveAbility(target, battle, [target]));
  const sameSide = targetIsPartner ||
    Boolean(attacker?.side && target?.side && attacker.side === target.side);
  const isStatusMove = String(move?.category ?? '').toLowerCase() === 'status';
  const droppedStats = new Set(drops.map((entry) => entry.stat));
  const targetBoosts = target?.boosts ?? {};
  const canRaise = (stat: string) => Number(targetBoosts[stat] ?? 0) < 6;
  const targetMoves = getUsableMoveSlots(target).map((slot: any) => rrDex.moves.get(slot.id));
  const hasPhysicalMove = targetMoves.some((entry: any) =>
    entry?.category === 'Physical' && Number(entry.basePower ?? 0) > 0 &&
      !['counter', 'fakeout', 'foulplay', 'bodypress'].includes(id(String(entry.id ?? entry.name ?? ''))));
  const hasSpecialMove = targetMoves.some((entry: any) =>
    entry?.category === 'Special' && Number(entry.basePower ?? 0) > 0 &&
      !['mirrorcoat', 'metalburst'].includes(id(String(entry.id ?? entry.name ?? ''))));

  if (ability === 'contrary' && !sameSide) return -20;
  if (ability === 'mirrorarmor') return -20;
  if (isStatusMove && !sameSide && ability === 'defiant' &&
      droppedStats.has('atk') && canRaise('atk') && hasPhysicalMove) return -8;
  if (isStatusMove && !sameSide && ability === 'competitive' &&
      canRaise('spa') && hasSpecialMove) return -8;
  if (['clearbody', 'whitesmoke', 'fullmetalbody'].includes(ability)) return -10;
  if (ability === 'hypercutter' && droppedStats.has('atk')) return -10;
  if (ability === 'bigpecks' && droppedStats.has('def')) return -10;
  if (ability === 'keeneye' && droppedStats.has('accuracy')) return -10;

  const item = id(String(target?.item ?? ''));
  const magicRoom = Boolean(battle?.field?.pseudoWeather?.magicroom);
  if (!magicRoom && item === 'clearamulet') return -10;
  if (!magicRoom && item === 'covertcloak' && drops.some((entry) => entry.secondary)) return -10;
  if (drops.some((entry) => entry.secondary) &&
      ['shielddust', 'frozenmist'].includes(ability)) return -10;
  if (target?.side?.sideConditions?.mist) return -10;
  if (!bypassesAbilities && ability === 'flowerveil' &&
      getSafePokemonTypes(target).includes('Grass')) return -10;
  return 0;
}

export function scoreMove(
  attacker: any,
  target: any,
  moveName: string,
  battle: any,
  isTrainer: boolean,
  isFirstTurn: boolean,
  allowRandomBonuses = true,
  usePredictedAction = true,
  targetIsPartner = false,
): { score: number; maxDamage: number } {
  const move = rrDex.moves.get(moveName);
  if (!move?.exists) return { score: -1000, maxDamage: 0 };
  // Psychic Terrain and anti-priority abilities block opposing attacks, not
  // an ally-targeting move aimed at the trainer's own partner.
  if (!targetIsPartner && isMovePriorityBlocked(attacker, move, target, battle)) {
    return {
      score: isTrainer ? 100 + getRadicalRedPriorityBlockPenalty(attacker, move, target, battle) : -1000,
      maxDamage: 0,
    };
  }
  if (targetIsPartner) {
    // Source notes drop own-partner targets below 101. Keep ordinary attacks
    // and harmful status moves at 100; only documented positive ability
    // triggers are allowed through until support-move weights are confirmed.
    return {
      score: (hasRadicalRedPartnerTargetSynergy(attacker, target, move, battle) ? 101 : 100) +
        getRadicalRedStatDropPenalty(attacker, target, move, battle, true),
      maxDamage: 0,
    };
  }
  // Counter, Mirror Coat and Metal Burst are zero-power attacks, not utility
  // status moves. Validate them against the trainer's predicted incoming hit
  // before the generic unsupported-damage fallback can classify them as status.
  if (isTrainer && usePredictedAction &&
      ['counter', 'mirrorcoat', 'metalburst'].includes(id(moveName))) {
    const predicted = predictPlayerMove(target, attacker, battle);
    if (!isRadicalRedCounterMoveValid(move, attacker, target, predicted, battle)) {
      return { score: -1000, maxDamage: 0 };
    }
    // Radical Red applies a 50% -10 viability penalty to Counter and Mirror
    // Coat. Metal Burst shares the hit/turn-order check but not this penalty.
    const counterPenalty = ['counter', 'mirrorcoat'].includes(id(moveName)) &&
      allowRandomBonuses && typeof battle?.randomChance === 'function' &&
      battle.randomChance(1, 2) ? -10 : 0;
    return { score: 100 + counterPenalty, maxDamage: 0 };
  }
  const metadata = getTeamCheckMoveMetadata(moveName);
  if (!metadata) {
    if (id(moveName) === 'knockoff') {
      return { score: 100 + getRadicalRedKnockOffBonus(attacker, target), maxDamage: 0 };
    }
    return { score: -1000, maxDamage: 0 };
  }
  const statusLockMove = ['taunt', 'encore', 'disable', 'torment', 'destinybond'].includes(
    id(String(move.volatileStatus ?? '')),
  );
  const statusPredictionMove = ['reflect', 'lightscreen', 'auroraveil', 'iondeluge', 'magnetrise', 'painsplit', 'spite', 'substitute', 'imprison', 'laserfocus', 'snatch', 'yawn'].includes(
    id(String(move.id ?? move.name ?? '')),
  );
  const predictedDefenderMove = isTrainer && usePredictedAction &&
      (metadata.category !== 'status' || statusLockMove || statusPredictionMove)
    ? predictPlayerMove(target, attacker, battle)
    : undefined;
  if (metadata.category === 'status' ||
      RR_CALC_UNSUPPORTED_DAMAGE_MOVE_IDS.has(id(metadata.id)) ||
      (metadata.power <= 0 && !RR_CALC_ZERO_POWER_DAMAGE_MOVE_IDS.has(id(metadata.id)))) {
    return { score: moveStatusScore(move, attacker, target, battle, predictedDefenderMove), maxDamage: 0 };
  }

  if (isMoveAbsorbedByAbility(target, move, battle, attacker)) {
    const abilityPenalty = getRadicalRedAbsorbAbilityPenalty(attacker, target, move, battle);
    // The CFRU trainer scorer penalizes known absorb/block abilities by 20
    // (type absorbers) or 10 (sound/bullet/powder blockers); they are not
    // automatically treated as impossible choices. Unknown hard blocks remain invalid.
    return { score: abilityPenalty === null ? -1000 : 100 + abilityPenalty, maxDamage: 0 };
  }


  if (isTrainer && usePredictedAction && id(moveName) === 'suckerpunch' &&
      !isRadicalRedSuckerPunchValid(predictedDefenderMove, battle)) {
    return { score: -1000, maxDamage: 0 };
  }
  if (isTrainer && usePredictedAction &&
      ['counter', 'mirrorcoat', 'metalburst'].includes(id(moveName)) &&
      !isRadicalRedCounterMoveValid(move, attacker, target, predictedDefenderMove, battle)) {
    return { score: -1000, maxDamage: 0 };
  }
  if (id(moveName) === 'poltergeist' && !target?.item) {
    return { score: -1000, maxDamage: 0 };
  }
  const damage = getDamage(attacker, target, moveName, battle, {
    predictedDefenderMove,
  });
  if (!damage) {
    // Knock Off's damage can be unresolved in a partial battle fixture, but
    // its removable-item value remains a real trainer decision signal.
    if (id(moveName) === 'knockoff') {
      return { score: 100 + getRadicalRedKnockOffBonus(attacker, target), maxDamage: 0 };
    }
    return { score: -1000, maxDamage: 0 };
  }
  const maxDamage = damage.max;
  const hp = Number(target?.hp ?? 0);
  let score = 100;

  if (maxDamage <= 0 || damage.effectiveness === 0) {
    if (id(moveName) === 'knockoff') {
      return { score: 100 + getRadicalRedKnockOffBonus(attacker, target), maxDamage: 0 };
    }
    // CFRU gives no-effect and guaranteed-miss moves a -15 viability penalty;
    // they remain selectable only when every alternative scores even worse.
    return { score: 85, maxDamage: 0 };
  } else if (isTrainer) {
    // RR 4.1's trainer AI estimates KOs as floor(max roll × 93%), then
    // prioritizes a KO it gets before the target. Otherwise it prefers its
    // strongest damaging move rather than simply maximizing raw damage.
    const aiDamage = estimateRadicalRedTrainerAiDamage(maxDamage);
    const movesFirst = actsBefore(
      attacker, move, target, battle, predictedDefenderMove,
    );
    if (aiDamage >= hp && hp > 0) {
      if (movesFirst === true && damage.accuracy >= 70) score += 9;
      else if (movesFirst === null) score += 6;
      else if (shouldApplyRadicalRedSlowKoBonus(attacker, target, predictedDefenderMove, battle)) {
        score += getRadicalRedSlowKoBonus(attacker, target, battle);
      }
    } else {
      const strongestDamage = Math.max(0, ...getUsableMoveSlots(attacker).map((slot: any) => {
        const candidateMove = rrDex.moves.get(slot.id);
        if (!isRrCalcDamageMove(candidateMove)) return 0;
        return getDamage(attacker, target, candidateMove.name, battle)?.max ?? 0;
      }));
      if (maxDamage >= strongestDamage && strongestDamage > 0) score += 2;
    }
  } else {
    // The player's policy is deliberately different: reward actual damage,
    // good type matchups and KOs instead of copying the trainer's score ladder.
    const targetMaxHp = Math.max(1, Number(target?.maxhp ?? hp));
    const expectedDamage = ((damage.min + damage.max) / 2) * damage.accuracy / 100;
    score += Math.min(24, (expectedDamage / targetMaxHp) * 24);
    if (damage.effectiveness > 1) score += 5;
    else if (damage.effectiveness < 1) score -= 6;
    if (damage.accuracy < 100) score -= (100 - damage.accuracy) / 10;
    // A max roll alone is not a dependable KO plan. Only award the decisive
    // KO bonus when the minimum roll is lethal; otherwise retain expected damage.
    if (damage.min >= hp && hp > 0) {
      const movesFirst = actsBefore(attacker, move, target, battle);
      score += movesFirst === true ? 12 : movesFirst === null ? 8 : 4;
    }
    if (metadata.priority > 0) score += 1;
  }

  if (isTrainer) {
    if (usePredictedAction) {
      score += getRadicalRedDamagingStatBoostMoveBonus(
        move, attacker, target, battle, predictedDefenderMove,
      );
    }
    score += getRadicalRedAbilityTriggerPenalty(attacker, target, move, damage, battle);
    score += getRadicalRedStatDropPenalty(attacker, target, move, battle);
    // A frozen trainer gets the documented thaw bonus for a damaging Fire
    // move that thaws its user: +10 in singles, +20 in doubles.
    if (attacker?.status === 'frz' &&
        String(move.type).toLowerCase() === 'fire') {
      score += battle?.gameType === 'doubles' ? 20 : 10;
    }
  }
  if (isTrainer && allowRandomBonuses) {
    score += getRadicalRedSpeedDropMoveBonus(attacker, target, move, battle);
  }
  score += getRadicalRedFirstTurnMoveBonus(move, isFirstTurn, isTrainer);
  if (isTrainer && id(moveName) === 'knockoff') {
    score += getRadicalRedKnockOffBonus(attacker, target);
  }
  if (isTrainer && ['explosion', 'selfdestruct', 'mistyexplosion'].includes(id(moveName))) {
    score += getRadicalRedExplosionMoveBonus(move, attacker, target, battle, predictedDefenderMove);
  }
  if (isTrainer && id(moveName) === 'clearsmog') {
    score += getRadicalRedPhazingMoveBonus(move, attacker, target, battle);
  }
  if (move.selfSwitch) score += isTrainer ? 3 : 2;
  if (move.recoil && attacker?.hp / Math.max(1, attacker?.maxhp) < 0.35 && maxDamage < hp) score -= 6;
  if (battle?.teamCheckCaptureMoveScores === true) {
    (battle.teamCheckScoreMoveCalls ??= []).push({
      moveId: id(moveName), score, isTrainer, allowRandomBonuses, usePredictedAction,
    });
  }
  return { score, maxDamage };
}

export type RadicalRedDoublesRole =
  | 'all-out-attacker' | 'setup-attacker' | 'trick-room-attacker'
  | 'trick-room-setter' | 'utility' | 'phazer' | 'team-support';

export function shouldUseRadicalRedDoublesTrainerPolicy(
  isTrainerControlled: boolean,
  battle: any,
  allyCount: number,
  foeCount: number,
): boolean {
  return isTrainerControlled && battle?.gameType === 'doubles' &&
    (allyCount > 1 || foeCount > 1);
}

export function getRadicalRedDoublesAiRole(attacker: any, battle: any): RadicalRedDoublesRole {
  const moves = getUsableMoveSlots(attacker).map((slot: any) => rrDex.moves.get(slot.id))
    .filter((move: any) => move?.exists);
  const moveIds = new Set(moves.map((move: any) => move.id));
  const attacks = moves.filter((move: any) =>
    isRrCalcDamageMove(move) && !['fakeout', 'nuzzle'].includes(move.id),
  );
  const hasProtect = moveIds.has('protect');
  const offensiveBoosts = moves.filter((move: any) =>
    move.boosts && ['atk', 'spa', 'spe'].some((stat) => Number(move.boosts[stat] ?? 0) > 0),
  ).length;
  const hasTrickRoom = moveIds.has('trickroom');
  const hasRedirection = moveIds.has('followme') || moveIds.has('ragepowder');
  const hasPivot = moves.some((move: any) => Boolean(move.selfSwitch));
  const hasIntimidate = id(getEffectiveAbility(attacker, battle)) === 'intimidate';
  const hasPhaze = ['roar', 'whirlwind', 'haze', 'clearsmog'].some((move) => moveIds.has(move));
  const hasTeamSupport = moves.some((move: any) =>
    ['reflect', 'lightscreen', 'auroraveil', 'tailwind', 'safeguard', 'healbell'].includes(move.id),
  );

  if (hasTrickRoom && attacks.length <= 1) return 'trick-room-setter';
  if (hasTrickRoom && (attacks.length >= 2 || ['roomservice', 'ironball', 'machobrace'].includes(id(String(attacker?.item ?? ''))))) return 'trick-room-attacker';
  if (hasRedirection || (moveIds.has('fakeout') && (hasIntimidate || hasPivot))) return 'utility';
  if (hasPhaze) return attacks.length >= 3 || (attacks.length >= 2 && hasProtect)
    ? 'setup-attacker'
    : 'phazer';
  if (attacks.length >= 4 || (attacks.length >= 3 && hasProtect)) return 'all-out-attacker';
  if (offensiveBoosts > 0 && attacks.length + offensiveBoosts === 3 ||
      hasProtect && offensiveBoosts > 0 && attacks.length + offensiveBoosts === 2) return 'setup-attacker';
  if (hasTeamSupport) return 'team-support';
  return 'utility';
}

const DOUBLES_DAMAGE_LADDERS: Record<RadicalRedDoublesRole, number[]> = {
  'all-out-attacker': [0, 1, 2, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19],
  'setup-attacker': [0, 1, 2, 3, 4, 9, 11, 11, 12, 13, 15, 16, 19],
  'trick-room-attacker': [0, 1, 2, 3, 3, 9, 10, 10, 11, 14, 15, 16, 18],
  'trick-room-setter': [0, 0, 0, 0, 0, 1, 2, 2, 3, 4, 5, 6, 18],
  utility: [0, 0, 0, 0, 0, 0, 1, 1, 2, 3, 8, 9, 18],
  phazer: [0, 0, 0, 0, 0, 0, 4, 4, 5, 6, 7, 8, 18],
  'team-support': [0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 7, 9, 16],
};

export function getDoublesDamagePoints(
  attacker: any,
  target: any,
  moveName: string,
  battle: any,
  strongestDamage: number,
  livingFoeCount: number,
): number {
  const move = rrDex.moves.get(moveName);
  const damage = getDamage(attacker, target, moveName, battle);
  if (!damage || damage.effectiveness === 0 || damage.max <= 0) {
    // Radical Red's doubles no-effect penalty is -30 for type immunity and
    // -40 when an ability absorbs or blocks the move.
    return isMoveAbsorbedByAbility(target, move, battle, attacker, damage?.type)
      ? -40
      : -30;
  }
  const aiDamage = estimateRadicalRedTrainerAiDamage(damage.max);
  let points = 4;
  const targetHp = Number(target?.hp ?? 0);
  const targetHasDestinyBond = Boolean(target?.volatiles?.destinybond);
  if (aiDamage >= targetHp && targetHp > 0 && !targetHasDestinyBond) points += 2;
  else if (damage.max >= strongestDamage && strongestDamage > 0) points += 1;
  const targetMaxHp = Math.max(1, Number(target?.maxhp ?? targetHp ?? 1));
  if (livingFoeCount > 1 && damage.max < targetMaxHp * 0.25) points = 1;
  else if (livingFoeCount > 1 && damage.max < targetMaxHp / 3) points = 2;
  const targetAbility = id(getEffectiveAbility(target, battle, [target]));
  const attackerAbility = id(getEffectiveAbility(attacker, battle));
  const abilityIgnoresTarget = ['moldbreaker', 'teravolt', 'turboblaze'].includes(attackerAbility);
  const targetBlocksAddedEffects = ['shielddust', 'frozenmist'].includes(targetAbility) && !abilityIgnoresTarget;
  const secondaryEffects = Array.isArray(move?.secondaries)
    ? move.secondaries
    : move?.secondary ? [move.secondary] : [];
  const hasUsefulSecondary = secondaryEffects.some((effect: any) => {
    let chance = Number(effect?.chance ?? 100);
    if (attackerAbility === 'serenegrace') chance = Math.min(100, chance * 2);
    const flinchCanLand = effect?.volatileStatus === 'flinch' &&
      id(getEffectiveAbility(target, battle)) !== 'innerfocus' &&
      !target?.volatiles?.substitute &&
      actsBefore(attacker, move, target, battle, predictPlayerMove(target, attacker, battle)) === true;
    return chance >= 50 && (effect?.status || effect?.boosts || flinchCanLand);
  });
  if (!targetBlocksAddedEffects && hasUsefulSecondary) points = Math.max(points, 4);
  return points;
}

/**
 * Radical Red awards doubles damage points to only one best damaging move
 * per target. Equal-scoring moves are resolved randomly; all other damaging
 * moves against that target stay at the base score (unless they have no effect).
 */
/**
 * Radical Red's doubles damage scorer subtracts 3 points when a spread
 * attack also hits the trainer's partner. This is separate from foe damage
 * points: the ally is never treated as an opposing target.
 */
export function getDoublesAllyHitPenalty(
  attacker: any,
  allies: any[],
  moveName: string,
  battle: any,
): number {
  const move = rrDex.moves.get(moveName);
  if (!['allAdjacent', 'all'].includes(String(move?.target ?? ''))) return 0;
  if (!move || move.category === 'Status' || Number(move.basePower ?? 0) <= 0) return 0;
  const partner = allies.find((pokemon) => pokemon && pokemon !== attacker && !pokemon.fainted);
  if (!partner) return 0;
  // The ROM does not penalize the move when the partner is protected or
  // currently in Fly/Dig's semi-invulnerable turn.
  if (partner.volatiles?.protect || partner.volatiles?.fly || partner.volatiles?.dig) return 0;
  if (isMoveAbsorbedByAbility(partner, move, battle, attacker)) return 0;
  const damage = getDamage(attacker, partner, moveName, battle);
  if (damage) return damage.max > 0 ? -3 : 0;
  // Some legal RR moves lack complete damage metadata; retain the documented
  // ally-hit penalty when type effectiveness proves the partner is hittable.
  const effectiveness = getTeamCheckTypeEffectiveness(move.type, getSafePokemonTypes(partner));
  if (effectiveness === null || effectiveness === 0) return 0;
  if (id(getEffectiveAbility(partner, battle)) === 'wonderguard' && effectiveness <= 1) return 0;
  return -3;
}

/**
 * Radical Red's doubles AI ignores spread attacks 75% of the time when the
 * opposing side has Wide Guard active. This is a source-derived RNG check.
 */
export function shouldIgnoreDoublesSpreadMoves(battle: any, opposingSide: any): boolean {
  if (!opposingSide?.sideConditions?.wideguard) return false;
  return typeof battle?.randomChance === 'function' && battle.randomChance(3, 4);
}

export function getBestDoublesDamageMoveForTarget(
  attacker: any,
  target: any,
  battle: any,
  livingFoeCount: number,
  ignoreSpreadMoves = false,
): { moveId: string; points: number } | undefined {
  const moves = getUsableMoveSlots(attacker)
    .map((slot: any) => rrDex.moves.get(slot.id))
    .filter((move: any) => isRrCalcDamageMove(move) &&
      !(ignoreSpreadMoves && ['allAdjacent', 'allAdjacentFoes', 'all'].includes(String(move.target))));
  if (!moves.length) return undefined;
  const strongestDamage = Math.max(0, ...moves.map((move: any) =>
    getDamage(attacker, target, move.name, battle)?.max ?? 0,
  ));
  const scored = moves.map((move: any) => ({
    moveId: String(move.id),
    score: getDoublesDamagePoints(
      attacker, target, move.name, battle, strongestDamage, livingFoeCount,
    ),
  }));
  const best = chooseHighestScoringCandidate(scored, battle, true);
  return best && best.score > 0 ? { moveId: best.moveId, points: best.score } : undefined;
}

export function getBestDoublesDamagePoints(
  attacker: any,
  foes: any[],
  battle: any,
): number {
  const targets = foes.filter(Boolean);
  if (!targets.length) return 0;
  const moves = getUsableMoveSlots(attacker)
    .map((slot: any) => rrDex.moves.get(slot.id))
    .filter((move: any) => isRrCalcDamageMove(move));
  let best = 0;
  for (const move of moves) {
    const targetPoints = targets.map((target) => {
      const strongestDamage = Math.max(0, ...moves.map((candidateMove: any) =>
        getDamage(attacker, target, candidateMove.name, battle)?.max ?? 0,
      ));
      return getDoublesDamagePoints(
        attacker, target, move.name, battle, strongestDamage, targets.length,
      );
    });
    const isSpreadMove = ['allAdjacent', 'allAdjacentFoes', 'all'].includes(String(move.target));
    const movePoints = isSpreadMove
      ? targetPoints.reduce((sum, points) => sum + points, 0)
      : Math.max(0, ...targetPoints);
    best = Math.max(best, movePoints);
  }
  return best;
}

function doublesRoleBonus(role: RadicalRedDoublesRole, points: number): number {
  const bounded = Math.max(0, Math.min(12, Math.floor(points)));
  return DOUBLES_DAMAGE_LADDERS[role][bounded] ?? 0;
}

/** Radical Red rewards Protect when the faster ally has selected a move that also hits this Pokemon. */
export function getDoublesProtectFromPartnerBonus(
  move: any,
  partnerMove: any,
  role: RadicalRedDoublesRole,
  partnerAttacker?: any,
  protectedPokemon?: any,
  battle?: any,
): number {
  if (id(String(move?.id ?? move?.name ?? '')) !== 'protect') return 0;
  if (!['allAdjacent', 'all'].includes(String(partnerMove?.target ?? ''))) return 0;
  if (partnerAttacker && protectedPokemon) {
    if (protectedPokemon?.volatiles?.protect ||
        protectedPokemon?.volatiles?.fly || protectedPokemon?.volatiles?.dig) return 0;
    if (isMoveAbsorbedByAbility(protectedPokemon, partnerMove, battle, partnerAttacker)) return 0;
    if (partnerMove.category === 'Status' || Number(partnerMove.basePower ?? 0) <= 0) return 0;
    const damage = getDamage(partnerAttacker, protectedPokemon, partnerMove.name, battle);
    // The move-data table is incomplete for some legal attacks; type-only
    // effectiveness is still enough to detect ordinary immunities.
    const effectiveness = damage?.effectiveness ?? getTeamCheckTypeEffectiveness(
      partnerMove.type, getSafePokemonTypes(protectedPokemon),
    );
    if (effectiveness === null || effectiveness === 0 || (damage && damage.max <= 0)) return 0;
    if (id(getEffectiveAbility(protectedPokemon, battle)) === 'wonderguard' && effectiveness <= 1) return 0;
  }
  return role === 'all-out-attacker' ? 15 : role === 'trick-room-attacker' ? 12 : 14;
}

function bestMoveCandidates(
  request: any,
  side: RadicalRedBattleSide,
  battle: any,
  activeIndex: number,
  isTrainer: boolean,
  partnerDecision?: { attacker: any; candidate: CandidateMove },
): CandidateMove[] {
  const sideObject = battle?.sides?.[sideIndex(side)];
  const foeSide = battle?.sides?.[1 - sideIndex(side)];
  const attacker = sideObject?.active?.[activeIndex];
  if (!attacker) return [];
  const foeActiveSlots = (foeSide?.active ?? []).map((pokemon: any, slotIndex: number) => ({ pokemon, slotIndex }))
    .filter((entry: any) => entry.pokemon && !entry.pokemon.fainted);
  const foeActives = foeActiveSlots.map((entry: any) => entry.pokemon);
  const allyActives = (sideObject?.active ?? []).filter((pokemon: any) => pokemon && !pokemon.fainted);
  const allyActiveSlots = (sideObject?.active ?? []).map((pokemon: any, slotIndex: number) => ({
    pokemon, slotIndex,
  })).filter((entry: any) => entry.pokemon && entry.pokemon !== attacker && !entry.pokemon.fainted);
  // Tag-battle partners are placed on p1 beside the player's Pokémon, but
  // their active set name routes them through trainer policy. They must receive
  // the same doubles role/damage scoring as ordinary p2 trainer Pokémon.
  const isDoublesTrainer = shouldUseRadicalRedDoublesTrainerPolicy(
    isTrainer, battle, allyActives.length, foeActives.length,
  );
  const doublesRole = isDoublesTrainer ? getRadicalRedDoublesAiRole(attacker, battle) : null;
  const ignoreSpreadMoves = isDoublesTrainer && shouldIgnoreDoublesSpreadMoves(battle, foeSide);
  const activeRequest = request.active?.[activeIndex];
  const legalMoves = (activeRequest?.moves ?? []).map((move: any, index: number) => ({ move, index }))
    .filter((entry: any) => !entry.move.disabled);
  const candidates: CandidateMove[] = [];
  const bestDamageMoveByTarget = new Map<number, string>();
  if (isDoublesTrainer) {
    foeActives.forEach((target: any, targetIndex: number) => {
      const bestDamageMove = getBestDoublesDamageMoveForTarget(
        attacker, target, battle, foeActives.length, ignoreSpreadMoves,
      );
      if (bestDamageMove) bestDamageMoveByTarget.set(targetIndex, bestDamageMove.moveId);
    });
  }

  for (let moveIndex = 0; moveIndex < legalMoves.length; moveIndex += 1) {
    const { move: requestMove, index: slotIndex } = legalMoves[moveIndex];
    const moveData = rrDex.moves.get(requestMove.id);
    if (!moveData?.exists) continue;
    const spreadTarget = ['allAdjacentFoes', 'allAdjacent', 'all'].includes(requestMove.target);
    const needsTarget = [
      'normal', 'adjacentFoe', 'any', 'randomNormal', 'adjacentAlly', 'adjacentAllyOrSelf',
    ].includes(requestMove.target);
    const foeTargetEntries = foeActiveSlots.map((entry: any, index: number) => ({
      target: entry.pokemon, targetIndex: index, targetPosition: entry.slotIndex + 1, partnerTarget: false,
    }));
    const partnerTargetEntries = isDoublesTrainer &&
        ['normal', 'any', 'adjacentAlly', 'adjacentAllyOrSelf'].includes(requestMove.target)
      ? allyActiveSlots.map((entry: any, index: number) => ({
          target: entry.pokemon, targetIndex: -1 - index, targetPosition: -(entry.slotIndex + 1), partnerTarget: true,
        }))
      : [];
    const selfActiveSlotIndex = (sideObject?.active ?? []).findIndex((pokemon: any) => pokemon === attacker);
    const selfTargetEntry = {
      target: attacker,
      targetIndex: -100,
      targetPosition: -(Math.max(0, selfActiveSlotIndex) + 1),
      partnerTarget: false,
    };
    const targets = spreadTarget ? [null]
      : requestMove.target === 'adjacentAlly' ? partnerTargetEntries
        : requestMove.target === 'adjacentAllyOrSelf'
          ? [selfTargetEntry, ...partnerTargetEntries]
          : needsTarget
            ? [...foeTargetEntries, ...(
                ['normal', 'any'].includes(requestMove.target) ? partnerTargetEntries : []
              )]
            : [null];
    if (needsTarget && !targets.length) continue;

    for (const targetEntry of targets) {
      const targetIndex = targetEntry?.targetIndex ?? null;
      const targetsToScore = spreadTarget ? foeActives : targetEntry ? [targetEntry.target] : [null];
      const targetScores = targetsToScore.map((target: any) =>
        target ? scoreMove(
          attacker, target, moveData.name, battle, isTrainer, battle?.turn <= 1,
          false, true, Boolean(targetEntry?.partnerTarget),
        ) : { score: 100, maxDamage: 0 },
      );
      let score = spreadTarget
        ? targetScores.reduce((sum: number, item: any) => sum + item.score, 0) / Math.max(1, targetScores.length) + 3
        : targetIndex === null && moveData.category === 'Status'
          ? moveStatusScore(moveData, attacker, targetEntry?.target ?? attacker, battle)
          : targetScores[0]?.score ?? 100;

      if (isDoublesTrainer && doublesRole && !targetEntry?.partnerTarget) {
        if (moveData.category === 'Status') {
          score = moveStatusScore(moveData, attacker, targetsToScore[0] ?? attacker, battle);
          if (moveData.id === 'trickroom' && doublesRole.startsWith('trick-room')) score += 19;
          if (moveData.id === 'fakeout') score += battle?.turn <= 1
            ? (doublesRole === 'utility' || doublesRole === 'phazer' ? 19 : doublesRole === 'team-support' ? 17 : 15)
            : -20;
        } else if (spreadTarget && ignoreSpreadMoves) {
          // Wide Guard does not hard-disable the move: it removes its damage
          // bonus on the 75% avoidance roll, leaving its base score intact.
          score = 100;
        } else {
          let damagePoints = 0;
          for (const target of targetsToScore) {
            if (!target) continue;
            const targetIndexForScore = spreadTarget
              ? foeActives.indexOf(target)
              : targetIndex;
            const strongestDamage = Math.max(0, ...getUsableMoveSlots(attacker).map((slot: any) => {
              const candidateMove = rrDex.moves.get(slot.id);
              if (!isRrCalcDamageMove(candidateMove)) return 0;
              if (ignoreSpreadMoves &&
                  ['allAdjacent', 'allAdjacentFoes', 'all'].includes(String(candidateMove.target))) return 0;
              return getDamage(attacker, target, candidateMove.name, battle)?.max ?? 0;
            }));
            const points = getDoublesDamagePoints(
              attacker, target, moveData.name, battle, strongestDamage, foeActives.length,
            );
            if (points < 0) damagePoints += points;
            else if (targetIndexForScore !== null &&
                bestDamageMoveByTarget.get(targetIndexForScore) === moveData.id) {
              damagePoints += points;
            }
          }
          if (damagePoints >= 0 && moveData.target === 'allAdjacent') {
            damagePoints += getDoublesAllyHitPenalty(attacker, allyActives, moveData.name, battle);
          }
          score = damagePoints < 0
            ? 70
            : 100 + doublesRoleBonus(doublesRole, damagePoints);
          if (moveData.id === 'fakeout') score = 100 + (battle?.turn <= 1
            ? (doublesRole === 'utility' || doublesRole === 'phazer' ? 19 : doublesRole === 'team-support' ? 17 : 15)
            : -20);
        }
      }
      const maxDamage = targetScores.reduce((best: number, item: any) => Math.max(best, item.maxDamage), 0);
      let choice = 'move ' + (slotIndex + 1);
      // randomNormal moves (for example Thrash) select their target inside
      // Showdown. They must never include an explicit target position, even
      // though we score each possible foe to estimate their expected value.
      if (needsTarget && requestMove.target !== 'randomNormal' &&
          targetEntry && targetIndex !== null && battle?.gameType === 'doubles') {
        choice += ' ' + targetEntry.targetPosition;
      }
      if (activeRequest?.canMegaEvo) choice += ' mega';
      else if (activeRequest?.canUltraBurst) choice += ' ultra';
      const targetedDamage = spreadTarget
        ? targetScores.map((item: any, index: number) => ({ targetIndex: index, damage: item.maxDamage }))
        : targetIndex === null || targetIndex < 0
          ? []
          : [{ targetIndex, damage: targetScores[0]?.maxDamage ?? 0 }];
      candidates.push({
        choice, score, maxDamage, targetIndex, targetedDamage,
        moveId: moveData.id,
        randomTarget: requestMove.target === 'randomNormal',
        partnerTarget: Boolean(targetEntry?.partnerTarget),
      });
    }
  }

  if (isTrainer) {
    const eligibleCandidates = candidates.filter((candidate) =>
      !candidate.partnerTarget || candidate.score >= 101,
    );
    if (!isDoublesTrainer || !partnerDecision) return eligibleCandidates;
    const partnerHandledTargets = new Set<number>();
    const partnerMove = rrDex.moves.get(partnerDecision.candidate.moveId);
    for (const hit of partnerDecision.candidate.targetedDamage) {
      if (partnerDecision.candidate.randomTarget || !partnerMove) continue;
      const target = foeActives[hit.targetIndex];
      if (!target) continue;
      const predictedTargetMove = predictPlayerMove(target, partnerDecision.attacker, battle);
      const partnerMovesFirst = actsBefore(
        partnerDecision.attacker, partnerMove, target, battle, predictedTargetMove,
      ) === true;
      if (partnerMovesFirst && estimateRadicalRedTrainerAiDamage(hit.damage) >= Number(target.hp ?? 0)) {
        partnerHandledTargets.add(hit.targetIndex);
      }
    }
    return eligibleCandidates.map((candidate) => {
      if (candidate.moveId === 'fakeout' && partnerDecision.candidate.moveId === 'fakeout' &&
          candidate.targetIndex !== null && candidate.targetIndex === partnerDecision.candidate.targetIndex) {
        return { ...candidate, score: 80 };
      }
      const candidateMove = rrDex.moves.get(candidate.moveId);
      const protectFromPartnerBonus = getDoublesProtectFromPartnerBonus(
        candidateMove, partnerMove, doublesRole!, partnerDecision.attacker, attacker, battle,
      );
      if (protectFromPartnerBonus > 0) {
        return { ...candidate, score: candidate.score + protectFromPartnerBonus };
      }
      if (candidateMove?.category === 'Status' &&
          candidate.targetIndex !== null && partnerHandledTargets.has(candidate.targetIndex)) {
        return { ...candidate, score: 100 };
      }
      if (candidate.targetedDamage.length && candidateMove && candidateMove.category !== 'Status') {
        let remainingDamagePoints = 0;
        for (const hit of candidate.targetedDamage) {
          if (partnerHandledTargets.has(hit.targetIndex)) continue;
          const target = foeActives[hit.targetIndex];
          if (!target) continue;
          const strongestDamage = Math.max(0, ...getUsableMoveSlots(attacker).map((slot: any) => {
            const move = rrDex.moves.get(slot.id);
            if (!isRrCalcDamageMove(move)) return 0;
            return getDamage(attacker, target, move.name, battle)?.max ?? 0;
          }));
          const points = getDoublesDamagePoints(
            attacker, target, candidateMove.name, battle, strongestDamage, foeActives.length,
          );
          if (points < 0) remainingDamagePoints += points;
          else if (bestDamageMoveByTarget.get(hit.targetIndex) === candidateMove.id) {
            remainingDamagePoints += points;
          }
        }
        return {
          ...candidate,
          score: remainingDamagePoints < 0
            ? 70
            : 100 + doublesRoleBonus(doublesRole!, remainingDamagePoints),
        };
      }
      return candidate;
    });
  }

  // Evaluate the likely opposing response for each candidate. A faster KO
  // removes that foe's attack; otherwise its best damaging response remains
  // part of the risk calculation, including the second foe in doubles.
  return candidates.map((candidate) => {
    let incomingRisk = 0;
    for (const foeIndex of foeActives.keys()) {
      const foe = foeActives[foeIndex];
      const plannedHit = candidate.targetedDamage.find((entry) => entry.targetIndex === foeIndex);
      const playerMovesFirst = pokemonStat(attacker, 'spe') >= pokemonStat(foe, 'spe');
      const removesFoeBeforeAction = Boolean(plannedHit && plannedHit.damage >= Number(foe.hp ?? 0) && playerMovesFirst);
      if (removesFoeBeforeAction) continue;
      const bestIncoming = Math.max(0, ...getUsableMoveSlots(foe).map((slot: any) => {
        const foeMove = rrDex.moves.get(slot.id);
        if (!isRrCalcDamageMove(foeMove)) return 0;
        return getDamage(foe, attacker, foeMove.name, battle)?.max ?? 0;
      }));
      incomingRisk += bestIncoming / Math.max(1, Number(attacker?.hp ?? 1)) * 16;
    }
    return { ...candidate, score: candidate.score - Math.min(32, incomingRisk) };
  });
}

function getSafePokemonTypes(pokemon: any): string[] {
  // Detached fixtures may safely expose getTypes(); live Showdown Pokemon
  // must use static species/volatile data to avoid recursive Type events.
  if (!pokemon?.battle && !pokemon?.side?.battle && typeof pokemon?.getTypes === 'function') {
    try {
      const resolved = pokemon.getTypes();
      if (Array.isArray(resolved)) return resolved.filter((type: any) => typeof type === 'string');
    } catch {
      // Fall through to canonical static types.
    }
  }
  const baseTypes = pokemon?.species?.types ?? pokemon?.species?.baseSpecies?.types ?? [];
  const types = Array.isArray(baseTypes) ? [...baseTypes] : [];
  // Avoid Pokemon.getTypes() here: it dispatches Battle.runEvent('Type'),
  // which can recursively re-enter the trainer policy during switch scoring.
  if (pokemon?.terastallized && typeof pokemon?.teraType === 'string' && pokemon.teraType) {
    return [pokemon.teraType];
  }
  const typeChange = pokemon?.volatiles?.typechange;
  const changedTypes = Array.isArray(typeChange)
    ? typeChange
    : typeof typeChange?.type === 'string'
      ? [typeChange.type]
      : typeof typeChange === 'string' ? [typeChange] : null;
  if (changedTypes?.length) return changedTypes.filter((type: any) => typeof type === 'string');
  if (pokemon?.volatiles?.roost && types.includes('Flying')) {
    const withoutFlying = types.filter((type) => type !== 'Flying');
    return withoutFlying.length ? withoutFlying : ['Normal'];
  }
  return types;
}

function isStaticGroundedForSwitch(pokemon: any, battle: any): boolean {
  const types = getSafePokemonTypes(pokemon);
  const ability = id(getEffectiveAbility(pokemon, battle, [pokemon]));
  const item = id(String(pokemon?.item ?? ''));
  const volatiles = pokemon?.volatiles ?? {};
  const pseudoWeather = battle?.field?.pseudoWeather ?? {};
  if (pseudoWeather.gravity || volatiles.gravity || volatiles.ingrain ||
      volatiles.smackdown || volatiles.roost || item === 'ironball') return true;
  if (volatiles.magnetrise || volatiles.telekinesis) return false;
  return !types.includes('Flying') && ability !== 'levitate' && item !== 'airballoon';
}

function isPokemonGroundedForSwitch(pokemon: any, battle: any): boolean {
  return isStaticGroundedForSwitch(pokemon, battle);
}

export function getSwitchInHpAfterEntry(candidate: any, battle: any): number {
  const maxHp = Math.max(1, Number(candidate?.maxhp ?? candidate?.hp ?? 1));
  let hp = Math.max(0, Number(candidate?.hp ?? 0));
  const conditions = candidate?.side?.sideConditions ?? {};
  const types = getSafePokemonTypes(candidate);
  const item = id(String(candidate?.item ?? ''));
  const ability = id(getEffectiveAbility(candidate, battle, [candidate]));
  const magicRoom = Boolean(battle?.field?.pseudoWeather?.magicroom);
  const bootsActive = item === 'heavydutyboots' && !magicRoom;
  const hazardDamageBlocked = bootsActive ||
    ['magicguard', 'shielddust', 'frozenmist'].includes(ability);
  const rockEffectiveness = getTeamCheckTypeEffectiveness('Rock', types);
  if (!hazardDamageBlocked && conditions.stealthrock && rockEffectiveness !== null && rockEffectiveness > 0) {
    hp -= Math.max(1, Math.floor(maxHp * rockEffectiveness / 8));
  }
  if (!bootsActive && !hazardDamageBlocked && isPokemonGroundedForSwitch(candidate, battle)) {
    const layers = Math.max(0, Math.min(3, Number(conditions.spikes?.layers ?? conditions.spikes ?? 0)));
    const fraction = layers === 1 ? 1 / 8 : layers === 2 ? 1 / 6 : layers === 3 ? 1 / 4 : 0;
    if (fraction > 0) hp -= Math.max(1, Math.floor(maxHp * fraction));
  }
  return Math.max(0, hp);
}

/** Recovery happens at the end of the turn, after the switch-in can be hit. */
export function getSwitchInEndOfTurnRecovery(
  candidate: any,
  battle: any,
  hpAfterEntry = Number(candidate?.hp ?? 0),
): number {
  if (hpAfterEntry <= 0) return 0;
  const maxHp = Math.max(1, Number(candidate?.maxhp ?? candidate?.hp ?? 1));
  const conditions = candidate?.side?.sideConditions ?? {};
  const types = getSafePokemonTypes(candidate);
  const item = id(String(candidate?.item ?? ''));
  const ability = id(getEffectiveAbility(candidate, battle, [candidate]));
  const magicRoom = Boolean(battle?.field?.pseudoWeather?.magicroom);
  const healBlocked = Boolean(candidate?.volatiles?.healblock);
  let recovery = 0;
  if (!magicRoom && !healBlocked && (item === 'leftovers' ||
      (item === 'blacksludge' && types.includes('Poison')))) {
    recovery += Math.max(1, Math.floor(maxHp / 16));
  } else if (!magicRoom && item === 'blacksludge' && !types.includes('Poison') &&
      ability !== 'magicguard') {
    recovery -= Math.max(1, Math.floor(maxHp / 8));
  }
  if (!healBlocked && ability === 'selfsufficient') {
    recovery += Math.max(1, Math.floor(maxHp / 16));
  }
  if (!healBlocked && id(String(battle?.field?.terrain ?? '')) === 'grassyterrain' &&
      isPokemonGroundedForSwitch(candidate, battle)) {
    recovery += Math.max(1, Math.floor(maxHp / 16));
  }
  const wish = conditions.wish;
  if (!healBlocked && wish) recovery += Math.max(0, Number(wish.hp ?? Math.floor(maxHp / 2)));
  return recovery;
}

export function getSwitchInEffectiveSpeed(candidate: any, battle: any): number {
  // getStat already applies stat stages, paralysis and ModifySpe abilities.
  // Sticky Web is different: its drop only happens after the bench Pokemon enters.
  let speed = getRadicalRedEffectiveSpeed(candidate, battle);
  const conditions = candidate?.side?.sideConditions ?? {};
  const item = id(String(candidate?.item ?? ''));
  const ability = id(getEffectiveAbility(candidate, battle, [candidate]));
  const magicRoom = Boolean(battle?.field?.pseudoWeather?.magicroom);
  const bootsActive = item === 'heavydutyboots' && !magicRoom;
  const clearAmuletActive = item === 'clearamulet' && !magicRoom;
  const types = getSafePokemonTypes(candidate);
  const flowerVeilProtects = types.includes('Grass') &&
    (candidate?.side?.active ?? []).some((ally: any) => id(getEffectiveAbility(ally, battle, [candidate])) === 'flowerveil');
  const dropBlocked = Boolean(conditions.mist) || clearAmuletActive || flowerVeilProtects ||
    ['clearbody', 'whitesmoke', 'fullmetalbody', 'mirrorarmor'].includes(ability);
  if (!bootsActive && !dropBlocked &&
      isPokemonGroundedForSwitch(candidate, battle) && conditions.stickyweb) {
    if (ability === 'contrary') speed = Math.floor(speed * 1.5);
    else if (ability === 'simple') speed = Math.floor(speed / 2);
    else speed = Math.floor(speed * 2 / 3);
  }
  return Math.floor(speed);
}

export function switchInScore(candidate: any, foes: any[], battle: any): number {
  // RR's observed bench-damage cache bug means a replacement's own damage
  // and KO potential do not contribute to its switch-in score.
  const ownDamagingMoves = getUsableMoveSlots(candidate)
    .filter((slot: any) => isRrCalcDamageMove(rrDex.moves.get(slot.id)));
  if (!ownDamagingMoves.length) return -1;

  const opponents = foes.filter(Boolean);
  if (!opponents.length) return 0;
  if (candidate?.status === 'slp' && Number(candidate?.statusState?.time ?? 99) > 1) return -1;
  const candidateHp = getSwitchInHpAfterEntry(candidate, battle);
  if (candidateHp <= 0) return -1;

  const playerParty = opponents[0]?.side?.pokemon;
  const usablePlayerPartyCount = Array.isArray(playerParty)
    ? playerParty.filter((pokemon: any) => pokemon && !pokemon.fainted && Number(pokemon.hp ?? 0) > 0).length
    : opponents.length;
  const useDoublesTypeOnlyScoring =
    battle?.gameType === 'doubles' && usablePlayerPartyCount > 1;
  const isDoublesLastPokemon =
    battle?.gameType === 'doubles' && usablePlayerPartyCount === 1;

  let total = 0;
  for (const foe of opponents) {
    const foeMoves = getUsableMoveSlots(foe)
      .map((slot: any) => rrDex.moves.get(slot.id))
      .filter((move: any) => isRrCalcDamageMove(move));
    const candidateTypes = getSafePokemonTypes(candidate);
    const damageResults = foeMoves.map((move: any) => ({
      move,
      damage: getDamage(foe, candidate, move.name, battle, { defenderSwitching: 'in' }),
    }));
    let score = 0;
    // Doubles uses the documented type-only defense check. Singles uses the
    // resolved RRCalc move type/effectiveness, so weather/form/ability-driven
    // move types such as rain Weather Ball are not scored as their base type.
    const effectiveness = useDoublesTypeOnlyScoring
      ? foeMoves.map((move: any) => getTeamCheckTypeEffectiveness(move.type, candidateTypes))
      : damageResults.map((entry: any) => entry.damage
          ? (entry.damage.max <= 0 ? 0 : entry.damage.effectiveness)
          : null);
    // "Resists all" requires a known matchup for every usable damaging move.
    // An unknown type interaction must not earn the full resistance bonus.
    const resistsAll = effectiveness.length > 0 &&
      effectiveness.every((value: number | null) => value !== null && value < 1);
    const candidateSpeed = getSwitchInEffectiveSpeed(candidate, battle);
    const foeSpeed = getRadicalRedEffectiveSpeed(foe, battle);
    if (candidateSpeed >= foeSpeed) score += 14;
    if (resistsAll) score += 17;

    if (useDoublesTypeOnlyScoring) {
      // Radical Red's doubles replacement scorer uses the player's move types,
      // not damage calculations, while the player still has multiple usable
      // Pokemon. Its own bench damage cache also remains zero.
      const hasSuperEffectiveMove = effectiveness.some((value: number | null) =>
        value !== null && value > 1,
      );
      if (hasSuperEffectiveMove) score -= 1;
      const hasNeutralMove = effectiveness.some((value: number | null) => value === 1);
      const hasPhysical = foeMoves.some((move: any) => move.category === 'Physical');
      const hasSpecial = foeMoves.some((move: any) => move.category === 'Special');
      const wallsPhysical = !hasPhysical || pokemonStat(candidate, 'def') > pokemonStat(foe, 'atk');
      const wallsSpecial = !hasSpecial || pokemonStat(candidate, 'spd') > pokemonStat(foe, 'spa');
      if (!hasSuperEffectiveMove && hasNeutralMove && wallsPhysical && wallsSpecial) score += 2;
      total += Math.max(0, score);
      continue;
    }

    // In singles (and the documented last-usable-Pokemon exception), the
    // player's active moves are checked against the incoming bench Pokemon.
    // The 96% bench estimate remains isolated because its exact rounding is
    // not yet independently verified.
    const knownDamageResults = damageResults.filter((entry: any) => entry.damage);
    const bestPlayerDamage = Math.max(0, ...knownDamageResults.map((entry: any) =>
      Math.floor(entry.damage.max * 0.96),
    ));
    const endTurnRecovery = getSwitchInEndOfTurnRecovery(candidate, battle, candidateHp);
    const canKo = bestPlayerDamage >= candidateHp;
    const hpAfterFirstHitAndRecovery = Math.min(
      Math.max(1, Number(candidate?.maxhp ?? candidateHp)),
      Math.max(0, candidateHp - bestPlayerDamage + endTurnRecovery),
    );
    const canTwoHko = !canKo && bestPlayerDamage >= hpAfterFirstHitAndRecovery;
    const priorityKo = knownDamageResults.some((entry: any) =>
      getEffectiveMovePriority(foe, entry.move, battle) > 0 &&
      !isMovePriorityBlocked(foe, entry.move, candidate, battle) &&
      Math.floor(entry.damage.max * 0.96) >= candidateHp,
    );

    if (candidateSpeed >= foeSpeed && priorityKo) score -= 14;
    if (isDoublesLastPokemon) {
      // The last-usable-Pokemon doubles branch uses singles damage checks,
      // but reduces the KO penalty to one point.
      if (canKo || canTwoHko) score -= 1;
    } else {
      if (canKo) score -= candidateSpeed >= foeSpeed ? 15 : 39;
      else if (canTwoHko) score -= 1;
    }

    const hasPhysical = foeMoves.some((move: any) => move.category === 'Physical');
    const hasSpecial = foeMoves.some((move: any) => move.category === 'Special');
    const wallsPhysical = !hasPhysical || pokemonStat(candidate, 'def') > pokemonStat(foe, 'atk');
    const wallsSpecial = !hasSpecial || pokemonStat(candidate, 'spd') > pokemonStat(foe, 'spa');
    if (!canKo && !canTwoHko && foeMoves.length > 0 && !resistsAll &&
        wallsPhysical && wallsSpecial) score += 2;
    total += Math.max(0, score);
  }
  return total;
}
/**
 * Check whether a switch-in survives the opponent's next two decisions:
 * the move already selected against the outgoing active, then the move
 * selected against the incoming Pokemon on the following turn.
 *
 * This is a player-side no-death safeguard, not a change to trainer AI.
 */
export function hasLethalSwitchInFollowUp(
  candidate: any,
  foe: any,
  outgoingActive: any,
  battle: any,
  knownOpeningMoves?: any,
): boolean {
  if (!candidate || !foe || !outgoingActive) return false;
  const entryHp = getSwitchInHpAfterEntry(candidate, battle);
  if (entryHp <= 0) return true;

  const openingMoves = knownOpeningMoves === undefined
    ? predictTrainerMoves(foe, outgoingActive, battle)
    : Array.isArray(knownOpeningMoves) ? knownOpeningMoves : [knownOpeningMoves];
  if (!openingMoves.length) return false;
  const followUpMoves = predictTrainerMoves(foe, candidate, battle);
  if (!followUpMoves.length) return false;

  for (const openingMove of openingMoves) {
    if (!isRrCalcDamageMove(openingMove)) continue;
    const openingDamage = getDamage(foe, candidate, openingMove.name, battle, {
      defenderSwitching: 'in',
    });
    if (!openingDamage) continue;
    const hpAfterOpening = entryHp - openingDamage.max;
    if (hpAfterOpening <= 0) return true;

    const hpAfterRecovery = Math.min(
      Number(candidate.maxhp ?? hpAfterOpening),
      hpAfterOpening + getSwitchInEndOfTurnRecovery(candidate, battle, hpAfterOpening),
    );
    for (const followUpMove of followUpMoves) {
      if (!isRrCalcDamageMove(followUpMove)) continue;
      const followUpDamage = getDamage(foe, candidate, followUpMove.name, battle);
      if (!followUpDamage || followUpDamage.max < hpAfterRecovery) continue;
      if (!trainerCanKoBefore(candidate, foe, battle)) return true;
    }
  }
  return false;
}

function playerSwitchInScore(
  candidate: any,
  foes: any[],
  battle: any,
  outgoingActive?: any,
): number {
  let score = 100;
  const opponents = foes.filter(Boolean);
  const candidateHp = getSwitchInHpAfterEntry(candidate, battle);
  if (candidateHp <= 0) return -1000;
  const endTurnRecovery = getSwitchInEndOfTurnRecovery(candidate, battle, candidateHp);
  // The trainer's opening move is selected against the outgoing active. It is
  // identical for every candidate, so calculate it once per switch decision.
  const openingMoves = new Map<any, any[]>();
  if (outgoingActive && opponents.length === 1) {
    openingMoves.set(opponents[0], predictTrainerMoves(opponents[0], outgoingActive, battle));
  }
  const perFoeIncoming: number[] = [];
  for (const foe of opponents) {
    let bestOutgoing = 0;
    let bestEffectiveness = 1;
    for (const slot of getUsableMoveSlots(candidate)) {
      const move = rrDex.moves.get(slot.id);
      if (!isRrCalcDamageMove(move)) continue;
      const damage = getDamage(candidate, foe, move.name, battle);
      if (!damage || damage.max <= 0) continue;
      if (damage.max > bestOutgoing) {
        bestOutgoing = damage.max;
        bestEffectiveness = damage.effectiveness;
      }
    }
    const foeHp = Math.max(1, Number(foe?.hp ?? 1));
    score += Math.min(24, bestOutgoing / foeHp * 18);
    if (bestEffectiveness > 1) score += 7;
    else if (bestEffectiveness < 1) score -= 4;
    if (pokemonStat(candidate, 'spe') >= pokemonStat(foe, 'spe')) score += 4;

    const bestIncoming = Math.max(0, ...getUsableMoveSlots(foe).map((slot: any) => {
      const move = rrDex.moves.get(slot.id);
      if (!isRrCalcDamageMove(move)) return 0;
      return getDamage(foe, candidate, move.name, battle, { defenderSwitching: 'in' })?.max ?? 0;
    }));
    perFoeIncoming.push(bestIncoming);
    score -= Math.min(30, bestIncoming / candidateHp * 22);
    // If even two maximum hits cannot KO this candidate, a two-turn
    // follow-up calculation cannot change its no-death classification.
    if (outgoingActive && opponents.length === 1 &&
        bestIncoming * 2 >= candidateHp &&
        hasLethalSwitchInFollowUp(
          candidate, foe, outgoingActive, battle, openingMoves.get(foe),
        )) {
      // This is a guaranteed KO on the opponent's next predicted action,
      // after surviving the switch-in hit. Keep it stronger than ordinary
      // offensive matchup bonuses, while still ranking unsafe options.
      score -= 100;
    }
  }
  if (opponents.length > 1) {
    const combinedIncoming = perFoeIncoming.reduce((sum, damage) => sum + damage, 0);
    if (combinedIncoming >= candidateHp &&
        perFoeIncoming.every((damage) => damage < candidateHp)) score -= 30;
    else if (combinedIncoming >= candidateHp - endTurnRecovery) score -= 10;
  }
  return score;
}

const ABSORB_ABILITIES_BY_TYPE: Record<string, string[]> = {
  Fire: ['flashfire', 'wellbakedbody'],
  Electric: ['voltabsorb', 'lightningrod', 'motordrive'],
  Water: ['waterabsorb', 'dryskin', 'stormdrain'],
  Grass: ['sapsipper'],
  Ground: ['eartheater'],
};

const WONDER_GUARD_RESIDUAL_MOVES = new Set([
  'toxic', 'willowisp', 'leechseed', 'curse', 'nightmare', 'perishsong',
]);

export function hasWonderGuardCounter(pokemon: any, target: any, battle: any): boolean {
  const ability = id(getEffectiveAbility(pokemon, battle));
  if (['moldbreaker', 'teravolt', 'turboblaze'].includes(ability)) return true;
  const targetTypes = getSafePokemonTypes(target);
  for (const slot of getUsableMoveSlots(pokemon)) {
    const move = rrDex.moves.get(slot.id);
    if (!move?.exists) continue;
    if (isRrCalcDamageMove(move) &&
        getTeamCheckTypeEffectiveness(move.type, targetTypes) !== null &&
        Number(getTeamCheckTypeEffectiveness(move.type, targetTypes)) > 1) return true;
    if (WONDER_GUARD_RESIDUAL_MOVES.has(move.id) &&
        moveStatusScore(move, pokemon, target, battle) > -1000) return true;
  }
  return false;
}

export function getLockedMoveCounterCandidates<T extends { pokemon: any; score: number }>(
  scored: T[],
  foes: any[],
  battle: any,
): T[] {
  const lockedFoes = foes.filter((foe) => Boolean(getForcedMoveId(foe)));
  if (!lockedFoes.length) return [];
  const immune = scored.filter((entry: T) => lockedFoes.some((foe) =>
    getLockedMoveSwitchMatch(entry.pokemon, foe, battle) === 'immune',
  ));
  if (immune.length) return immune;
  return scored.filter((entry: T) => lockedFoes.some((foe) =>
    getLockedMoveSwitchMatch(entry.pokemon, foe, battle) === 'resist',
  ));
}

export function getLockedMoveSwitchMatch(
  candidate: any,
  opposingPokemon: any,
  battle: any,
): 'immune' | 'resist' | null {
  const forcedMoveId = getForcedMoveId(opposingPokemon);
  if (!forcedMoveId) return null;
  const move = rrDex.moves.get(forcedMoveId);
  if (!move?.exists || move.category === 'Status') return null;
  const damage = getDamage(opposingPokemon, candidate, move.name, battle);
  const effectiveMove = { ...move, type: damage?.type ?? move.type };
  if (isMoveAbsorbedByAbility(candidate, effectiveMove, battle, opposingPokemon, damage?.type)) return 'immune';
  const types = getSafePokemonTypes(candidate);
  const effectiveness = damage?.effectiveness ?? getTeamCheckTypeEffectiveness(effectiveMove.type, types);
  if (effectiveness === 0) return 'immune';
  return effectiveness !== null && effectiveness > 0 && effectiveness < 1 ? 'resist' : null;
}

export function isMoveAbsorbedByAbility(
  candidate: any,
  move: any,
  battle: any,
  attacker?: any,
  resolvedMoveType?: string,
): boolean {
  const attackerAbility = id(getEffectiveAbility(attacker, battle));
  if (['moldbreaker', 'teravolt', 'turboblaze'].includes(attackerAbility)) return false;
  const ability = id(getEffectiveAbility(candidate, battle, [candidate]));
  const moveType = resolvedMoveType ?? (attacker && move?.name
    ? getDamage(attacker, candidate, move.name, battle)?.type ?? move.type
    : move?.type);
  if ((ABSORB_ABILITIES_BY_TYPE[moveType] ?? []).includes(ability)) return true;
  if (moveType === 'Ground' && ability === 'levitate' &&
      !battle?.field?.pseudoWeather?.gravity && move?.id !== 'thousandarrows') return true;
  if (move?.flags?.powder && ability === 'overcoat') return true;
  if (move?.flags?.sound && ability === 'soundproof') return true;
  if (move?.flags?.bullet && ability === 'bulletproof') return true;
  return false;
}

/** A partner target is only selected when the move activates a useful ally ability. */
export function hasRadicalRedPartnerTargetSynergy(
  attacker: any,
  partner: any,
  move: any,
  battle: any,
): boolean {
  const ability = id(getEffectiveAbility(partner, battle, [partner]));
  const attackerAbility = id(getEffectiveAbility(attacker, battle));
  const moveType = move?.name
    ? getDamage(attacker, partner, move.name, battle)?.type ?? move.type
    : move?.type;
  const bypassesAbilities = ['moldbreaker', 'teravolt', 'turboblaze'].includes(attackerAbility);
  if (!bypassesAbilities &&
      (ABSORB_ABILITIES_BY_TYPE[moveType] ?? []).includes(ability)) return true;
  if (ability === 'justified' && moveType === 'Dark') return true;
  if (ability === 'rattled' && ['Bug', 'Dark', 'Ghost'].includes(moveType)) return true;
  if (ability === 'steamengine' && ['Fire', 'Water'].includes(moveType)) return true;
  return false;
}

export function predictPlayerMove(attacker: any, target: any, battle: any): any | null | undefined {
  let bestMove: any = null;
  let bestScore = -1000;
  let scoredUsableMove = false;
  for (const slot of getUsableMoveSlots(attacker)) {
    const move = rrDex.moves.get(slot.id);
    // The trainer predicts from the player's full usable moveset, including
    // status moves. Unsupported damaging families are omitted until their
    // dedicated Radical Red scoring rules are modeled.
    if (!move?.exists || (!isRrCalcDamageMove(move) && move.category !== 'Status')) continue;
    // A damage move that the calculator cannot resolve is unknown, not proof
    // that the player has no worthwhile action and will switch.
    if (isRrCalcDamageMove(move) && !getDamage(attacker, target, move.name, battle)) continue;
    scoredUsableMove = true;
    const score = scoreMove(
      attacker, target, move.name, battle, true,
      Number(battle?.turn ?? 0) <= 1, false, false,
    ).score;
    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
  }
  // CFRU-derived prediction: if no usable move reaches the base score, assume
  // the player will switch rather than select a negative-value move.
  if (!scoredUsableMove) return undefined;
  return bestScore >= 100 ? bestMove : null;
}

/** Predict the trainer's move against the player's outgoing active, before a voluntary switch resolves. */
export function predictTrainerMoves(attacker: any, target: any, battle: any): any[] {
  let bestScore = -1000;
  let scoredUsableMove = false;
  const scoredMoves: Array<{ move: any; score: number }> = [];
  for (const slot of getUsableMoveSlots(attacker)) {
    const move = rrDex.moves.get(slot.id);
    if (!move?.exists || (!isRrCalcDamageMove(move) && move.category !== 'Status')) continue;
    if (isRrCalcDamageMove(move) && !getDamage(attacker, target, move.name, battle)) continue;
    scoredUsableMove = true;
    const score = scoreMove(
      attacker, target, move.name, battle, true,
      Number(battle?.turn ?? 0) <= 1, false, false,
    ).score;
    scoredMoves.push({ move, score });
    if (score > bestScore) bestScore = score;
  }
  if (!scoredUsableMove || bestScore < 100) return [];
  return scoredMoves.filter((entry) => entry.score === bestScore).map((entry) => entry.move);
}

export function predictTrainerMove(attacker: any, target: any, battle: any): any | null | undefined {
  return predictTrainerMoves(attacker, target, battle)[0] ?? null;
}

export function doesSwitchInSurvivePredictedMove(
  candidate: any,
  attacker: any,
  predictedMove: any | null,
  battle: any,
): boolean {
  if (!predictedMove) return true;
  const predictedMoveData = rrDex.moves.get(predictedMove.id ?? predictedMove.name);
  if (predictedMoveData?.category === 'Status') return true;
  const damage = getDamage(attacker, candidate, predictedMove.name, battle, {
    defenderSwitching: 'in',
  });
  if (!damage) return false;
  const incomingDamage = Math.floor(damage.max * 0.96);
  return incomingDamage < getSwitchInHpAfterEntry(candidate, battle);
}

function trainerCanKoBefore(attacker: any, target: any, battle: any): boolean {
  const predictedTargetMove = predictPlayerMove(target, attacker, battle);
  for (const slot of getUsableMoveSlots(attacker)) {
    const move = rrDex.moves.get(slot.id);
    if (!isRrCalcDamageMove(move)) continue;
    const damage = getDamage(attacker, target, move.name, battle);
    if (!damage || estimateRadicalRedTrainerAiDamage(damage.max) < Number(target?.hp ?? 0)) continue;
    if (actsBefore(attacker, move, target, battle, predictedTargetMove) === true) return true;
  }
  return false;
}

export function canSurviveSwitchInDamage(candidate: any, foes: any[], battle: any): boolean {
  const entryHp = getSwitchInHpAfterEntry(candidate, battle);
  if (entryHp <= 0) return false;
  let combinedIncoming = 0;
  for (const foe of foes.filter(Boolean)) {
    const bestDamage = Math.max(0, ...getUsableMoveSlots(foe).map((slot: any) => {
      const move = rrDex.moves.get(slot.id);
      if (!isRrCalcDamageMove(move)) return 0;
      return getDamage(foe, candidate, move.name, battle, {
        defenderSwitching: 'in',
      })?.max ?? 0;
    }));
    combinedIncoming += Math.floor(bestDamage * 0.96);
  }
  return combinedIncoming < entryHp;
}

export function chooseSwitchInWithHazardOverride<T extends { pokemon: any; score: number }>(
  scored: T[],
  best: T | undefined,
  sideObject: any,
  foes: any[],
  battle: any,
): T | undefined {
  if (!best) return undefined;
  const conditions = sideObject?.sideConditions ?? {};
  const hasToxicSpikes = Boolean(conditions.toxicspikes);
  const hazardsPresent = Boolean(
    conditions.stealthrock || conditions.spikes || conditions.toxicspikes || conditions.stickyweb,
  );
  if (!hazardsPresent) return best;

  const bestResistsEverything = foes.length > 0 && foes.every((foe) => {
    const moves = getUsableMoveSlots(foe)
      .map((slot: any) => rrDex.moves.get(slot.id))
      .filter((move: any) => isRrCalcDamageMove(move));
    const types = getSafePokemonTypes(best.pokemon);
    const effectiveness = moves.map((move: any) => {
      const damage = getDamage(foe, best.pokemon, move.name, battle, { defenderSwitching: 'in' });
      return {
        value: damage ? (damage.max <= 0 ? 0 : damage.effectiveness) : null,
        absorbed: isMoveAbsorbedByAbility(best.pokemon, move, battle, foe),
      };
    });
    return effectiveness.length > 0 &&
      effectiveness.every((entry: any) =>
        entry.absorbed || (entry.value !== null && entry.value < 1),
      );
  });
  if (bestResistsEverything) return best;

  const hazardCandidates = scored.filter((entry: T) => {
    const pokemon = entry.pokemon;
    const knowsRemovalMove = getUsableMoveSlots(pokemon).some((slot: any) =>
      ['rapidspin', 'defog', 'mortalspin'].includes(id(slot.id)),
    );
    const types = getSafePokemonTypes(pokemon);
    const absorbsToxicSpikes = hasToxicSpikes && types.includes('Poison') &&
      isPokemonGroundedForSwitch(pokemon, battle);
    if (!knowsRemovalMove && !absorbsToxicSpikes) return false;
    return canSurviveSwitchInDamage(pokemon, foes, battle);
  });
  return chooseHighestSwitchScore<T>(hazardCandidates, battle, true) ?? best;
}

export function chooseDoublesAbsorbPrediction<T extends { attacker: any; move: any }>(
  predictions: T[],
  battle: any,
): T | undefined {
  const available = predictions.filter((entry: T) => entry?.attacker && entry?.move);
  if (!available.length) return undefined;
  if (available.length === 1) return available[0];
  return typeof battle?.randomChance === 'function' && battle.randomChance(1, 2)
    ? available[0]
    : available[1];
}

export function getAbsorbSwitchCandidateOrder<T extends { pokemon: any; score: number }>(
  scored: T[],
  battle: any,
): T[] {
  if (!scored.length) return [];
  const first = chooseHighestSwitchScore<T>(scored, battle, true);
  if (!first) return [];
  const remaining = scored.filter((entry: T) => entry.pokemon !== first.pokemon);
  const second = chooseHighestSwitchScore<T>(remaining, battle, true);
  return [
    first,
    ...(second ? [second] : []),
    ...remaining.filter((entry: T) => entry.pokemon !== second?.pokemon),
  ];
}

export function chooseHighestSwitchScore<T extends { score: number }>(
  scored: T[],
  battle: any,
  useTrainerTieBreak: boolean,
): T | undefined {
  if (!scored.length) return undefined;
  if (!useTrainerTieBreak) return [...scored].sort((a, b) => b.score - a.score)[0];
  let best = scored[0];
  // RR walks party order; an equal-scoring later slot replaces the current
  // pick on a 50% Random2 roll, favoring later slots in multi-way ties.
  for (let index = 1; index < scored.length; index += 1) {
    const candidate = scored[index];
    if (candidate.score > best.score ||
        (candidate.score === best.score &&
          (typeof battle?.randomChance === 'function' ? battle.randomChance(1, 2) : false))) {
      best = candidate;
    }
  }
  return best;
}

/** Select the highest-scoring move; Radical Red breaks trainer-AI score ties randomly. */
/**
 * RR 4.1 singles tie-break (ROM code near 0x090C83C0-0x090C841A): collect every
 * move with the top score, then pick one with Random() % count.
 */
export function chooseSinglesTrainerCandidate<T extends { score: number }>(
  candidates: T[],
  battle: any,
): T | undefined {
  const bestScore = Math.max(...candidates.map((candidate) => candidate.score));
  const tied = candidates.filter((candidate) => candidate.score === bestScore);
  if (tied.length < 2 || typeof battle?.random !== 'function') return tied[0];
  return tied[battle.random(tied.length)];
}

export function chooseHighestScoringCandidate<T extends { score: number }>(
  candidates: T[],
  battle: any,
  useTrainerTieBreak: boolean,
): T | undefined {
  if (!candidates.length) return undefined;
  let best = candidates[0];
  for (let index = 1; index < candidates.length; index += 1) {
    const candidate = candidates[index];
    if (candidate.score > best.score ||
        (useTrainerTieBreak && candidate.score === best.score &&
          typeof battle?.randomChance === 'function' && battle.randomChance(1, 2))) {
      best = candidate;
    }
  }
  return best;
}

/**
 * Radical Red's doubles target tie-break. Resolve move ties per target first;
 * attackers then prefer more KOs, a target that threatens them when both hits
 * are 50%+, and finally the 25%-weighted harder-hit target rule. Support roles
 * choose randomly among tied targets.
 */
export function chooseDoublesTrainerTargetCandidate(
  candidates: CandidateMove[],
  attacker: any,
  foes: any[],
  battle: any,
  role: RadicalRedDoublesRole,
  partnerDecision?: { attacker: any; candidate: CandidateMove },
): CandidateMove | undefined {
  if (!candidates.length) return undefined;
  const bestPerTarget: CandidateMove[] = [];
  for (let targetIndex = 0; targetIndex < foes.length; targetIndex += 1) {
    const targetCandidates = candidates.filter((candidate) => candidate.targetIndex === targetIndex);
    if (!targetCandidates.length) continue;
    const topScore = Math.max(...targetCandidates.map((candidate) => candidate.score));
    const tiedMoves = targetCandidates.filter((candidate) => candidate.score === topScore);
    const bestMove = chooseHighestScoringCandidate(tiedMoves, battle, true);
    if (bestMove) bestPerTarget.push(bestMove);
  }

  const nonTargetCandidates = candidates.filter((candidate) =>
    candidate.targetIndex === null || candidate.targetIndex < 0,
  );
  const comparable = [...bestPerTarget, ...nonTargetCandidates];
  if (!comparable.length) return undefined;
  const topScore = Math.max(...comparable.map((candidate) => candidate.score));
  const tied = comparable.filter((candidate) => candidate.score === topScore);
  const tiedTargets = tied.filter((candidate) => candidate.targetIndex !== null && candidate.targetIndex >= 0);
  const tiedNonTargets = tied.filter((candidate) => candidate.targetIndex === null || candidate.targetIndex < 0);
  if (tied.length <= 1) return tied[0];
  if (tiedTargets.length < 2 || tiedNonTargets.length > 0) {
    return chooseHighestScoringCandidate(tied, battle, true);
  }

  const isAttackerRole = ['all-out-attacker', 'setup-attacker', 'trick-room-attacker'].includes(role);
  if (!isAttackerRole) return chooseHighestScoringCandidate(tiedTargets, battle, true);

  const damageForTarget = (candidate: CandidateMove, targetIndex: number): number =>
    candidate.targetedDamage.find((hit) => hit.targetIndex === targetIndex)?.damage ??
    (candidate.targetIndex === targetIndex ? candidate.maxDamage : 0);

  const koCountForCandidate = (candidate: CandidateMove): number => {
    let count = 0;
    for (let targetIndex = 0; targetIndex < foes.length; targetIndex += 1) {
      const target = foes[targetIndex];
      if (!target || Number(target.hp ?? 0) <= 0 || target.volatiles?.destinybond) continue;
      const ownDamage = damageForTarget(candidate, targetIndex);
      let combinedDamage = estimateRadicalRedTrainerAiDamage(ownDamage);
      const partnerHit = partnerDecision?.candidate.targetedDamage.find((hit) =>
        hit.targetIndex === targetIndex,
      );
      if (partnerDecision && partnerHit && partnerHit.damage > 0 &&
          !partnerDecision.candidate.randomTarget) {
        const partnerMove = rrDex.moves.get(partnerDecision.candidate.moveId);
        const predictedTargetMove = predictPlayerMove(target, partnerDecision.attacker, battle);
        const partnerMovesFirst = partnerMove && actsBefore(
          partnerDecision.attacker, partnerMove, target, battle, predictedTargetMove,
        ) === true;
        if (partnerMovesFirst) {
          combinedDamage += estimateRadicalRedTrainerAiDamage(partnerHit.damage);
        }
      }
      if (combinedDamage >= Number(target.hp ?? 0)) count += 1;
    }
    return count;
  };

  const koCounts = tiedTargets.map((candidate) => ({
    candidate, count: koCountForCandidate(candidate),
  }));
  const mostKOs = Math.max(...koCounts.map((entry) => entry.count));
  const koWinners = koCounts.filter((entry) => entry.count === mostKOs).map((entry) => entry.candidate);
  if (koWinners.length === 1) return koWinners[0];

  let preferredTargets = koWinners;
  const damagePercents = preferredTargets.map((candidate) => {
    const targetIndex = candidate.targetIndex as number;
    const target = foes[targetIndex];
    const maxHp = Math.max(1, Number(target?.maxhp ?? target?.hp ?? 1));
    return { candidate, percent: damageForTarget(candidate, targetIndex) / maxHp };
  });
  const bothHitsAreHeavy = damagePercents.length > 1 &&
    damagePercents.every((entry) => entry.percent >= 0.5);
  if (mostKOs > 0 || bothHitsAreHeavy) {
    const threatScores = damagePercents.map(({ candidate }) => {
      const target = foes[candidate.targetIndex as number];
      const predictedMove = predictPlayerMove(target, attacker, battle);
      const damage = predictedMove && isRrCalcDamageMove(predictedMove)
        ? getDamage(target, attacker, predictedMove.name, battle)
        : null;
      return {
        candidate,
        canKoAttacker: Boolean(damage && estimateRadicalRedTrainerAiDamage(damage.max) >= Number(attacker?.hp ?? 0)),
      };
    });
    const threatening = threatScores.filter((entry) => entry.canKoAttacker).map((entry) => entry.candidate);
    if (threatening.length === 1) return threatening[0];
    if (threatening.length > 1) preferredTargets = threatening;
  }

  // When tied attacker targets would each be KO'd, Radical Red next prefers
  // the Mega-Evolved foe after its threat check, before the weighted damage roll.
  if (mostKOs > 0 || bothHitsAreHeavy) {
    const megaTargets = preferredTargets.filter((candidate) => {
      const target = foes[candidate.targetIndex as number];
      return Boolean(
        target?.species?.isMega ||
        /-mega(?:-|$)/i.test(pokemonName(target)) ||
        target?.volatiles?.dynamax,
      );
    });
    if (megaTargets.length === 1) return megaTargets[0];
    if (megaTargets.length > 1 && megaTargets.length < preferredTargets.length) {
      preferredTargets = megaTargets;
    }
  }

  const preferredDamagePercents = preferredTargets.map((candidate) => {
    const targetIndex = candidate.targetIndex as number;
    const target = foes[targetIndex];
    const maxHp = Math.max(1, Number(target?.maxhp ?? target?.hp ?? 1));
    return { candidate, percent: damageForTarget(candidate, targetIndex) / maxHp };
  });
  const preferHarderHit = typeof battle?.randomChance === 'function' && battle.randomChance(1, 4);
  if (preferHarderHit) {
    const highestPercent = Math.max(...preferredDamagePercents.map((entry) => entry.percent));
    const harderHit = preferredDamagePercents.filter((entry) => entry.percent === highestPercent)
      .map((entry) => entry.candidate);
    if (harderHit.length === 1) return harderHit[0];
    return chooseHighestScoringCandidate(harderHit, battle, true);
  }
  return chooseHighestScoringCandidate(preferredTargets, battle, true);
}

export function canSurviveThreePredictedHits(active: any, predictedDamage: any): boolean {
  if (!predictedDamage) return false;
  const hp = Number(active?.hp ?? 0);
  const maxHp = Math.max(1, Number(active?.maxhp ?? hp));
  if (hp < maxHp) return false;
  return estimateRadicalRedTrainerAiDamage(predictedDamage.max) * 3 < hp;
}

export function shouldTrainerEmergencySwitch(
  active: any,
  attacker: any,
  predictedMove: any,
  predictedDamage: { max: number } | null,
  bestSwitchScore: number,
  battle: any,
): boolean {
  const hpRatio = Number(active?.hp ?? 0) / Math.max(1, Number(active?.maxhp ?? 1));
  return hpRatio > 0.2 && bestSwitchScore >= 14 && Boolean(
    predictedDamage &&
    estimateRadicalRedTrainerAiDamage(predictedDamage.max) >= Number(active?.hp ?? 0) &&
    actsBefore(attacker, predictedMove, active, battle) === true,
  );
}

function recordVoluntarySwitch(
  sideObject: any,
  side: string,
  battle: any,
  usedSwitches: Set<number>,
  pokemon: any,
  outgoingPokemon?: any,
): string | null {
  const index = (sideObject?.pokemon ?? []).indexOf(pokemon);
  if (index < 0) return null;
  if (outgoingPokemon) outgoingPokemon.teamCheckSwitchCooldown = 0;
  // The cooldown spans the switch-in turn and the following turn, even if
  // the 25% voluntary-switch skip prevents ShouldSwitch from running.
  pokemon.teamCheckSwitchCooldown = Number(battle?.turn ?? 0) + 1;
  usedSwitches.add(index);
  return 'switch ' + (index + 1);
}

export function shouldSwitchForNaturalCureOrRegenerator(
  active: any,
  bestSwitchScore: number,
  playerWillKoActiveFirst: boolean,
  battle?: any,
  incomingCandidate?: any,
): boolean {
  if (incomingCandidate) {
    const maxHp = Math.max(1, Number(incomingCandidate?.maxhp ?? incomingCandidate?.hp ?? 1));
    const entryHp = getSwitchInHpAfterEntry(incomingCandidate, battle);
    const hazardDamage = Math.max(0, Number(incomingCandidate?.hp ?? 0) - entryHp);
    // RR avoids these recovery switches when entry hazards remove at least
    // a quarter of the incoming Pokemon's maximum HP.
    if (hazardDamage >= Math.floor(maxHp / 4)) return false;
  }
  const hpRatio = Number(active?.hp ?? 0) / Math.max(1, Number(active?.maxhp ?? 1));
  const ability = id(getEffectiveAbility(active, battle));
  if (ability === 'naturalcure' && Boolean(active?.status) && hpRatio >= 0.5) return true;
  return ability === 'regenerator' && hpRatio <= 0.5 && playerWillKoActiveFirst;
}

export function shouldSwitchForYawnOrSleep(
  active: any,
  bestSwitchScore: number,
  activeCanKoFirst: boolean,
  battle: any,
): boolean {
  if (active?.volatiles?.yawn) {
    if (activeCanKoFirst) return false;
    const ability = id(getEffectiveAbility(active, battle));
    const hasSleepTalk = getUsableMoveSlots(active).some((slot: any) => id(slot.id) === 'sleeptalk');
    if (ability === 'earlybird' || hasSleepTalk) return false;
    return true;
  }
  if (active?.status !== 'slp') return false;
  const boosts = active?.boosts ?? {};
  const heavilyBoosted = Number(boosts.atk ?? 0) >= 2 ||
    Number(boosts.spa ?? 0) >= 2 || Number(boosts.spe ?? 0) >= 2 ||
    Number(boosts.evasion ?? 0) >= 3;
  // The sleeping check is independent of whether the active Pokemon could
  // KO this turn: RR makes its own 50% / 25% switch roll while asleep.
  return typeof battle?.randomChance === 'function'
    ? battle.randomChance(1, heavilyBoosted ? 4 : 2)
    : false;
}

export function shouldBlockRadicalRedVoluntarySwitch(
  active: any,
  requestActive: any,
  battle: any,
): boolean {
  return Boolean(
    requestActive?.trapped ||
    active?.volatiles?.skydrop ||
    id(active?.volatiles?.twoturnmove?.move ?? '') === 'skydrop' ||
    battle?.teamCheckPuzzleBattle ||
    battle?.teamCheckSwitchDisabled
  );
}

export function hasRadicalRedRecentSwitchInCooldown(active: any, battle: any): boolean {
  const cooldownThroughTurn = Number(active?.teamCheckSwitchCooldown);
  const currentTurn = Number(battle?.turn ?? 0);
  return battle?.gameType === 'doubles' && Number.isFinite(cooldownThroughTurn) &&
    cooldownThroughTurn > 0 && currentTurn <= cooldownThroughTurn;
}

export function shouldSwitchForResidualDamage(active: any, battle: any): boolean {
  const volatiles = active?.volatiles ?? {};
  if (willFaintFromSecondaryDamage(active, battle)) return true;
  if (volatiles.curse || volatiles.nightmare) return true;
  if (active?.status === 'tox') {
    const toxicTurns = Number(
      active?.statusState?.toxicTurns ?? active?.statusState?.time ?? 0,
    );
    if (toxicTurns >= 6) return true;
  }
  if (volatiles.leechseed && typeof battle?.randomChance === 'function') {
    return battle.randomChance(1, 4);
  }
  return false;
}

export function shouldSwitchForPerishSong(active: any, bestSwitchScore: number): boolean {
  const perish = active?.volatiles?.perishsong;
  const perishCount = typeof perish === 'number'
    ? perish
    : Number(perish?.duration ?? perish?.count ?? Infinity);
  return perishCount <= 1;
}

export function shouldSwitchForDoublesSevereStatDrop(
  active: any,
  foes: any[],
  incomingCandidate: any,
  battle: any,
): boolean {
  const role = getRadicalRedDoublesAiRole(active, battle);
  if (!['all-out-attacker', 'setup-attacker', 'trick-room-attacker'].includes(role)) return false;
  const moves = getUsableMoveSlots(active)
    .map((slot: any) => rrDex.moves.get(slot.id))
    .filter((move: any) => isRrCalcDamageMove(move));
  const hasPhysical = moves.some((move: any) => move.category === 'Physical');
  const hasSpecial = moves.some((move: any) => move.category === 'Special');
  const boosts = active?.boosts ?? {};
  const severeDrop = (hasPhysical && !hasSpecial && Number(boosts.atk ?? 0) <= -3) ||
    (hasSpecial && !hasPhysical && Number(boosts.spa ?? 0) <= -3) ||
    Number(boosts.accuracy ?? 0) <= -3;
  if (!severeDrop || foes.some((foe: any) => trainerCanKoBefore(foe, active, battle))) return false;
  if (getSwitchInHpAfterEntry(incomingCandidate, battle) <= 0) return false;

  const candidateTypes = getSafePokemonTypes(incomingCandidate);
  return foes.every((foe: any) => {
    const foeMoves = getUsableMoveSlots(foe)
      .map((slot: any) => rrDex.moves.get(slot.id))
      .filter((move: any) => isRrCalcDamageMove(move));
    const effectiveness = foeMoves.map((move: any) =>
      getTeamCheckTypeEffectiveness(move.type, candidateTypes),
    );
    const resistsAll = effectiveness.length > 0 &&
      effectiveness.every((value: number | null) => value !== null && value < 1);
    const hasSuperEffective = effectiveness.some((value: number | null) =>
      value !== null && value > 1,
    );
    const hasNeutral = effectiveness.some((value: number | null) => value === 1);
    const foeHasPhysical = foeMoves.some((move: any) => move.category === 'Physical');
    const foeHasSpecial = foeMoves.some((move: any) => move.category === 'Special');
    const walls = !hasSuperEffective && hasNeutral &&
      (!foeHasPhysical || pokemonStat(incomingCandidate, 'def') > pokemonStat(foe, 'atk')) &&
      (!foeHasSpecial || pokemonStat(incomingCandidate, 'spd') > pokemonStat(foe, 'spa'));
    return resistsAll || walls;
  });
}

export function shouldSwitchForSevereStatDrop(
  active: any,
  bestSwitchScore: number,
  activeCanKoFirst = false,
): boolean {
  if (bestSwitchScore <= 0 || activeCanKoFirst) return false;
  const boosts = active?.boosts ?? {};
  const damagingMoves = getUsableMoveSlots(active)
    .map((slot: any) => rrDex.moves.get(slot.id))
    .filter((move: any) => isRrCalcDamageMove(move));
  const hasPhysical = damagingMoves.some((move: any) => move.category === 'Physical');
  const hasSpecial = damagingMoves.some((move: any) => move.category === 'Special');
  const physicalAttackCollapsed = hasPhysical && !hasSpecial && Number(boosts.atk ?? 0) <= -3;
  const specialAttackCollapsed = hasSpecial && !hasPhysical && Number(boosts.spa ?? 0) <= -3;
  return physicalAttackCollapsed || specialAttackCollapsed;
}

export function chooseSwitch(
  request: any,
  side: RadicalRedBattleSide,
  battle: any,
  activeIndex: number,
  isTrainer: boolean,
  currentMoveScore: number,
  usedSwitches: Set<number>,
): string | null {
  const sideObject = battle?.sides?.[sideIndex(side)];
  const foeSide = battle?.sides?.[1 - sideIndex(side)];
  const active = sideObject?.active?.[activeIndex];
  const foes = (foeSide?.active ?? []).filter((pokemon: any) => pokemon && !pokemon.fainted);
  if (!active || !foes.length || shouldBlockRadicalRedVoluntarySwitch(
    active, request.active?.[activeIndex], battle,
  )) return null;
  const activePartyMembers = new Set((sideObject?.active ?? []).filter(Boolean));
  const party = sideObject?.pokemon ?? [];
  const separatePartnerParty = side === 'p1' && party.some(isPartnerControlledPokemon);
  const bench = getOwnedBenchCandidates(
    party, active, activePartyMembers, separatePartnerParty, usedSwitches,
  ).map((entry) => entry.pokemon);
  if (!bench.length) return null;
  const liveTrainerActives = (sideObject?.active ?? []).filter((pokemon: any) => pokemon && !pokemon.fainted);
  const liveDoubles = battle?.gameType === 'doubles' &&
    (liveTrainerActives.length > 1 || foes.length > 1);
  const recentlySwitchedIn = isTrainer && liveDoubles &&
    hasRadicalRedRecentSwitchInCooldown(active, battle);

  // The 25% skip roll is the first voluntary-switch check, before switch-in
  // scoring and its tie-break rolls.
  const skipChance = isTrainer && (typeof battle?.randomChance === 'function'
    ? battle.randomChance(1, 4)
    : ((Number(battle?.turn ?? 0) + activeIndex + sideIndex(side)) % 4 === 0));
  if (skipChance) return null;

  const scored: Array<{ pokemon: any; score: number }> = bench.map((pokemon: any) => ({
    pokemon,
    score: isTrainer
      ? switchInScore(pokemon, foes, battle)
      : playerSwitchInScore(pokemon, foes, battle, active),
  }));
  const best = chooseHighestSwitchScore<{ pokemon: any; score: number }>(scored, battle, isTrainer);
  if (!best) return null;

  const activeIsBoosted = Object.values(active?.boosts ?? {}).some((value: any) => Number(value) > 0);

  // Player emergency absorption: the opponent selects its move against the
  // outgoing active before the switch resolves. If that predicted hit would
  // KO the active, allow a living bench ability-absorber to take the move.
  // This mirrors the trainer's existing absorb-switch rule and covers cases
  // such as Corphish choosing Aqua Jet against low-HP Totodile, then hitting
  // incoming Dry Skin Tirtouga instead.
  if (!isTrainer && !liveDoubles && foes.length === 1) {
    const predictedFoeMove = predictTrainerMove(foes[0], active, battle);
    const predictedFoeDamage = predictedFoeMove && isRrCalcDamageMove(predictedFoeMove)
      ? getDamage(foes[0], active, predictedFoeMove.name, battle)
      : null;
    const predictedFoeWouldKo = Boolean(predictedFoeDamage &&
      predictedFoeDamage.max >= Number(active?.hp ?? 0));
    const activeCanKoBeforeFoe = trainerCanKoBefore(active, foes[0], battle);
    if (predictedFoeWouldKo && !activeCanKoBeforeFoe && predictedFoeMove) {
      const absorbers = scored.filter((entry) =>
        getSwitchInHpAfterEntry(entry.pokemon, battle) > 0 &&
        isMoveAbsorbedByAbility(entry.pokemon, predictedFoeMove, battle, foes[0]),
      );
      const absorber = chooseHighestSwitchScore(absorbers, battle, false);
      if (absorber) {
        const action = recordVoluntarySwitch(
          sideObject, side, battle, usedSwitches, absorber.pokemon, active,
        );
        if (action) return action;
      }
    }
  }

  const activeCanKoFirst = isTrainer && !liveDoubles && foes.length === 1
    ? trainerCanKoBefore(active, foes[0], battle)
    : false;
  const predictedPlayerMove = isTrainer && !liveDoubles && foes.length === 1
    ? predictPlayerMove(foes[0], active, battle)
    : null;
  const switchInChoice = isTrainer
    ? chooseSwitchInWithHazardOverride(
        scored, best, sideObject, foes, battle,
      ) ?? best
    : best;
  const bestSwitchInSurvives = isTrainer
    ? doesSwitchInSurvivePredictedMove(switchInChoice.pokemon, foes[0], predictedPlayerMove, battle)
    : true;
  const playerCanKoActiveFirst = isTrainer
    ? foes.some((foe: any) => trainerCanKoBefore(foe, active, battle))
    : false;
  const predictedPlayerDamage = predictedPlayerMove
    ? getDamage(foes[0], active, predictedPlayerMove.name, battle)
    : null;
  const activeSurvivesThreeHits = canSurviveThreePredictedHits(active, predictedPlayerDamage);
  const playerWillKoActiveFirst = isTrainer && !liveDoubles && foes.length === 1 && predictedPlayerMove
    ? shouldTrainerEmergencySwitch(
        active, foes[0], predictedPlayerMove, predictedPlayerDamage, best.score, battle,
      )
    : false;
  const noUsefulMove = currentMoveScore < 100;
  const trainerHasGoodSwitchIn = best.score >= 14;

  // 1. Absorb the player's predicted attack. This check is singles-only;
  // doubles uses a separate partner-aware condition.
  if (isTrainer && !recentlySwitchedIn && !liveDoubles && foes.length === 1 && !activeIsBoosted &&
      !active?.volatiles?.substitute && !activeCanKoFirst && !activeSurvivesThreeHits &&
      predictedPlayerMove && isRrCalcDamageMove(predictedPlayerMove)) {
    const absorber = getAbsorbSwitchCandidateOrder(scored, battle)
      .find((entry) => isMoveAbsorbedByAbility(entry.pokemon, predictedPlayerMove, battle, foes[0]));
    if (absorber) {
      const action = recordVoluntarySwitch(sideObject, side, battle, usedSwitches, absorber.pokemon, active);
      if (action) return action;
    }
  }

  // Doubles absorb check: only when the active's best attack is weak against
  // the live opposing pair; if both opponents are predicted to attack, RR
  // samples one of those predictions for the absorber check.
  if (isTrainer && !recentlySwitchedIn && liveDoubles && !activeIsBoosted &&
      !active?.volatiles?.substitute && getBestDoublesDamagePoints(active, foes, battle) < 10) {
    const predictions = foes.map((foe: any) => ({
      attacker: foe,
      move: predictPlayerMove(foe, active, battle),
    })).filter((entry: any) => isRrCalcDamageMove(entry.move));
    const selectedPrediction = chooseDoublesAbsorbPrediction(predictions, battle);
    if (selectedPrediction) {
      const absorber = getAbsorbSwitchCandidateOrder(scored, battle)
        .find((entry) => isMoveAbsorbedByAbility(
          entry.pokemon, selectedPrediction.move, battle, selectedPrediction.attacker,
        ));
      if (absorber) {
        const action = recordVoluntarySwitch(
          sideObject, side, battle, usedSwitches, absorber.pokemon, active,
        );
        if (action) return action;
      }
    }
  }

  // 2. Pass a pending Wish to a teammate below half HP.
  const pendingWish = isTrainer ? sideObject?.sideConditions?.wish : null;
  if (pendingWish) {
    const wishTargets = scored.filter((entry) =>
      Number(entry.pokemon?.hp ?? 0) / Math.max(1, Number(entry.pokemon?.maxhp ?? 1)) < 0.5,
    );
    const wishTarget = chooseHighestSwitchScore<{ pokemon: any; score: number }>(
      wishTargets, battle, true,
    );
    if (wishTarget) {
      const action = recordVoluntarySwitch(sideObject, side, battle, usedSwitches, wishTarget.pokemon, active);
      if (action) return action;
    }
  }

  // 3. Switch against a locked or semi-invulnerable move in singles.
  if (isTrainer && (liveDoubles || foes.length === 1) && !activeCanKoFirst) {
    const lockedCounters = getLockedMoveCounterCandidates(scored, foes, battle);
    const lockedMoveCounter = chooseHighestSwitchScore<{ pokemon: any; score: number }>(
      lockedCounters,
      battle,
      true,
    );
    if (lockedMoveCounter) {
      const action = recordVoluntarySwitch(
        sideObject, side, battle, usedSwitches, lockedMoveCounter.pokemon, active,
      );
      if (action) return action;
    }
  }

  // 4. Leave before Perish Song reaches its final count.
  if (isTrainer && shouldSwitchForPerishSong(active, best.score)) {
    const action = recordVoluntarySwitch(sideObject, side, battle, usedSwitches, switchInChoice.pokemon, active);
    if (action) return action;
  }

  // 5. Singles-only Wonder Guard counter switch.
  if (isTrainer && !liveDoubles && foes.length === 1 &&
      id(getEffectiveAbility(foes[0], battle)) === 'wonderguard' &&
      !hasWonderGuardCounter(active, foes[0], battle)) {
    const counters = scored.filter((entry) => {
      const candidateAbility = id(getEffectiveAbility(entry.pokemon, battle, [entry.pokemon]));
      if (['moldbreaker', 'teravolt', 'turboblaze'].includes(candidateAbility)) return true;
      return getUsableMoveSlots(entry.pokemon).some((slot: any) => {
        const move = rrDex.moves.get(slot.id);
        if (!isRrCalcDamageMove(move)) return false;
        const effectiveness = getTeamCheckTypeEffectiveness(
          move.type, getSafePokemonTypes(foes[0]),
        );
        return effectiveness !== null && effectiveness > 1;
      });
    });
    const wonderGuardCounter = chooseHighestSwitchScore<{ pokemon: any; score: number }>(
      counters, battle, true,
    );
    if (wonderGuardCounter) {
      const action = recordVoluntarySwitch(
        sideObject, side, battle, usedSwitches, wonderGuardCounter.pokemon, active,
      );
      if (action) return action;
    }
  }

  // 6. If no move is useful, switch to a good and survivable answer in
  // singles. Doubles uses its separate two-target check and no extra score gate.
  const canSwitchForOnlyBadMoves = liveDoubles
    ? !recentlySwitchedIn && !active?.volatiles?.destinybond
    : best.score > 0 && bestSwitchInSurvives;
  if (isTrainer && noUsefulMove && canSwitchForOnlyBadMoves) {
    const action = recordVoluntarySwitch(sideObject, side, battle, usedSwitches, best.pokemon, active);
    if (action) return action;
  }

  // 7. Natural Cure / Regenerator; entry-hazard losses can veto the switch.
  if (isTrainer && shouldSwitchForNaturalCureOrRegenerator(
    active, best.score, playerCanKoActiveFirst, battle, switchInChoice.pokemon,
  )) {
    const action = recordVoluntarySwitch(sideObject, side, battle, usedSwitches, best.pokemon, active);
    if (action) return action;
  }

  // 8–9. Yawn / sleep. In doubles, stay for an attack worth more than 11
  // combined damage points against the live opposing Pokemon.
  const yawnShouldStay = liveDoubles
    ? getBestDoublesDamagePoints(active, foes, battle) > 11
    : activeCanKoFirst;
  if (isTrainer && shouldSwitchForYawnOrSleep(active, best.score, yawnShouldStay, battle)) {
    const action = recordVoluntarySwitch(sideObject, side, battle, usedSwitches, best.pokemon, active);
    if (action) return action;
  }

  // 10. Heavy residual damage can make staying in worse than switching.
  if (isTrainer && shouldSwitchForResidualDamage(active, battle)) {
    const action = recordVoluntarySwitch(sideObject, side, battle, usedSwitches, best.pokemon, active);
    if (action) return action;
  }

  // Doubles: the switching cooldown stops the remaining emergency/stat-drop
  // checks after the ordinary status and residual checks have run.
  if (recentlySwitchedIn) return null;

  // 11. Singles-only emergency switch when the predicted attack KOs first.
  if (isTrainer && playerWillKoActiveFirst && trainerHasGoodSwitchIn && bestSwitchInSurvives) {
    const action = recordVoluntarySwitch(sideObject, side, battle, usedSwitches, best.pokemon, active);
    if (action) return action;
  }

  // 12. Severe offensive stat drops: singles and doubles use different checks.
  const severeStatDropSwitch = liveDoubles
    ? shouldSwitchForDoublesSevereStatDrop(active, foes, best.pokemon, battle)
    : shouldSwitchForSevereStatDrop(active, best.score, activeCanKoFirst);
  if (isTrainer && severeStatDropSwitch) {
    const action = recordVoluntarySwitch(sideObject, side, battle, usedSwitches, best.pokemon, active);
    if (action) return action;
  }

  const hpRatio = active.hp / Math.max(1, active.maxhp);
  const shouldSwitch = !isTrainer &&
    best.score > currentMoveScore + 10 && (hpRatio <= 0.3 || best.score > currentMoveScore + 25);
  if (shouldSwitch) {
    const index = (sideObject.pokemon as any[]).indexOf(best.pokemon);
    if (index < 0) return null;
    usedSwitches.add(index);
    return 'switch ' + (index + 1);
  }
  return null;
}
export function chooseForcedSwitch(request: any, side: RadicalRedBattleSide, battle: any): string | null {
  const sideObject = battle?.sides?.[sideIndex(side)];
  const foes = (battle?.sides?.[1 - sideIndex(side)]?.active ?? []).filter((pokemon: any) => pokemon && !pokemon.fainted);
  const party = sideObject?.pokemon ?? [];
  const activePartyMembers = new Set((sideObject?.active ?? []).filter(Boolean));
  const separatePartnerParty = side === 'p1' && party.some(isPartnerControlledPokemon);
  const selected: number[] = [];
  const switches = (request.forceSwitch ?? []).map((mustSwitch: boolean, activeIndex: number) => {
    if (!mustSwitch) return 'pass';
    const outgoing = sideObject?.active?.[activeIndex];
    const candidates = getOwnedBenchCandidates(
      party, outgoing, activePartyMembers, separatePartnerParty, new Set(selected),
    );
    if (!candidates.length) return 'pass';
    if (battle?.teamCheckPuzzleBattle) {
      const first = candidates[0];
      selected.push(first.index);
      first.pokemon.teamCheckSwitchCooldown = Number(battle?.turn ?? 0) + 1;
      return 'switch ' + (first.index + 1);
    }
    const trainerControlled = side === 'p2' || isPartnerControlledPokemon(outgoing);
    const scored: Array<{ index: number; score: number }> = candidates.map(({ pokemon, index }) => ({
      index,
      score: trainerControlled ? switchInScore(pokemon, foes, battle) : playerSwitchInScore(pokemon, foes, battle),
    }));
    const best = chooseHighestSwitchScore<{ index: number; score: number }>(scored, battle, trainerControlled);
    if (!best) return 'pass';
    const scoredPokemon = candidates.map(({ pokemon, index }: any) => ({
      pokemon, index, score: scored.find((entry: { index: number; score: number }) => entry.index === index)?.score ?? 0,
    }));
    const bestPokemon = scoredPokemon.find((entry: { pokemon: any; index: number; score: number }) => entry.index === best.index);
    const hazardChoice = trainerControlled
      ? chooseSwitchInWithHazardOverride(
          scoredPokemon, bestPokemon, sideObject, foes, battle,
        )
      : bestPokemon;
    const selectedIndex = hazardChoice?.index ?? best.index;
    selected.push(selectedIndex);
    const incoming = party[selectedIndex];
    if (incoming) incoming.teamCheckSwitchCooldown = Number(battle?.turn ?? 0) + 1;
    return 'switch ' + (selectedIndex + 1);
  });
  return switches.join(', ');
}

function chooseAction(request: any, side: RadicalRedBattleSide, battle: any, isTrainer: boolean): string | null {
  if (request.wait) return null;
  if (request.teamPreview) {
    const count = Math.min(6, request.side?.pokemon?.length ?? 1);
    return 'team ' + Array.from({ length: count }, (_, index) => String(index + 1)).join('');
  }
  if (Array.isArray(request.forceSwitch)) return chooseForcedSwitch(request, side, battle);
  if (!Array.isArray(request.active)) return null;

  const sideObject = battle?.sides?.[sideIndex(side)];
  const foeActives = (battle?.sides?.[1 - sideIndex(side)]?.active ?? []).filter((pokemon: any) => pokemon && !pokemon.fainted);
  const usedSwitches = new Set<number>();
  const choices: Array<string | null> = Array(request.active.length).fill(null);
  const activeOrder = request.active.map((_: any, index: number) => index).sort((a: number, b: number) =>
    pokemonStat(sideObject?.active?.[b], 'spe') - pokemonStat(sideObject?.active?.[a], 'spe'),
  );
  let partnerDecision: { attacker: any; candidate: CandidateMove } | undefined;
  for (const activeIndex of activeOrder) {
    const activeRequest = request.active[activeIndex];
    const activePokemon = sideObject?.active?.[activeIndex];
    // Showdown includes stale active request slots for Pokémon that have just fainted.
    if (activePokemon?.fainted || (typeof activePokemon?.hp === 'number' && activePokemon.hp <= 0)) continue;
    if (!activeRequest) {
      choices[activeIndex] = 'pass';
      continue;
    }
    const partnerControlled = !isTrainer && isPartnerControlledPokemon(activePokemon);
    const activeUsesTrainerPolicy = isTrainer || partnerControlled;
    const candidates = bestMoveCandidates(
      request, side, battle, activeIndex, activeUsesTrainerPolicy,
      activeUsesTrainerPolicy && (side === 'p2' || (side === 'p1' && partnerControlled))
        ? partnerDecision : undefined,
    );
    // Radical Red runs the voluntary-switch check before its final move tie-break.
    // Score all legal moves first so the switch rules know whether a useful move
    // exists, but do not consume Random2 for an equal-move tie unless the AI
    // actually stays in. This preserves the ROM's random sequence for the 25%
    // switch-skip roll, switch-in tie-breaks, and subsequent move selection.
    const currentScore = activeUsesTrainerPolicy
      ? candidates.reduce((best, candidate) => Math.max(best, candidate.score), -1000)
      : playerSwitchInScore(activePokemon, foeActives, battle);
    const switchChoice = chooseSwitch(request, side, battle, activeIndex, activeUsesTrainerPolicy, currentScore, usedSwitches);
    const scoredAfterSwitch = switchChoice || !activeUsesTrainerPolicy || battle?.gameType === 'doubles'
      ? candidates
      : candidates.map((candidate) => {
          const targetIndex = candidate.targetIndex ??
            candidate.targetedDamage[0]?.targetIndex ?? null;
          const target = targetIndex === null ? null : foeActives[targetIndex];
          const move = rrDex.moves.get(candidate.moveId);
          return target
            ? { ...candidate, score: candidate.score + getRadicalRedSpeedDropMoveBonus(activePokemon, target, move, battle) }
            : candidate;
        });
    if (battle?.teamCheckCaptureMoveScores === true) {
      battle.teamCheckCapturedMoveScores = scoredAfterSwitch.map((candidate) => ({
        moveId: candidate.moveId,
        score: candidate.score,
        choice: candidate.choice,
      }));
    }
    const useDoublesTargetRules = shouldUseRadicalRedDoublesTrainerPolicy(
      activeUsesTrainerPolicy, battle, sideObject?.active?.filter(Boolean).length ?? 0, foeActives.length,
    );
    const bestMove = switchChoice
      ? undefined
      : useDoublesTargetRules
        ? chooseDoublesTrainerTargetCandidate(
            scoredAfterSwitch, activePokemon, foeActives, battle,
            getRadicalRedDoublesAiRole(activePokemon, battle), partnerDecision,
          )
        : activeUsesTrainerPolicy && battle?.gameType !== 'doubles'
          ? chooseSinglesTrainerCandidate(scoredAfterSwitch, battle)
          : chooseHighestScoringCandidate(scoredAfterSwitch, battle, activeUsesTrainerPolicy);
    // If strategic scoring cannot produce a candidate (for example, while
    // the opposing active slot is being replaced), never fall back to slot 1
    // blindly: it may be disabled or out of PP. Use the first request-legal
    // move instead so the battle engine never submits an exhausted move.
    const fallbackMoveIndex = (activeRequest?.moves ?? []).findIndex((move: any) =>
      !move.disabled && Number(move.pp ?? 1) > 0,
    );
    const fallbackMoveChoice = fallbackMoveIndex >= 0
      ? 'move ' + (fallbackMoveIndex + 1)
      : 'move 1';
    choices[activeIndex] = switchChoice ?? bestMove?.choice ?? fallbackMoveChoice;
    const bestMoveTargetsFoe = Boolean(bestMove) && (
      bestMove!.targetIndex === null
        ? bestMove!.targetedDamage.length > 0
        : bestMove!.targetIndex >= 0
    );
    const canCoordinateWithTrainerPartner = side === 'p2'
      ? activeUsesTrainerPolicy
      : side === 'p1' ? !activeUsesTrainerPolicy : false;
    if (!switchChoice && canCoordinateWithTrainerPartner &&
        bestMove && !bestMove.partnerTarget && bestMoveTargetsFoe) {
      partnerDecision = { attacker: activePokemon, candidate: bestMove };
    }
  }
  return choices.filter((choice): choice is string => choice !== null).join(', ');
}

export const chooseRadicalRedTrainerAction: RadicalRedChoicePolicy = (request, side, battle) => {
  // Radical Red chooses its trainer action before a voluntary player switch is
  // resolved. The simulator asks p2 after applying p1's choice, so reconstruct
  // the pre-switch target for the original choice. Hardcore re-picks, when
  // eligible, still use the live post-switch battle state below.
  let decisionBattle = battle;
  const preSwitchTargets = side === 'p2' ? battle?.teamCheckPreSwitchTargets : null;
  if (Array.isArray(preSwitchTargets) && preSwitchTargets.length) {
    decisionBattle = Object.create(Object.getPrototypeOf(battle));
    Object.assign(decisionBattle, battle);
    decisionBattle.sides = [...battle.sides];
    decisionBattle.sides[0] = { ...battle.sides[0], active: [...preSwitchTargets] };
  }
  const originalChoice = chooseAction(request, side, decisionBattle, true);
  return maybeHardcoreRepick(request, side, battle, originalChoice);
};

export const chooseRadicalRedPlayerAction: RadicalRedChoicePolicy = (request, side, battle) =>
  chooseAction(request, side, battle, false);

export const chooseRadicalRedPartnerAction: RadicalRedChoicePolicy = (request, side, battle) =>
  chooseAction(request, side, battle, true);
