import { BattleStreams } from '@pkmn/sim';
import { rrDex, RR_SHOWDOWN_UPSTREAM_COMMIT } from '@/vendor/rrshowdown/gen9rr';

export type RadicalRedOpponentPokemonInput = {
  species: string;
  level?: number;
  levelRule?: string;
  nature: string;
  ability: string;
  item: string | null;
  moves: string[];
  ivs?: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
  evs?: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
  status?: string | null;
};

export type RadicalRedShowdownPokemonSet = {
  name?: string;
  species: string;
  level: number;
  nature: string;
  ability: string;
  item: string;
  moves: string[];
  status?: string | null;
  ivs: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
  evs: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
  /** Team Check-only metadata; stripped before the set is sent to Showdown. */
  movePp?: Array<{ move: string; maxPp: number; currentPp?: number }>;
  battleState?: {
    hp: number;
    maxHp: number;
    status: string | null;
    statusState?: Record<string, unknown>;
    fainted: boolean;
    heldItem: string | null;
  };
};

const ZERO_EVS = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
const ABILITY_ALIASES: Record<string, string> = {
  'As One': 'As One (Spectrier)',
};

const SPECIES_ALIASES: Record<string, string> = {
  // Saved form identifiers may arrive as normalized Showdown IDs without punctuation.
  claunchersevii: 'Clauncher-Sevii',
  clawitzersevii: 'Clawitzer-Sevii',
  teddiursasevii: 'Teddiursa-Sevii',
  miloticsevii: 'Milotic-Sevii',
  ursaringsevii: 'Ursaring-Sevii',
  'Darmanitan-GZ': 'Darmanitan-Galar',
  'Darmanitan-Z': 'Darmanitan-Zen',
  'Charizard-MegaX': 'Charizard-Mega-X',
  'Mewtwo-MegaY': 'Mewtwo-Mega-Y',
  'Ursaluna-BM': 'Ursaluna-Bloodmoon',
  'Rotom-F': 'Rotom-Frost',
  'Rotom-W': 'Rotom-Wash',
  'Rotom-H': 'Rotom-Heat',
  'Rotom-M': 'Rotom-Mow',
  'Rotom-S': 'Rotom-Fan',
  'Marowak-A': 'Marowak-Alola',
  'Raichu-A': 'Raichu-Alola',
  'Persian-A': 'Persian-Alola',
  'Raticate-A': 'Raticate-Alola',
  'Ninetales-A': 'Ninetales-Alola',
  'Muk-A': 'Muk-Alola',
  'Exeggutor-A': 'Exeggutor-Alola',
  'Golem-A': 'Golem-Alola',
};
const normalizeSpeciesAlias = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const normalizedSpeciesAliases = new Map(
  Object.entries(SPECIES_ALIASES).map(([alias, canonical]) => [normalizeSpeciesAlias(alias), canonical]),
);
/**
 * Index every form in the Radical Red battle dex by both its internal ID and
 * display name. Save data commonly stores form IDs without punctuation, and
 * maintaining a hand-written alias for each regional/Sevii form is brittle.
 */
const normalizedDexSpecies = new Map<string, { id: string; name: string; exists: boolean }>(
  rrDex.species.all().flatMap((species: { id: string; name: string; exists: boolean }) => [
    [normalizeSpeciesAlias(species.id), species] as const,
    [normalizeSpeciesAlias(species.name), species] as const,
  ]),
);

/**
 * Resolve canonical names and save-origin form IDs through one shared path.
 * Save identifiers can omit punctuation or use abbreviated form suffixes;
 * alias matching is therefore case- and punctuation-insensitive.
 */
export function getRadicalRedSpecies(name: string) {
  const input = name.trim();
  const normalizedInput = normalizeSpeciesAlias(input);
  const alias = SPECIES_ALIASES[input] ?? normalizedSpeciesAliases.get(normalizedInput);
  const candidates = [...new Set([alias, input, normalizedInput].filter((value): value is string => Boolean(value)))];
  for (const candidate of candidates) {
    const species = rrDex.species.get(candidate);
    if (species?.exists) return species;
  }
  const normalizedMatch = normalizedDexSpecies.get(normalizedInput);
  return normalizedMatch?.exists ? normalizedMatch : null;
}



/** Exact Generation 3+ max HP formula using the supplied species form, IV and EV values. */
export function calculateRadicalRedMaxHp(
  speciesName: string,
  level: number,
  ivs: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number },
  evs: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number },
): number {
  if (!Number.isInteger(level) || level < 1 || level > 100) throw new RangeError('Level must be 1–100');
  const species = getRadicalRedSpecies(speciesName);
  if (!species?.exists) throw new Error('Radical Red species data is unavailable: ' + speciesName);
  if (species.id === 'shedinja') return 1;
  const hpIv = ivs.hp;
  const hpEv = evs.hp;
  if (!Number.isInteger(hpIv) || hpIv < 0 || hpIv > 31 ||
      !Number.isInteger(hpEv) || hpEv < 0 || hpEv > 252) {
    throw new RangeError('HP IV/EV values are invalid for ' + speciesName);
  }
  return Math.floor(((2 * species.baseStats.hp + hpIv + Math.floor(hpEv / 4)) * level) / 100) + level + 10;
}

/** Canonical Showdown species ID for matching source datasets and battle sets. */
export function getRadicalRedCanonicalSpeciesId(name: string): string | null {
  let candidate = SPECIES_ALIASES[name] ?? name;
  candidate = candidate
    .replace(/-Mega(?:-[XY])?$/i, '')
    .replace(/-Primal$/i, '')
    .replace(/-Eternamax$/i, '')
    .replace(/-Ultra$/i, '');
  if (/^Necrozma-/i.test(candidate)) candidate = 'Necrozma';
  if (/^Zygarde-(?:10|50|Complete|C)$/i.test(candidate)) candidate = 'Zygarde';
  if (/^Ursaluna-(?:BM|Bloodmoon)$/i.test(candidate)) candidate = 'Ursaluna';
  if (/^Darmanitan-GZ$/i.test(candidate) || /^Darmanitan-Galar-Zen$/i.test(candidate)) candidate = 'Darmanitan-Galar';
  if (/^Darmanitan-Z$/i.test(candidate)) candidate = 'Darmanitan';
  if (/^Rotom-/i.test(candidate)) candidate = 'Rotom';
  if (/^Arceus-/i.test(candidate)) candidate = 'Arceus';
  const species = getRadicalRedSpecies(name);
  return species?.exists ? species.id : normalizeSpeciesAlias(name);
}

