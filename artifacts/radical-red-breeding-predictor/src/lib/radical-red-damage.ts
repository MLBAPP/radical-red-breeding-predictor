import * as rr from '@/vendor/rrcalc';

const GENERATION = 9;
const generation = rr.Generations.get(GENERATION);

// Radical Red's move table differs from standard Gen 9 data for some moves.
const RR_MOVE_OVERRIDES: Record<string, Record<string, unknown>> = {
  Psychic: { basePower: 120 },
};

export type RadicalRedDamageInput = {
  attacker: string;
  defender: string;
  move: string;
  attackerLevel: number;
  defenderLevel: number;
  attackerAbility?: string;
  defenderAbility?: string;
  attackerNature?: string;
  defenderNature?: string;
  critical?: boolean;
};

export type RadicalRedDamageResult = {
  move: string;
  type: string;
  category: string;
  power: number;
  minDamage: number;
  maxDamage: number;
  minPercent: number;
  maxPercent: number;
  attackerSpeed: number;
  defenderSpeed: number;
  defenderMaxHP: number;
};

/** Uses the vendored Radical Red calculator data and mechanics (Gen 9 RR fork). */
export function calculateRadicalRedDamage(input: RadicalRedDamageInput): RadicalRedDamageResult | null {
  const moveData = generation.moves.get(rr.toID(input.move));
  if (!moveData) return null;

  try {
    const attacker = new rr.Pokemon(GENERATION, input.attacker, {
      level: input.attackerLevel,
      ability: input.attackerAbility,
      nature: input.attackerNature ?? 'Serious',
      evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    });
    const defender = new rr.Pokemon(GENERATION, input.defender, {
      level: input.defenderLevel,
      ability: input.defenderAbility,
      nature: input.defenderNature ?? 'Serious',
      evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    });
    const move = new rr.Move(GENERATION, moveData.name, {
      isCrit: input.critical ?? false,
      overrides: RR_MOVE_OVERRIDES[moveData.name] ?? {},
    });
    const [minDamage, maxDamage] = rr.calculate(
      GENERATION, attacker, defender, move, new rr.Field(),
    ).range();
    const hp = defender.maxHP();
    const correctedPower = RR_MOVE_OVERRIDES[moveData.name]?.basePower;
    return {
      move: moveData.name,
      type: (moveData as { type?: string }).type ?? '',
      category: (moveData as { category?: string }).category ?? '',
      power: typeof correctedPower === 'number'
        ? correctedPower
        : ((moveData as { basePower?: number }).basePower ?? 0),
      minDamage,
      maxDamage,
      minPercent: hp > 0 ? (minDamage / hp) * 100 : 0,
      maxPercent: hp > 0 ? (maxDamage / hp) * 100 : 0,
      attackerSpeed: attacker.stats.spe,
      defenderSpeed: defender.stats.spe,
      defenderMaxHP: hp,
    };
  } catch {
    return null;
  }
}

export function getRadicalRedMoveData(name: string) {
  const move = generation.moves.get(rr.toID(name));
  if (!move) return null;
  const override = RR_MOVE_OVERRIDES[move.name];
  return {
    name: move.name,
    type: (move as { type?: string }).type ?? '',
    category: (move as { category?: string }).category ?? '',
    power: typeof override?.basePower === 'number'
      ? override.basePower
      : ((move as { basePower?: number }).basePower ?? 0),
    accuracy: (move as { accuracy?: number }).accuracy ?? null,
  };
}
