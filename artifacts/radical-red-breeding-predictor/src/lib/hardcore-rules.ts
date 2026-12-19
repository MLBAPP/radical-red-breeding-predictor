export const HARDCORE_BANNED_MOVES = new Set([
  'Shell Smash', 'Quiver Dance', 'Dragon Dance', 'Calm Mind', 'Bulk Up',
  'Curse', 'Rain Dance', 'Sandstorm', 'Hail', 'Sunny Day', 'Tailwind',
  'Electric Terrain', 'Misty Terrain', 'Grassy Terrain', 'Psychic Terrain',
  'Toxic Spikes', 'Sticky Web', 'Shift Gear', 'Tail Glow', 'Coil',
  'Belly Drum', 'Cotton Guard', 'No Retreat', 'Amnesia', 'Acid Armor',
  'Iron Defense', 'Cosmic Power', 'Stockpile', 'Swallow', 'Spit Up',
  'Geomancy', 'Clangorous Soul', 'Fell Stinger', 'Trick Room',
  'Strength Sap', 'Skull Bash', 'Meteor Beam', 'Taunt', 'Psych Up',
  'Snatch', 'Magic Coat', 'Protect', 'Wide Guard', 'Stealth Rock',
  'Spikes', 'Perish Song', 'Substitute', 'Nasty Plot', 'Swords Dance',
  'Agility', 'Autotomize', 'Rock Polish', 'Charm', 'Scale Shot',
  'Power-Up Punch', 'Charge Beam', 'Flame Charge', 'Growth', 'Work Up',
  'Hone Claws', 'Meditate', 'Howl', 'Fiery Dance', 'Destiny Bond',
  'Harden', 'Withdraw', 'Defense Curl', 'Victory Dance', 'Powder',
]);

export const HARDCORE_ABILITY_REPLACEMENTS: Readonly<Record<string, string>> = {
  Drought: 'Sheer Force',
  'Desolate Land': 'Sheer Force',
  Drizzle: 'Adaptability',
  'Primordial Sea': 'Adaptability',
  'Sand Spit': 'Sand Force',
  'Sand Stream': 'Sand Force',
  'Snow Warning': 'Slush Rush',
  'Speed Boost': 'Infiltrator',
  Contrary: 'Bad Company',
  Defiant: 'Clear Body',
  Competitive: 'Clear Body',
  'Misty Surge': 'Telepathy',
  'Electric Surge': 'Telepathy',
  'Psychic Surge': 'Dazzling',
  Moxie: 'Unnerve',
  'Grim Neigh': 'Unnerve',
  'Soul-Heart': 'Unnerve',
  'Beast Boost': 'Unnerve',
  Imposter: 'Limber',
  'Magic Bounce': 'Magic Guard',
  'Storm Drain': 'Water Absorb',
  'Motor Drive': 'Volt Absorb',
  'Lightning Rod': 'Volt Absorb',
  'Blazing Soul': 'Flash Fire',
  Triage: 'Natural Cure',
  Trace: 'Synchronize',
  Stamina: 'Inner Focus',
  'Grassy Surge': 'Self Sufficient',
};

const SPECIES_ABILITY_EXCEPTIONS: Readonly<Record<string, Readonly<Record<string, string | null>>>> = {
  Tyranitar: { 'Sand Stream': 'Intimidate' },
  'Tyranitar-Mega': { 'Sand Stream': 'Intimidate' },
  Gigalith: { 'Sand Stream': 'Solid Rock' },
  'Mega Blaziken': { 'Speed Boost': 'Striker' },
  'Blaziken-Mega': { 'Speed Boost': 'Striker' },
  Spinda: { Contrary: null },
  Comfey: { Triage: null },
  Espathra: { 'Speed Boost': null },
  Rillaboom: { 'Grassy Surge': 'Intimidate' },
};

export function applyHardcoreAbilityReplacement(
  abilityName: string,
  speciesName: string,
): string {
  const exception = SPECIES_ABILITY_EXCEPTIONS[speciesName]?.[abilityName];
  if (exception === null) return abilityName;
  if (typeof exception === 'string') return exception;
  return HARDCORE_ABILITY_REPLACEMENTS[abilityName] ?? abilityName;
}

export function filterHardcoreLearnset<T extends {
  l?: [number, number][];
  t?: number[];
  u?: number[];
  e?: number[];
}>(
  record: T | undefined,
  moveNamesById: Record<string, string>,
  hardcoreEnabled: boolean,
): T | undefined {
  if (!record || !hardcoreEnabled) return record;
  const allowed = (id: number) => !HARDCORE_BANNED_MOVES.has(moveNamesById[String(id)] ?? '');
  return {
    ...record,
    l: record.l?.filter(([id]) => allowed(id)),
    t: record.t?.filter(allowed),
    u: record.u?.filter(allowed),
    e: record.e?.filter(allowed),
  };
}