/** Resolve printed cap-relative trainer levels without silently guessing. */
export function resolveRadicalRedOpponentLevel(
  levelRule: string | undefined,
  trainerLevelCap: number,
  explicitLevel?: number,
): number {
  if (explicitLevel !== undefined) {
    if (Number.isInteger(explicitLevel) && explicitLevel >= 1 && explicitLevel <= 999) return explicitLevel;
    throw new RangeError('Explicit trainer level is outside the supported range: ' + explicitLevel);
  }
  if (!Number.isInteger(trainerLevelCap) || trainerLevelCap < 1 || trainerLevelCap > 100) {
    throw new RangeError('A valid trainer level cap is required');
  }
  const rule = (levelRule ?? '').trim();
  if (/^player\s+max\s+level$/i.test(rule)) {
    throw new Error('Player Max Level requires the current party maximum level');
  }
  const relative = rule.match(/^(?:highest\s*lv|cap)(?:\s*([+-])\s*(\d+))?$/i);
  if (relative) {
    const offset = relative[2] ? Number(relative[2]) * (relative[1] === '-' ? -1 : 1) : 0;
    const level = trainerLevelCap + offset;
    if (!Number.isInteger(level) || level < 1 || level > 100) {
      throw new RangeError('Resolved trainer level is outside the supported range');
    }
    return level;
  }
  const exact = rule.match(/^(?:lv\.?\s*)?(\d+)$/i);
  if (exact) {
    const level = Number(exact[1]);
    if (level >= 1 && level <= 100) return level;
  }
  throw new Error('Unsupported or missing trainer level rule: ' + (rule || 'N/A'));
}

export type RadicalRedPlayerPokemonInput = {
  id: string;
  species: string;
  form?: string;
  level: number;
  nature: string;
  ability: string;
  heldItem?: string | null;
  ivs: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
  evs: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
  moves: Array<{ id: string; maxPp: number }>;
  currentPp?: Record<string, number>;
  battleState?: {
    hp: number;
    maxHp: number;
    status: string | null;
    statusState?: Record<string, unknown>;
    fainted: boolean;
    heldItem: string | null;
  }
};

/** Convert an explicit player profile and persistent PP state into a battle set. */
export function toRadicalRedPlayerSet(input: RadicalRedPlayerPokemonInput): RadicalRedShowdownPokemonSet {
  if (!input.id.trim()) throw new Error('Player Pokémon needs a stable roster ID');
  if (!Number.isInteger(input.level) || input.level < 1 || input.level > 100) {
    throw new RangeError('Player Pokémon level must be between 1 and 100');
  }
  const speciesName = input.form?.trim() || input.species;
  const species = getRadicalRedSpecies(speciesName);
  if (!species?.exists) throw new Error('Radical Red species data is unavailable: ' + speciesName);
  const nature = rrDex.natures.get(input.nature);
  if (!nature?.name) throw new Error('Radical Red nature data is unavailable: ' + input.nature);
  const abilityName = ABILITY_ALIASES[input.ability] ?? input.ability;
  const ability = rrDex.abilities.get(abilityName);
  if (!ability?.exists) throw new Error('Radical Red ability data is unavailable: ' + input.ability);

  // Hardcore Mode forces Minimal Grinding Mode ON: player battle stats are
  // always 31 IVs and 0 EVs, regardless of IV/EV values stored in the save.
  const ivs = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 };
  const evs = { ...ZERO_EVS };
  const ivValues = Object.values(ivs);
  const evValues = Object.values(evs);
  if (ivValues.length !== 6 || ivValues.some((value) => !Number.isInteger(value) || value < 0 || value > 31)) {
    throw new RangeError('Player IV spread is invalid: ' + speciesName);
  }
  if (evValues.length !== 6 || evValues.some((value) => !Number.isInteger(value) || value < 0 || value > 252) ||
      evValues.reduce((sum, value) => sum + value, 0) > 510) {
    throw new RangeError('Player EV spread is invalid: ' + speciesName);
  }
  if (!Array.isArray(input.moves) || input.moves.length > 4) {
    throw new Error('Player Pokémon can have at most four documented moves');
  }
  // A saved Pokémon can reach a battle with all equipped moves at zero PP.
  // In that state the game permits Struggle, so use it as a one-PP emergency
  // move rather than aborting the entire campaign simulation.
  const battleMoves = input.moves.length ? input.moves : [{ id: 'Struggle', maxPp: 1 }];
  const movePp = battleMoves.map((entry) => {
    if (!Number.isInteger(entry.maxPp) || entry.maxPp < 1) {
      throw new RangeError('Player move maximum PP must be a positive integer');
    }
    const candidate = entry.id.replace(/^HP\s+/i, 'Hidden Power ').replace(/^Pow-Up Punch$/i, 'Power-Up Punch');
    const move = rrDex.moves.get(candidate);
    if (!move?.exists) throw new Error('Radical Red move data is unavailable: ' + entry.id);
    const currentPp = input.currentPp?.[move.id] ?? input.currentPp?.[entry.id] ?? entry.maxPp;
    if (!Number.isInteger(currentPp) || currentPp < 0 || currentPp > entry.maxPp) {
      throw new RangeError('Player move current PP is invalid: ' + entry.id);
    }
    return { move: move.id, maxPp: entry.maxPp, currentPp };
  });
  const itemName = input.heldItem?.trim() ?? '';
  const item = itemName ? rrDex.items.get(itemName) : null;
  if (itemName && !item?.exists) throw new Error('Radical Red item data is unavailable: ' + itemName);

  return {
    name: input.id,
    species: species.name,
    level: input.level,
    nature: nature.name,
    ability: ability.name,
    item: item?.name ?? '',
    moves: movePp.map((entry) => rrDex.moves.get(entry.move).name),
    ivs,
    evs,
    movePp,
    battleState: input.battleState,
  };
}

