/**
 * Transparent Generation 3+ style damage primitives for Team Check.
 * All move, type, weather, screen, item and ability inputs must be supplied
 * from verified Radical Red data. Missing inputs are never guessed here.
 */
export type BattleDamageInput = {
  level: number;
  power: number;
  attack: number;
  defense: number;
  stab: number;
  typeEffectiveness: number;
  burnPenalty?: number;
  weatherMultiplier?: number;
  screenMultiplier?: number;
  itemMultiplier?: number;
  abilityMultiplier?: number;
  otherMultiplier?: number;
  critical?: boolean;
};

export type DamageRoll = { roll: number; damage: number };

function positiveFinite(value: number, name: string): number {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(name + ' must be a positive finite number');
  return value;
}

/** Calculate one integer damage result using the standard level/power/stat core. */
export function calculateBattleDamage(input: BattleDamageInput, randomFactor = 1): number {
  const level = positiveFinite(input.level, 'level');
  const power = positiveFinite(input.power, 'power');
  const attack = positiveFinite(input.attack, 'attack');
  const defense = positiveFinite(input.defense, 'defense');
  if (!Number.isFinite(randomFactor) || randomFactor < 0.85 || randomFactor > 1) {
    throw new RangeError('randomFactor must be between 0.85 and 1');
  }
  const multipliers = [input.stab, input.typeEffectiveness, input.burnPenalty ?? 1,
    input.weatherMultiplier ?? 1, input.screenMultiplier ?? 1, input.itemMultiplier ?? 1,
    input.abilityMultiplier ?? 1, input.otherMultiplier ?? 1];
  if (multipliers.some((value) => !Number.isFinite(value) || value < 0)) {
    throw new RangeError('Damage multipliers must be finite and non-negative');
  }
  const base = Math.floor((((2 * level) / 5 + 2) * power * attack / defense) / 50 + 2);
  const criticalMultiplier = input.critical ? 1.5 : 1;
  const modifier = input.stab * input.typeEffectiveness * (input.burnPenalty ?? 1) *
    (input.weatherMultiplier ?? 1) * (input.screenMultiplier ?? 1) *
    (input.itemMultiplier ?? 1) * (input.abilityMultiplier ?? 1) *
    (input.otherMultiplier ?? 1) * criticalMultiplier * randomFactor;
  return Math.max(input.typeEffectiveness === 0 ? 0 : 1, Math.floor(base * modifier));
}

/** Enumerate all 16 standard damage rolls; critical rolls are kept separate. */
export function enumerateDamageRolls(input: BattleDamageInput, critical = false): DamageRoll[] {
  const rolls: DamageRoll[] = [];
  for (let step = 0; step < 16; step += 1) {
    const randomFactor = (85 + step) / 100;
    rolls.push({ roll: step + 1, damage: calculateBattleDamage({ ...input, critical }, randomFactor) });
  }
  return rolls;
}

/** Probability of a one-hit KO for an explicit accuracy and critical-hit chance. */
export function oneHitKoProbability(input: BattleDamageInput, targetHp: number, accuracy: number, criticalChance = 0): number {
  positiveFinite(targetHp, 'targetHp');
  if (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 1 ||
      !Number.isFinite(criticalChance) || criticalChance < 0 || criticalChance > 1) {
    throw new RangeError('accuracy and criticalChance must be between 0 and 1');
  }
  const normal = enumerateDamageRolls({ ...input, critical: false });
  const critical = enumerateDamageRolls({ ...input, critical: true });
  const normalWins = normal.filter((roll) => roll.damage >= targetHp).length / 16;
  const criticalWins = critical.filter((roll) => roll.damage >= targetHp).length / 16;
  return accuracy * ((1 - criticalChance) * normalWins + criticalChance * criticalWins);
}

/** Apply the agreed acceptance rule to ten completed battle simulations. */
export function qualifiesAtEightOfTen(outcomes: boolean[]): boolean {
  return outcomes.length === 10 && outcomes.filter(Boolean).length >= 8;
}


export type TeamCheckTypeChart = Record<string, Record<string, number>>;

/**
 * Resolve dual-type effectiveness from an explicitly supplied game type chart.
 * A missing attacking or defending type is an error, not neutral damage.
 */
export function resolveTypeEffectiveness(
  attackType: string,
  defendingTypes: string[],
  chart: TeamCheckTypeChart,
): number {
  if (!attackType.trim() || defendingTypes.length === 0 ||
      defendingTypes.some((type) => !type.trim())) {
    throw new Error('Attack and defending types must be supplied');
  }
  const row = chart[attackType];
  if (!row) throw new Error('Missing type-chart row for attacking type: ' + attackType);
  return defendingTypes.reduce((multiplier, defendingType) => {
    const value = row[defendingType];
    if (value === undefined || !Number.isFinite(value) || value < 0) {
      throw new Error('Missing or invalid type-chart value for ' + attackType + ' vs ' + defendingType);
    }
    return multiplier * value;
  }, 1);
}

/** Choose the correct offensive and defensive stat pair for a move category. */
export function getDamageStatPair(
  category: 'physical' | 'special',
  attacker: { attack: number; specialAttack: number },
  defender: { defense: number; specialDefense: number },
): { attack: number; defense: number } {
  const attack = category === 'physical' ? attacker.attack : attacker.specialAttack;
  const defense = category === 'physical' ? defender.defense : defender.specialDefense;
  positiveFinite(attack, 'selected attack stat');
  positiveFinite(defense, 'selected defense stat');
  return { attack, defense };
}
