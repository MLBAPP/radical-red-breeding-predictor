// The vendored RRCalc package is CommonJS; a default import is required under Node ESM.
import RrCalcModule from '@/vendor/rrcalc';
import type { FieldOptions, StatsTable } from '@/vendor/rrcalc';

const { calculate, Field, Generations, Move, Pokemon, TYPE_CHART, toID } =
  RrCalcModule as unknown as typeof import('@/vendor/rrcalc');
import { rrDex } from '@/vendor/rrshowdown/gen9rr';
import { enumerateDamageRolls, getDamageStatPair, type BattleDamageInput, type DamageRoll } from './team-check-battle-math';

/**
 * Metadata adapter for the vendored Radical Red calculator dataset.
 * Move learnability is intentionally handled separately by
 * team-check-move-legality.ts; a move existing in this table does not mean
 * every Pokémon can learn it.
 */
export type TeamCheckMoveMetadata = {
  id: string;
  name: string;
  type: string;
  category: 'physical' | 'special' | 'status';
  power: number;
  accuracy: number | null;
  pp: number | null;
  priority: number;
  multihit: number | [number, number] | null;
  drain: [number, number] | null;
  recoil: [number, number] | null;
  contact: boolean;
  punch: boolean;
  bite: boolean;
  sound: boolean;
  pulse: boolean;
  slicing: boolean;
};

const DATA_GENERATION = 9;
const generation = Generations.get(DATA_GENERATION);

/** Unknown or unsupported move names return null rather than guessed metadata. */
export function getTeamCheckMoveMetadata(name: string): TeamCheckMoveMetadata | null {
  if (!name.trim()) return null;
  const dexMove = rrDex.moves.get(name);
  const move = generation.moves.get(toID(name)) ?? dexMove;
  if (!move || ('exists' in move && !move.exists) || !move.type || !move.category || !Number.isFinite(move.basePower)) return null;

  const category = move.category.toLowerCase();
  if (category !== 'physical' && category !== 'special' && category !== 'status') return null;
  // RRCalc's calculation records can omit display metadata such as accuracy
  // and PP. Keep its mechanics data, but fill those fields from the canonical
  // Radical Red Showdown dex instead of treating ordinary moves as unknown.
  const accuracyValue = move.accuracy ?? dexMove?.accuracy;
  const ppValue = move.pp ?? dexMove?.pp;
  const flags = move.flags ?? dexMove?.flags;

  return {
    id: move.id,
    name: move.name,
    type: move.type,
    category,
    power: move.basePower,
    accuracy: typeof accuracyValue === 'number' ? accuracyValue : accuracyValue === true ? 100 : null,
    pp: Number.isInteger(ppValue) && (ppValue ?? 0) > 0 ? ppValue! : null,
    priority: Number.isFinite(move.priority) ? move.priority! : (dexMove?.priority ?? 0),
    multihit: move.multihit ?? dexMove?.multihit ?? null,
    drain: move.drain ?? dexMove?.drain ?? null,
    recoil: move.recoil ?? dexMove?.recoil ?? null,
    contact: Boolean(flags?.contact),
    punch: Boolean(flags?.punch),
    bite: Boolean(flags?.bite),
    sound: Boolean(flags?.sound),
    pulse: Boolean(flags?.pulse),
    slicing: Boolean(flags?.slicing),
  };
}

/** Resolve dual-type effectiveness from the vendored Gen 9 type chart. */
export function getTeamCheckTypeEffectiveness(
  attackType: string,
  defendingTypes: string[],
): number | null {
  const chart = TYPE_CHART[DATA_GENERATION];
  const row = chart?.[attackType];
  if (!row || defendingTypes.length === 0) return null;
  let multiplier = 1;
  for (const defendingType of defendingTypes) {
    const value = row[defendingType];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
    multiplier *= value;
  }
  return multiplier;
}