/**
 * Convert one verified Hardcore trainer entry into a Showdown set.
 * Trainer IVs must come from the verified source record; they are not
 * defaulted. Hardcore trainer EVs default to zero, except Ghost Marowak's
 * documented 252 HP EVs. Player EVs remain explicit.
 */
export function toRadicalRedOpponentSet(
  input: RadicalRedOpponentPokemonInput,
  trainerLevelCap: number,
  trainerIndexId?: string,
  playerMaxLevel?: number,
): RadicalRedShowdownPokemonSet {
  const speciesName = input.species;
  const species = getRadicalRedSpecies(speciesName);
  if (!species?.exists) throw new Error('Radical Red species data is unavailable: ' + input.species);

  const level = /^player\s+max\s+level$/i.test(input.levelRule?.trim() ?? '')
    ? (Number.isInteger(playerMaxLevel) && playerMaxLevel! >= 1 && playerMaxLevel! <= 100
      ? playerMaxLevel!
      : (() => { throw new Error('Player Max Level requires a valid current party maximum level'); })())
    : resolveRadicalRedOpponentLevel(input.levelRule, trainerLevelCap, input.level);
  if (!input.ivs) throw new Error('Verified trainer IV spread is unavailable: ' + input.species);
  // Hardcore automatically uses Minimal Grinding Mode, but preserve the
  // exact trainer IVs: Hidden Power and Trick Room sets have documented
  // non-perfect IVs that materially affect type and Speed calculations.
  const ivs = { ...input.ivs };
  const ivValues = Object.values(ivs);
  if (ivValues.length !== 6 || ivValues.some((value) => !Number.isInteger(value) || value < 0 || value > 31)) {
    throw new RangeError('Trainer IV spread is invalid: ' + input.species);
  }
  const nature = rrDex.natures.get(input.nature);
  if (!nature?.name) throw new Error('Radical Red nature data is unavailable: ' + input.nature);

  const abilityParts = input.ability.split(/[;/]/).map((part) => part.replace(/\s*\([^)]*\)/g, '').trim()).filter(Boolean);
  const isFinalForm = /-(?:mega(?:-[xy])?|ultra)$/i.test(species.name);
  const rawAbilityName = isFinalForm ? (abilityParts.at(-1) ?? '') : (abilityParts[0] ?? '');
  const abilityName = ABILITY_ALIASES[rawAbilityName] ?? rawAbilityName;
  const ability = rrDex.abilities.get(abilityName);
  if (!abilityName || !ability?.exists) throw new Error('Radical Red ability data is unavailable: ' + input.ability);

  const rawItem = input.item?.trim() ?? '';
  const itemName = !rawItem || /^(?:none|no item)$/i.test(rawItem) ? '' : rawItem;
  const item = itemName ? rrDex.items.get(itemName) : null;
  if (itemName && !item?.exists) throw new Error('Radical Red item data is unavailable: ' + itemName);

  if (!Array.isArray(input.moves) || input.moves.length < 1 || input.moves.length > 4) {
    throw new Error('Trainer Pokémon must have one to four documented moves');
  }
  const moves = input.moves.map((rawMove) => {
    const candidate = rawMove.replace(/^HP\s+/i, 'Hidden Power ').replace(/^Pow-Up Punch$/i, 'Power-Up Punch');
    const move = rrDex.moves.get(candidate);
    if (!move?.exists) throw new Error('Radical Red move data is unavailable: ' + rawMove);
    return move.name;
  });

  // MGM disables trainer EV spreads in Hardcore. The Pokémon Tower
  // Ghost Marowak boss is the sole exception: 252 HP EVs.
  const isGhostMarowak = trainerIndexId === 'rr41-041' && /marowak/i.test(species.name);
  const evs = isGhostMarowak ? { ...ZERO_EVS, hp: 252 } : { ...ZERO_EVS };
  const evValues = Object.values(evs);
  if (evValues.length !== 6 || evValues.some((value) => !Number.isInteger(value) || value < 0 || value > 252) ||
      evValues.reduce((sum, value) => sum + value, 0) > 510) {
    throw new RangeError('Trainer EV spread is invalid: ' + input.species);
  }
  return {
    species: species.name,
    level,
    nature: nature.name,
    ability: ability.name,
    item: item?.name ?? '',
    moves,
    status: input.status && /burn/i.test(input.status) ? 'brn' : input.status ?? null,
    ivs: { ...ivs },
    evs,
  };
}

