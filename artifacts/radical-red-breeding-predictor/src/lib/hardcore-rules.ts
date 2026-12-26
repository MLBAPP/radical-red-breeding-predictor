export const HARDCORE_BANNED_MOVES = new Set([
  // Physical
  'Aqua Step', 'Fell Stinger', 'Flame Charge', 'Power-Up Punch', 'Scale Shot', 'Skull Bash', 'Trailblaze',
  // Special
  'Charge Beam', 'Electro Shot', 'Esper Wing', 'Fiery Dance', 'Meteor Beam', 'Spit Up', 'Torch Song',
  // Set up
  'Acid Armor', 'Agility', 'Amnesia', 'Autotomize', 'Barrier', 'Belly Drum', 'Bulk Up', 'Calm Mind',
  'Coaching', 'Coil', 'Cosmic Power', 'Cotton Guard', 'Curse', 'Defense Curl', 'Dragon Dance',
  'Fillet Away', 'Geomancy', 'Growth', 'Harden', 'Hone Claws', 'Howl', 'Iron Defense', 'Meditate',
  'Nasty Plot', 'No Retreat', 'Quiver Dance', 'Rock Polish', 'Shell Smash', 'Shift Gear', 'Stockpile',
  'Swallow', 'Swords Dance', 'Tail Glow', 'Tailwind', 'Tidy Up', 'Victory Dance', 'Withdraw', 'Work Up',
  // Terrain / weather
  'Chilly Reception', 'Electric Terrain', 'Grassy Terrain', 'Misty Terrain', 'Psychic Terrain',
  'Rain Dance', 'Sandstorm', 'Snowscape', 'Sunny Day', 'Trick Room',
  // Hazards
  'Spikes', 'Stealth Rock', 'Sticky Web', 'Toxic Spikes',
]);;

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
