import { Generations, TYPE_CHART, toID } from '@/vendor/rrcalc';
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
  const move = generation.moves.get(toID(name));
  if (!move || !move.type || !move.category || !Number.isFinite(move.basePower)) return null;

  const category = move.category.toLowerCase();
  if (category !== 'physical' && category !== 'special' && category !== 'status') return null;

  return {
    id: move.id,
    name: move.name,
    type: move.type,
    category,
    power: move.basePower,
    accuracy: typeof move.accuracy === 'number' ? move.accuracy : move.accuracy === true ? 100 : null,
    pp: Number.isInteger(move.pp) && (move.pp ?? 0) > 0 ? move.pp! : null,
    priority: Number.isFinite(move.priority) ? move.priority! : 0,
    multihit: move.multihit ?? null,
    drain: move.drain ?? null,
    recoil: move.recoil ?? null,
    contact: Boolean(move.flags?.contact),
    punch: Boolean(move.flags?.punch),
    bite: Boolean(move.flags?.bite),
    sound: Boolean(move.flags?.sound),
    pulse: Boolean(move.flags?.pulse),
    slicing: Boolean(move.flags?.slicing),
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