export type RrBattleFormat = Record<string, unknown> & {
  id: string;
  name: string;
  mod: 'gen9rr';
  gameType: 'singles' | 'doubles';
};
/** Apply source-listed permanent Hardcore field conditions before the first action. */
export function applyRadicalRedInitialFieldEffects(
  battle: any,
  effects: string[] = [],
): boolean {
  const field = battle?.field;
  if (!field) throw new Error('Radical Red battle field is unavailable');
  // Hardcore terrain cannot be removed by Defog, Steel Roller, Ice Spinner,
  // or Splintered Stormshards, even when it was not set by a boss field card.
  if (!field.teamCheckClearTerrainPatched && typeof field.clearTerrain === 'function') {
    field.clearTerrain = () => false;
    field.teamCheckClearTerrainPatched = true;
  }
  // Rapid Spin clears hazards but does not grant its usual Speed boost.
  // The same boost hook also enforces boss-side stat locks when present.
  battle.teamCheckStatsCannotBeReduced =
    effects.some((effect) => /stats? cannot be reduced/i.test(effect));
  if (!battle.teamCheckHardcoreBoostRulesPatched && typeof battle.boost === 'function') {
    const originalBoost = battle.boost.bind(battle);
    battle.boost = (boost: any, target: any, source: any, effect: any, ...rest: any[]) => {
      const adjusted = { ...boost };
      if (effect?.id === 'rapidspin' && adjusted.spe > 0) delete adjusted.spe;
      if (target?.side?.id === 'p2' && battle.teamCheckStatsCannotBeReduced) {
        for (const stat of Object.keys(adjusted)) {
          if (adjusted[stat] < 0) delete adjusted[stat];
        }
      }
      return originalBoost(adjusted, target, source, effect, ...rest);
    };
    battle.teamCheckHardcoreBoostRulesPatched = true;
  }
  // Hardcore makes weather and terrain set by the AI permanent, including
  // weather/terrain abilities that activate on later switch-ins.
  if (!field.teamCheckPermanentAiFieldPatched) {
    if (typeof field.setWeather === 'function') {
      const setWeather = field.setWeather.bind(field);
      field.setWeather = (...args: any[]) => {
        const result = setWeather(...args);
        if (args[1]?.side?.id === 'p2' && field.weatherState) field.weatherState.duration = 0;
        return result;
      };
    }
    if (typeof field.setTerrain === 'function') {
      const setTerrain = field.setTerrain.bind(field);
      field.setTerrain = (...args: any[]) => {
        const result = setTerrain(...args);
        if (args[1]?.side?.id === 'p2' && field.terrainState) field.terrainState.duration = 0;
        return result;
      };
    }
    field.teamCheckPermanentAiFieldPatched = true;
  }
  // Re-check every request: the first invocation can happen during team
  // preview, before the boss's weather/terrain ability has activated.
  const bossActive = battle.sides?.[1]?.active?.[0];
  const bossAbility = String(bossActive?.ability ?? '').toLowerCase();
  const weatherAbilities = new Set([
    'drought', 'drizzle', 'sandstream', 'snowwarning', 'orichalcumpulse',
    'desolateland', 'primordialsea', 'deltastream',
  ]);
  const terrainAbilities = new Set([
    'electricsurge', 'grassysurge', 'psychicsurge', 'mistysurge',
  ]);
  if (field.weatherState?.source?.side?.id === 'p2' || weatherAbilities.has(bossAbility)) {
    if (field.weatherState) field.weatherState.duration = 0;
  }
  if (field.terrainState?.source?.side?.id === 'p2' || terrainAbilities.has(bossAbility)) {
    if (field.terrainState) field.terrainState.duration = 0;
  }
  if (effects.some((effect) => /cannot\s+remove\s+hazards/i.test(effect)) &&
      !battle.teamCheckHazardRemovalBlocked) {
    const hazardIds = new Set(['stealthrock', 'spikes', 'toxicspikes', 'stickyweb', 'gmaxsteelsurge']);
    for (const side of battle.sides ?? []) {
      if (typeof side.removeSideCondition !== 'function') continue;
      const removeSideCondition = side.removeSideCondition.bind(side);
      side.removeSideCondition = (status: any, ...args: any[]) => {
        const id = typeof status === 'string' ? status.toLowerCase().replace(/[^a-z0-9]/g, '') : status?.id;
        return id && hazardIds.has(id) ? false : removeSideCondition(status, ...args);
      };
    }
    battle.teamCheckHazardRemovalBlocked = true;
  }
  const getCondition = (id: string) => battle.dex?.conditions?.get?.(id) ?? null;
  const noPlayerOmniCondition = getCondition('radicalrednoomniboostplayer');
  const noPlayerOmniId = noPlayerOmniCondition?.id ?? 'radicalrednoomniboostplayer';
  if (!field.pseudoWeather?.[noPlayerOmniId] &&
      !field.addPseudoWeather?.('radicalrednoomniboostplayer', null, noPlayerOmniCondition)) {
    throw new Error('Could not apply Hardcore player omni-boost restriction');
  }
  if (!effects.length) return true;
  // Team preview requests can arrive before either side has an active Pokémon.
  // Defer scripted field setup until the first actual active slot exists.
  const source = battle.sides?.[1]?.active?.[0] ?? battle.sides?.[0]?.active?.[0];
  if (!source) return false;
  const permanentWeather: Record<string, string> = {
    'permanent sandstorm': 'sandstorm',
    'permanent rain': 'raindance',
    'permanent sun': 'sunnyday',
    'permanent snow': 'snow',
    'permanent desolate land': 'desolateland',
    'permanent primordial sea': 'primordialsea',
  };
  const permanentTerrain: Record<string, string> = {
    'permanent electric terrain': 'electricterrain',
    'permanent grassy terrain': 'grassyterrain',
    'permanent psychic terrain': 'psychicterrain',
    'permanent misty terrain': 'mistyterrain',
  };
  for (const rawEffect of effects) {
    const effect = rawEffect.trim().toLowerCase();
    const weatherKey = Object.keys(permanentWeather).find((key) =>
      effect === key || effect.startsWith(key + ' +'),
    );
    const weather = weatherKey ? permanentWeather[weatherKey] : undefined;
    if (weather) {
      if (field.weather !== weather && !field.setWeather?.(weather, source, getCondition(weather))) {
        throw new Error('Could not apply Hardcore weather effect: ' + rawEffect);
      }
      if (field.weatherState) field.weatherState.duration = 0;
      if (effect.includes('serene grace')) {
        const sereneCondition = getCondition('radicalredserenegrace');
        const sereneId = sereneCondition?.id ?? 'radicalredserenegrace';
        if (!field.pseudoWeather?.[sereneId] &&
            !field.addPseudoWeather?.('radicalredserenegrace', source, sereneCondition)) {
          throw new Error('Could not apply Hardcore Rival Serene Grace field effect');
        }
        const state = field.pseudoWeather?.[sereneId];
        if (state) state.duration = 0;
      }
      continue;
    }
    const terrain = permanentTerrain[effect];
    if (terrain) {
      if (field.terrain !== terrain && !field.setTerrain?.(terrain, source, getCondition(terrain))) {
        throw new Error('Could not apply Hardcore terrain effect: ' + rawEffect);
      }
      if (field.terrainState) field.terrainState.duration = 0;
      field.teamCheckPermanentTerrain = true;
      continue;
    }
    if (effect === 'permanent trick room') {
      if (!field.pseudoWeather?.trickroom &&
          !field.addPseudoWeather?.('trickroom', source, getCondition('trickroom'))) {
        throw new Error('Could not apply Hardcore Trick Room');
      }
      const state = field.pseudoWeather?.trickroom;
      if (state) state.duration = 0;
      continue;
    }
    if (effect.startsWith('permanent magma storm')) {
      const magmaCondition = getCondition('radicalredpermanentmagmastorm');
      const magmaId = magmaCondition?.id ?? 'radicalredpermanentmagmastorm';
      if (!field.pseudoWeather?.[magmaId] &&
          !field.addPseudoWeather?.('radicalredpermanentmagmastorm', source, magmaCondition)) {
        throw new Error('Could not apply Hardcore Permanent Magma Storm');
      }
      const state = field.pseudoWeather?.[magmaId];
      if (state) state.duration = 0;
      continue;
    }
    if (effect.startsWith('permanent swamp')) {
      const swampCondition = getCondition('radicalredpermanentswamp');
      const swampId = swampCondition?.id ?? 'radicalredpermanentswamp';
      if (!field.pseudoWeather?.[swampId] &&
          !field.addPseudoWeather?.('radicalredpermanentswamp', source, swampCondition)) {
        throw new Error('Could not apply Hardcore Permanent Swamp');
      }
      const state = field.pseudoWeather?.[swampId];
      if (state) state.duration = 0;
      continue;
    }
    if (effect === 'permanent tailwind') {
      const bossSide = battle.sides?.[1];
      if (!bossSide?.sideConditions?.tailwind &&
          !bossSide?.addSideCondition?.('tailwind', source, getCondition('tailwind'))) {
        throw new Error('Could not apply Hardcore Tailwind');
      }
      const state = bossSide.sideConditions?.tailwind;
      if (state) state.duration = 0;
    }
    if (/tailwind is listed as a battle effect/i.test(effect)) {
      const bossSide = battle.sides?.[1];
      if (!bossSide?.sideConditions?.tailwind &&
          !bossSide?.addSideCondition?.('tailwind', source, getCondition('tailwind'))) {
        throw new Error('Could not apply Hardcore Tailwind battle effect');
      }
      // Unlike Permanent Tailwind, retain the ordinary Tailwind duration.
    }
  }
  const bossSide = battle.sides?.[1];
  const addBossPseudoWeather = (id: string) => {
    const condition = getCondition(id);
    const conditionId = condition?.id ?? id;
    if (!field.pseudoWeather?.[conditionId] &&
        !field.addPseudoWeather?.(id, source, condition)) {
      throw new Error('Could not apply Hardcore boss field effect: ' + id);
    }
    const state = field.pseudoWeather?.[conditionId];
    if (state) state.duration = 0;
  };
  if (effects.some((effect) => /omni[- ]boosted/i.test(effect))) {
    addBossPseudoWeather('radicalredomniboosted');
    for (const pokemon of bossSide?.active ?? []) {
      if (pokemon && !pokemon.teamCheckOmniBoostApplied) {
        pokemon.boostBy({ atk: 1, def: 1, spa: 1, spd: 1, spe: 1 });
        pokemon.teamCheckOmniBoostApplied = true;
      }
    }
  }
  if (effects.some((effect) => /stats? cannot be reduced/i.test(effect))) {
    addBossPseudoWeather('radicalredstatlock');

  }
  if (effects.some((effect) => /magnet rise/i.test(effect))) {
    addBossPseudoWeather('radicalredmagnetrise');
    for (const pokemon of bossSide?.active ?? []) {
      if (pokemon && !pokemon.volatiles?.magnetrise) {
        pokemon.addVolatile?.('magnetrise', pokemon, getCondition('magnetrise'));
        if (pokemon.volatiles?.magnetrise) pokemon.volatiles.magnetrise.duration = 0;
      }
    }
  }
  if (effects.some((effect) => /safeguard/i.test(effect))) {
    if (!bossSide?.sideConditions?.safeguard &&
        !bossSide?.addSideCondition?.('safeguard', source, getCondition('safeguard'))) {
      throw new Error('Could not apply Hardcore boss Safeguard');
    }
    if (bossSide.sideConditions?.safeguard) bossSide.sideConditions.safeguard.duration = 0;
  }
  if (effects.some((effect) => /super[- ]effective moves deal 33% less damage/i.test(effect))) {
    addBossPseudoWeather('radicalredbrockresistance');
  }
  if (effects.some((effect) => /have endure status if above 75%/i.test(effect))) {
    addBossPseudoWeather('radicalredchuckendure');
  }
  if (effects.some((effect) => /immune to fire type attacks/i.test(effect))) {
    addBossPseudoWeather('radicalredfireimmunity');
  }
  if (effects.some((effect) => /mewtwo mega evolves after fainting/i.test(effect)) &&
      !battle.teamCheckMewtwoRevivalApplied) {
    const mewtwo = (battle.sides?.[1]?.pokemon ?? []).find((pokemon: any) =>
      pokemon.species?.baseSpecies === 'Mewtwo' && /mega.?y/i.test(pokemon.species?.forme ?? pokemon.species?.name ?? ''),
    );
    if (mewtwo) {
      // The source sheet lists the post-revival Mega Y form. In battle it
      // starts as base Mewtwo with Unnerve, then returns as Mega Y after
      // the first otherwise-fatal hit.
      mewtwo.formeChange('Mewtwo', null, true);
      mewtwo.setAbility('unnerve', mewtwo, null, true);
      let revived = false;
      const originalBattleDamage = battle.damage.bind(battle);
      battle.damage = (damage: number, target: any, damageSource: any, effect: any) => {
        if (target === mewtwo && !revived && mewtwo.hp > 0 && damage >= mewtwo.hp) {
          const leaveAtOne = Math.max(0, mewtwo.hp - 1);
          const dealt = originalBattleDamage(leaveAtOne, target, damageSource, effect);
          if (dealt) {
            revived = true;
            mewtwo.formeChange('Mewtwo-MegaY', effect, true);
            mewtwo.setAbility('insomnia', mewtwo, effect, true);
            mewtwo.hp = mewtwo.maxhp;
            battle.add('-heal', mewtwo, mewtwo.getHealth(), '[from] ability: Mega Evolution');
          }
          return dealt;
        }
        return originalBattleDamage(damage, target, damageSource, effect);
      };
      battle.teamCheckMewtwoRevivalApplied = true;
    }
  }
  return true;
}