/** Report unresolved names so unsupported/custom move aliases cannot vanish silently. */
export function auditTeamCheckMoveNames(names: string[]): {
  resolved: TeamCheckMoveMetadata[];
  unresolved: string[];
} {
  const resolved: TeamCheckMoveMetadata[] = [];
  const unresolved: string[] = [];
  for (const name of names) {
    const move = getTeamCheckMoveMetadata(name);
    if (move) resolved.push(move);
    else unresolved.push(name);
  }
  return { resolved, unresolved };
}

export type TeamCheckDamageContext = {
  level: number;
  attackerTypes: string[];
  defenderTypes: string[];
  attackerStats: { attack: number; specialAttack: number };
  defenderStats: { defense: number; specialDefense: number };
  burnPenalty?: number;
  weatherMultiplier?: number;
  screenMultiplier?: number;
  itemMultiplier?: number;
  abilityMultiplier?: number;
  otherMultiplier?: number;
};

/**
 * Connect verified move metadata to the shared damage-roll calculator.
 * Returns null for status/variable-power moves or incomplete type data;
 * those cases need dedicated mechanics instead of an invented base power.
 */
export function calculateTeamCheckMoveDamage(
  moveName: string,
  context: TeamCheckDamageContext,
): { normal: DamageRoll[]; critical: DamageRoll[]; accuracy: number | null; typeEffectiveness: number } | null {
  const move = getTeamCheckMoveMetadata(moveName);
  if (!move || move.category === 'status' || move.power <= 0) return null;
  const typeEffectiveness = getTeamCheckTypeEffectiveness(move.type, context.defenderTypes);
  if (typeEffectiveness === null) return null;
  const stats = getDamageStatPair(move.category, context.attackerStats, context.defenderStats);
  const stab = context.attackerTypes.includes(move.type) ? 1.5 : 1;
  const input: BattleDamageInput = {
    level: context.level,
    power: move.power,
    attack: stats.attack,
    defense: stats.defense,
    stab,
    typeEffectiveness,
    burnPenalty: context.burnPenalty,
    weatherMultiplier: context.weatherMultiplier,
    screenMultiplier: context.screenMultiplier,
    itemMultiplier: context.itemMultiplier,
    abilityMultiplier: context.abilityMultiplier,
    otherMultiplier: context.otherMultiplier,
  };
  return {
    normal: enumerateDamageRolls(input, false),
    critical: enumerateDamageRolls(input, true),
    accuracy: move.accuracy,
    typeEffectiveness,
  };
}

export type RrCalcDamageRequest = {
  attacker: {
    species: string;
    level: number;
    ability: string;
    item?: string;
    nature: string;
    ivs: Required<StatsTable>;
    evs: Required<StatsTable>;
    boosts?: Partial<StatsTable>;
    status?: string;
    curHP?: number;
  };
  defender: {
    species: string;
    level: number;
    ability: string;
    item?: string;
    nature: string;
    ivs: Required<StatsTable>;
    evs: Required<StatsTable>;
    boosts?: Partial<StatsTable>;
    status?: string;
    curHP?: number;
  };
  moveName: string;
  field?: FieldOptions;
};

export type RrCalcDamageResult = {
  minDamage: number;
  maxDamage: number;
  minPercent: number;
  maxPercent: number;
  description: string;
  moveType: string;
  typeEffectiveness: number | null;
};

/**
 * Run one damage matchup through the vendored Radical Red calculator engine.
 * Explicit IVs and EVs are mandatory; this Hardcore run forces MGM ON (31 IVs, 0 EVs).
 * This is a single-action damage resolver, not an opponent-AI battle simulator.
 */