/**
 * Build a Radical Red 4.1 battle format from the Radical Red Showdown
 * custom-game format while forcing the pinned RR mod for all mechanics.
 */
export function getRadicalRedBattleFormat(gameType: 'singles' | 'doubles' = 'singles'): RrBattleFormat {
  const baseId = gameType === 'doubles' ? 'gen9doublescustomgame' : 'gen9customgame';
  const base = rrDex.formats.get(baseId);
  if (!base || !base.id) throw new Error('The base ' + gameType + ' custom-game format is unavailable');
  return {
    ...base,
    name: gameType === 'doubles' ? 'Radical Red 4.1 Doubles' : 'Radical Red 4.1 Singles',
    mod: 'gen9rr',
    gameType,
    // In-game trainer doubles use the full party rather than a four-Pokémon
    // online team-preview selection.
    ...(gameType === 'doubles' ? { teamLength: { validate: 6, battle: 6 } } : {}),
  } as RrBattleFormat;
}

/**
 * Create the real Showdown battle engine with Radical Red's custom Gen 9
 * species, moves, abilities, items, battle scripts and conditions.
 *
 * This is the mechanics engine only. Opponent decision logic and campaign
 * search are deliberately separate; do not report a campaign result until
 * those layers are connected and validated.
 */
export type RadicalRedBattlePokemonState = {
  id: string;
  species: string;
  level: number;
  hp: number;
  maxHp: number;
  status: string | null;
  statusState?: Record<string, unknown>;
  fainted: boolean;
  heldItem: string | null;
  moves: Array<{ id: string; pp: number; maxPp: number }>;
};

export type RadicalRedBattleOutcome = {
  winner: string | null;
  turns: number;
  score: number[];
  p1: string;
  p2: string;
  playerParty: RadicalRedBattlePokemonState[];
  opponentParty: RadicalRedBattlePokemonState[];
  /** Raw Showdown protocol events captured during this exact simulated battle. */
  battleLog: string[];
  /** Actual action choices returned by the player and trainer decision policies. */
  choiceLog: string[];
};

function readBattlePartyState(battle: any, sideIndex: number): RadicalRedBattlePokemonState[] {
  const party = battle?.sides?.[sideIndex]?.pokemon;
  if (!Array.isArray(party)) return [];
  return party.map((pokemon: any, index: number) => {
    const setName = pokemon?.set?.name || pokemon?.name || '';
    const species = pokemon?.set?.species || pokemon?.species?.name || 'N/A';
    const heldItemId = pokemon?.item || '';
    const heldItem = heldItemId
      ? (rrDex.items.get(heldItemId)?.name || heldItemId)
      : null;
    return {
      id: String(setName || `${species}-${index + 1}`),
      species,
      level: Number(pokemon?.level ?? pokemon?.set?.level ?? 1),
      hp: Number(pokemon?.hp ?? 0),
      maxHp: Number(pokemon?.maxhp ?? 0),
      status: pokemon?.status ? String(pokemon.status) : null,
      statusState: pokemon?.statusState ? { ...pokemon.statusState } : undefined,
      fainted: Boolean(pokemon?.fainted || pokemon?.hp <= 0),
      heldItem,
      moves: (pokemon?.moveSlots ?? []).map((slot: any) => ({
        id: String(slot.id),
        pp: Number(slot.pp ?? 0),
        maxPp: Number(slot.maxpp ?? 0),
      })),
    };
  });
}

function applyInitialOpponentBattleState(battle: any, opponentTeam: RadicalRedShowdownPokemonSet[]): void {
  const party = battle?.sides?.[1]?.pokemon;
  if (!Array.isArray(party)) return;
  for (let index = 0; index < opponentTeam.length; index += 1) {
    const status = opponentTeam[index]?.status;
    if (!status) continue;
    const pokemon = party[index];
    if (!pokemon || pokemon.status) continue;
    // Apply source-listed trainer status through the battle API so status
    // state and protocol effects are initialized. Some custom battle mods
    // reject setStatus during the initial request phase; retain the verified
    // major-status value as a fallback so the opening state is not lost.
    const applied = typeof pokemon.setStatus === 'function'
      ? pokemon.setStatus(status, pokemon)
      : false;
    if (!applied || pokemon.status !== status) pokemon.status = status;
  }
}

function applyInitialPlayerBattleState(battle: any, playerTeam: RadicalRedShowdownPokemonSet[]): void {
  const party = battle?.sides?.[0]?.pokemon;
  if (!Array.isArray(party)) return;
  for (let index = 0; index < playerTeam.length; index += 1) {
    const set = playerTeam[index];
    if (!set.movePp?.length && !set.battleState) continue;
    const pokemon = party.find((entry: any) =>
      set.name && (entry?.set?.name === set.name || entry?.name === set.name),
    ) ?? party[index];
    if (!pokemon) continue;
    if (set.battleState) {
      const state = set.battleState;
      if (Number.isFinite(state.maxHp) && state.maxHp > 0) pokemon.maxhp = state.maxHp;
      if (Number.isFinite(state.hp)) pokemon.hp = state.fainted ? 0 : Math.max(0, Math.min(state.hp, pokemon.maxhp));
      pokemon.fainted = pokemon.hp === 0;
      if (state.status && typeof pokemon.setStatus === 'function') pokemon.setStatus(state.status);
      if (state.statusState) pokemon.statusState = { ...pokemon.statusState, ...state.statusState };
      if (state.heldItem !== undefined) {
        const item = state.heldItem ? rrDex.items.get(state.heldItem) : null;
        if (typeof pokemon.setItem === 'function') pokemon.setItem(item?.id ?? '');
        else pokemon.item = item?.id ?? '';
      }
    }
    if (!pokemon.moveSlots) continue;
    for (const movePp of set.movePp ?? []) {
      const moveId = movePp.move.toLowerCase().replace(/[^a-z0-9]/g, '');
      const slot = pokemon.moveSlots.find((entry: any) => entry.id === moveId);
      if (!slot) continue;
      slot.maxpp = movePp.maxPp;
      slot.pp = Math.max(0, Math.min(movePp.currentPp ?? movePp.maxPp, movePp.maxPp));
    }
  }
}