export function calculateRrCalcMoveDamage(request: RrCalcDamageRequest): RrCalcDamageResult {
  const { attacker, defender } = request;
  const requiredStats: Array<keyof Required<StatsTable>> = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  for (const [label, member] of [['attacker', attacker], ['defender', defender]] as const) {
    if (!member.species.trim() || !member.ability.trim() || !member.nature.trim() ||
        !Number.isInteger(member.level) || member.level < 1 || member.level > 100) {
      throw new Error('Incomplete ' + label + ' battle identity or level');
    }
    for (const stat of requiredStats) {
      if (!Number.isInteger(member.ivs[stat]) || member.ivs[stat] < 0 || member.ivs[stat] > 31 ||
          !Number.isInteger(member.evs[stat]) || member.evs[stat] < 0 || member.evs[stat] > 252) {
        throw new RangeError('Explicit valid ' + label + ' IVs and EVs are required');
      }
    }
    if (requiredStats.reduce((sum, stat) => sum + member.evs[stat], 0) > 510) {
      throw new RangeError('Total EVs cannot exceed 510');
    }
  }

  const moveData = getTeamCheckMoveMetadata(request.moveName);
  if (!moveData) throw new Error('Move metadata is unavailable: ' + request.moveName);
  if (moveData.category === 'status') throw new Error('Status moves do not have direct damage rolls');

  const generation = Generations.get(DATA_GENERATION);
  const rrCalcBoostedStat = (ability: string): 'auto' | undefined =>
    ['protosynthesis', 'quarkdrive'].includes(toID(ability)) ? 'auto' : undefined;
  const attackingPokemon = new Pokemon(generation, attacker.species, {
    level: attacker.level,
    ability: attacker.ability,
    item: attacker.item,
    nature: attacker.nature,
    ivs: attacker.ivs,
    evs: attacker.evs,
    boosts: attacker.boosts,
    status: attacker.status,
    curHP: attacker.curHP,
    boostedStat: rrCalcBoostedStat(attacker.ability),
  });
  const defendingPokemon = new Pokemon(generation, defender.species, {
    level: defender.level,
    ability: defender.ability,
    item: defender.item,
    nature: defender.nature,
    ivs: defender.ivs,
    evs: defender.evs,
    boosts: defender.boosts,
    status: defender.status,
    curHP: defender.curHP,
    boostedStat: rrCalcBoostedStat(defender.ability),
  });
  // Preserve the full possible hit-count range for variable multi-hit moves.
  // Skill Link fixes the count at the maximum; Loaded Dice raises the minimum to four.
  const hitRange = Array.isArray(moveData.multihit) ? moveData.multihit : null;
  const maximumHits = hitRange?.[1];
  const skillLink = toID(attacker.ability) === 'skilllink';
  const loadedDice = toID(attacker.item ?? '') === 'loadeddice';
  const hitCounts = hitRange && maximumHits
    ? [...new Set([
      skillLink ? maximumHits : loadedDice ? Math.max(hitRange[0], 4) : hitRange[0],
      maximumHits,
    ])]
    : [undefined];
  const field = new Field(request.field);
  const results = hitCounts.map((hits) => calculate(
    generation,
    attackingPokemon,
    defendingPokemon,
    new Move(generation, request.moveName, {
      ability: attacker.ability,
      item: attacker.item,
      hits,
    }),
    field,
  ));
  const result = results[results.length - 1];
  const ranges = results.map((entry) => entry.range());
  const minDamage = Math.min(...ranges.map(([minimum]) => minimum));
  const maxDamage = Math.max(...ranges.map(([, maximum]) => maximum));
  const defenderHp = defendingPokemon.maxHP();
  let description = 'Damage calculation completed';
  if (maxDamage === 0) {
    description = 'No damage: the move is immune or blocked by the supplied battle conditions';
  } else {
    try {
      description = result.desc();
    } catch {
      description = 'Damage calculation completed; detailed description unavailable';
    }
  }
  return {
    minDamage,
    maxDamage,
    minPercent: defenderHp > 0 ? minDamage / defenderHp * 100 : 0,
    maxPercent: defenderHp > 0 ? maxDamage / defenderHp * 100 : 0,
    description,
    moveType: result.move.type,
    typeEffectiveness: typeof result.typeEffectiveness === 'number' ? result.typeEffectiveness : null,
  };
}