export type RadicalRedBattleSide = 'p1' | 'p2';
export type RadicalRedChoicePolicy = (request: any, side: RadicalRedBattleSide, battle: any) => string | null;

/** Conservative legal-action fallback used only for engine smoke tests. */
function chooseFirstLegalBattleAction(request: any): string | null {
  if (request.wait) return null;
  if (request.teamPreview) {
    const count = Math.max(1, request.side?.pokemon?.length ?? 1);
    return 'team ' + Array.from({ length: count }, (_, index) => String(index + 1)).join('');
  }
  if (Array.isArray(request.forceSwitch)) {
    const party = request.side?.pokemon ?? [];
    const selected: number[] = [];
    return request.forceSwitch.map((mustSwitch: boolean) => {
      if (!mustSwitch) return 'pass';
      const slot = party.findIndex((pokemon: any, index: number) =>
        !pokemon.active &&
        !String(pokemon.condition ?? '').endsWith(' fnt') &&
        !selected.includes(index + 1),
      );
      if (slot < 0) return 'pass';
      selected.push(slot + 1);
      return 'switch ' + (slot + 1);
    }).join(', ');
  }
  if (Array.isArray(request.active)) {
    return request.active.map((active: any, index: number) => {
      if (!active) return 'pass';
      const moves = active.moves ?? [];
      const moveIndex = moves.findIndex((move: any) => !move.disabled);
      let choice = 'move ' + (moveIndex >= 0 ? moveIndex + 1 : 1);
      if (request.active.length > 1 && moveIndex >= 0 &&
          ['normal', 'any', 'adjacentFoe'].includes(moves[moveIndex].target)) {
        choice += ' ' + (index + 1);
      }
      if (active.canMegaEvo) choice += ' mega';
      else if (active.canUltraBurst) choice += ' ultra';
      return choice;
    }).join(', ');
  }
  return null;
}

/**
 * Calculate forced replacements independently for the player and tag partner.
 * Showdown models a tag side as one six-Pokémon party, but Team Check keeps the
 * two trainers' three-Pokémon rosters separate. A partner with no reserve must
 * receive a forced pass even when the other trainer still has healthy reserves.
 */
export function getTagBattleForcedSwitchCounts(active: any[], party: any[]): {
  forcedSwitchesLeft: number;
  forcedPassesLeft: number;
} {
  const pendingByOwner = new Map<boolean, number>();
  for (const pokemon of active ?? []) {
    if (!pokemon?.switchFlag) continue;
    const partnerOwned = String(pokemon?.set?.name ?? '').startsWith('partner-');
    pendingByOwner.set(partnerOwned, (pendingByOwner.get(partnerOwned) ?? 0) + 1);
  }

  let forcedSwitchesLeft = 0;
  let forcedPassesLeft = 0;
  for (const [partnerOwned, pending] of pendingByOwner) {
    const reserves = (party ?? []).filter((pokemon) =>
      !pokemon?.active &&
      !pokemon?.fainted &&
      Number(pokemon?.hp ?? 0) > 0 &&
      (String(pokemon?.set?.name ?? '').startsWith('partner-') === partnerOwned),
    ).length;
    const switches = Math.min(pending, reserves);
    forcedSwitchesLeft += switches;
    forcedPassesLeft += pending - switches;
  }
  return { forcedSwitchesLeft, forcedPassesLeft };
}

/**
 * Patch only sides that contain a tag partner. Showdown's normal clearChoice
 * counts all six allied reserves together; recompute its switch/pass allowance
 * by trainer ownership immediately after that normal reset.
 */
export function applyTagBattleOwnedSwitchRules(battle: any): void {
  for (const side of battle?.sides ?? []) {
    if (!Array.isArray(side?.pokemon) ||
        !side.pokemon.some((pokemon: any) => String(pokemon?.set?.name ?? '').startsWith('partner-')) ||
        side.teamCheckOwnedSwitchRulesApplied) continue;

    const clearChoice = side.clearChoice.bind(side);
    side.clearChoice = () => {
      clearChoice();
      const counts = getTagBattleForcedSwitchCounts(side.active ?? [], side.pokemon);
      side.choice.forcedSwitchesLeft = counts.forcedSwitchesLeft;
      side.choice.forcedPassesLeft = counts.forcedPassesLeft;
    };
    side.teamCheckOwnedSwitchRulesApplied = true;
  }
}

/**
 * Execute a full battle using the Radical Red mechanics engine.
 * A caller may inject decision policies for each side. The default policy
 * merely picks the first legal action and is not the Radical Red trainer AI.
 */
export async function simulateRadicalRedBattle(
  playerTeam: RadicalRedShowdownPokemonSet[],
  opponentTeam: RadicalRedShowdownPokemonSet[],
  options: {
    gameType?: 'singles' | 'doubles';
    seed?: string | number[];
    choosePlayerAction?: RadicalRedChoicePolicy;
    chooseOpponentAction?: RadicalRedChoicePolicy;
    maxRequests?: number;
    timeoutMs?: number;
    /** Skip retaining verbose protocol/choice logs when only the battle result is needed. */
    captureLog?: boolean;
    battleEffects?: string[];
  } = {},
): Promise<RadicalRedBattleOutcome> {
  if (!playerTeam.length || !opponentTeam.length) throw new Error('Both battle teams must contain at least one Pokémon');
  const { stream, format } = createRadicalRedBattleStream(options.gameType ?? 'singles', false);
  const maxRequests = options.maxRequests ?? 2000;
  const timeoutMs = options.timeoutMs ?? 30000;
  const captureLog = options.captureLog !== false;
  let requestCount = 0;
  let lastStreamEvent = 'waiting for battle stream';
  let lastRequestSide = 'none';
  let lastSideUpdate = 'none';
  const lastChoiceBySide: Record<string, string> = { p1: 'none', p2: 'none' };
  const lastRequestBySide: Record<string, string> = { p1: 'none', p2: 'none' };
  const battleLog: string[] = [];
  const choiceLog: string[] = [];
  let timeout: ReturnType<typeof setTimeout> | undefined;

  let playerPpApplied = false;
  let opponentStatusApplied = false;
  const resultTask = (async () => {
    for await (const chunk of stream) {
      const firstLineEnd = chunk.indexOf('\n');
      if (firstLineEnd < 0) continue;
      const type = chunk.slice(0, firstLineEnd);
      lastStreamEvent = type;
      const data = chunk.slice(firstLineEnd + 1);

      if (type === 'error') throw new Error('Battle engine rejected the battle setup: ' + data.trim());
      if (type === 'end') {
        const result = JSON.parse(data) as Omit<RadicalRedBattleOutcome, 'playerParty' | 'opponentParty'>;
        return {
          ...result,
          playerParty: readBattlePartyState(stream.battle, 0),
          opponentParty: readBattlePartyState(stream.battle, 1),
          battleLog: captureLog ? [...battleLog] : [],
          choiceLog: captureLog ? [...choiceLog] : [],
        };
      }
      if (type === 'update') {
        if (captureLog) battleLog.push(...data.split('\n').filter((line) => line.startsWith('|')));
        continue;
      }
      if (type !== 'sideupdate') continue;

      const sideLineEnd = data.indexOf('\n');
      if (sideLineEnd < 0) continue;
      const side = data.slice(0, sideLineEnd) as RadicalRedBattleSide;
      lastRequestSide = side;
      lastSideUpdate = data.slice(sideLineEnd + 1).slice(0, 1200);
      if (lastSideUpdate.includes('|error|')) throw new Error('Battle side error (' + side + '): ' + lastSideUpdate + ' | lastChoice=' + lastChoiceBySide[side] + ' | lastRequest=' + lastRequestBySide[side]);
      if (side !== 'p1' && side !== 'p2') continue;
      const requestLine = data.slice(sideLineEnd + 1).split('\n').find((line) => line.startsWith('|request|'));
      if (!requestLine) continue;

      if (!playerPpApplied) {
        applyInitialPlayerBattleState(stream.battle, playerTeam);
        playerPpApplied = true;
      }
      if (!opponentStatusApplied) {
        applyInitialOpponentBattleState(stream.battle, opponentTeam);
        opponentStatusApplied = true;
      }
      requestCount += 1;
      if (requestCount > maxRequests) {
        await stream.write('>forcetie\n');
        continue;
      }
      const request = JSON.parse(requestLine.slice('|request|'.length));
      const battleContext = stream.battle as any;
      if (!battleContext.teamCheckInitialFieldEffectsApplied) {
        battleContext.teamCheckInitialFieldEffectsApplied =
          applyRadicalRedInitialFieldEffects(battleContext, options.battleEffects ?? []);
      }
      // Team Check campaign battles use Hardcore + Set. Forced replacements are
      // selected automatically; no Shift-style free switch is offered after a KO.
      battleContext.teamCheckHardcore = true;
      applyTagBattleOwnedSwitchRules(battleContext);
      battleContext.teamCheckBattleStyle = 'set';
      battleContext.teamCheckPendingPlayerChoice = side === 'p1' ? null : lastChoiceBySide.p1;
      if (side === 'p1') battleContext.teamCheckPendingPlayerSwitchWasForced = Array.isArray(request.forceSwitch);
      const policy = side === 'p1' ? options.choosePlayerAction : options.chooseOpponentAction;
      const playerActiveBeforeChoice = side === 'p1' && !Array.isArray(request.forceSwitch)
        ? [...(battleContext.sides?.[0]?.active ?? [])]
        : null;
      const choice = policy ? policy(request, side, stream.battle) : chooseFirstLegalBattleAction(request);
      if (side === 'p1') {
        const hasVoluntarySwitch = String(choice ?? '').split(',').some((part) => /^\s*switch\s+\d+/i.test(part));
        battleContext.teamCheckPreSwitchTargets = hasVoluntarySwitch ? playerActiveBeforeChoice : null;
      }
      if (side === 'p2') {
        battleContext.teamCheckPendingPlayerChoice = null;
        battleContext.teamCheckPendingPlayerSwitchWasForced = false;
        battleContext.teamCheckPreSwitchTargets = null;
      }
      lastChoiceBySide[side] = String(choice);
      lastRequestBySide[side] = captureLog ? JSON.stringify(request).slice(0, 5000) : '[request details omitted for outcome-only trial]';
      if (choice && captureLog) choiceLog.push(side + ': ' + choice);
      if (choice) await stream.write(`>${side} ${choice}\n`);
    }
    throw new Error('Radical Red battle stream ended without a result');
  })();

  const timeoutTask = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      stream.destroy();
      reject(new Error('Radical Red battle exceeded the ' + timeoutMs + 'ms simulation timeout (requests=' + requestCount + ', lastEvent=' + lastStreamEvent + ', lastSide=' + lastRequestSide + ', lastSideUpdate=' + lastSideUpdate + ')'));
    }, timeoutMs);
  });
  const executionTask = (async () => {
    // Pass the resolved format object, not only its base format ID. The custom
    // Radical Red Dex is supplied to BattleStream, and the format object keeps
    // the gen9rr mod attached when the battle is constructed.
    await stream.write('>start ' + JSON.stringify({ format, seed: options.seed }) + '\n');
    const playerSets = playerTeam.map(({ movePp: _movePp, battleState: _battleState, status: _status, ...set }) => set);
    const opponentSets = opponentTeam.map(({ movePp: _movePp, battleState: _battleState, status: _status, ...set }) => set);
    await stream.write('>player p1 ' + JSON.stringify({ name: 'Team Check Player', team: playerSets }) + '\n');
    await stream.write('>player p2 ' + JSON.stringify({ name: 'Team Check Opponent', team: opponentSets }) + '\n');
    return await resultTask;
  })();
  try {
    return await Promise.race([executionTask, timeoutTask]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export function createRadicalRedBattleStream(gameType: 'singles' | 'doubles' = 'singles', keepAlive = true): {
  stream: InstanceType<typeof BattleStreams.BattleStream>;
  format: RrBattleFormat;
  upstreamCommit: string;
} {
  const format = getRadicalRedBattleFormat(gameType);
  const stream = new BattleStreams.BattleStream({ keepAlive }, rrDex as any);
  return { stream, format, upstreamCommit: RR_SHOWDOWN_UPSTREAM_COMMIT };
}
