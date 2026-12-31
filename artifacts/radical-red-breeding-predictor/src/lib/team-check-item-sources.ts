import itemLocationData from '@/data/radical-red-items.json';
import heldItemData from '@/data/held-items.json';
import encounterLocationData from '@/data/encounter-locations.json';
import trainerIndexData from '@/data/rr41-hardcore-trainer-index.json';
import { rr41HardcoreTrainerIndex } from './team-check-data';

type ItemLocationData = {
  overworld: Array<{ area: string; items: Array<{ name: string; location: string }> }>;
};
type HeldItemData = { records: Array<{ speciesId: number; speciesName: string; itemName: string }> };
type EncounterLocationData = { records: Array<{ originalSpeciesId: number; areaName: string; kind: string; method: string; timeOfDay?: string }> };

const normalize = (value: string) => value.toLowerCase().replace(/\s*\[[^\]]*\]/g, '').replace(/[^a-z0-9]/g, '');
const aliases: Record<string, string> = { dreammist: 'dreampatch' };
const canonical = (value: string) => aliases[normalize(value)] ?? normalize(value);

const HARDCORE_UNOBTAINABLE_ITEM_KEYS = new Set([
  'weaknesspolicy', 'throatspray', 'airballoon', 'lightclay',
  'heatrock', 'damprock', 'smoothrock', 'icyrock', 'ejectbutton', 'boosterenergy',
]);

type FieldMoveName = 'Cut' | 'Surf' | 'Rock Smash' | 'Strength';
const overworldSourceRequirements = new Map<string, Array<{ area: string; location: string; requiredFieldMoveOptions: FieldMoveName[][] }>>();
const wildSourceAreas = new Map<string, Set<string>>();
const normalizeArea = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Earliest campaign order at which a documented source area is reached.
 * Unmatched areas are intentionally unavailable to the historical simulator:
 * the current save's reached-location list can include places visited after
 * an earlier simulated battle.
 */
const earliestTrainerOrderForArea = new Map<string, number>();
for (const trainer of rr41HardcoreTrainerIndex.trainers) {
  const key = normalizeArea(trainer.location);
  if (!key) continue;
  const previous = earliestTrainerOrderForArea.get(key);
  if (previous === undefined || trainer.order < previous) {
    earliestTrainerOrderForArea.set(key, trainer.order);
  }
}
function getSourceAreaUnlockOrder(area: string): number {
  const key = normalizeArea(area);
  const exact = earliestTrainerOrderForArea.get(key);
  if (exact !== undefined) return exact;
  const matches = [...earliestTrainerOrderForArea.entries()]
    .filter(([location]) => location.includes(key) || key.includes(location))
    .map(([, order]) => order);
  return matches.length ? Math.min(...matches) : Number.POSITIVE_INFINITY;
}
const requiredFieldMoveOptionsForLocation = (location: string): FieldMoveName[][] => {
  const normalized = location.toLowerCase();
  // The source explicitly allows either move for this pickup.
  if (/rock smash hm or surf hm required/.test(normalized)) return [['Rock Smash', 'Surf']];
  const required: FieldMoveName[][] = [];
  if (/\bcut hm\b/i.test(location) && !/viridian city or cut hm required/i.test(normalized)) required.push(['Cut']);
  if (/\bsurf hm\b/i.test(location)) required.push(['Surf']);
  if (/\brock smash hm\b/i.test(location)) required.push(['Rock Smash']);
  if (/\bstrength hm\b/i.test(location)) required.push(['Strength']);
  return required;
};

const overworldSources = new Map<string, string[]>();
for (const area of (itemLocationData as ItemLocationData).overworld) {
  for (const item of area.items) {
    const key = canonical(item.name);
    if (!key || HARDCORE_UNOBTAINABLE_ITEM_KEYS.has(key)) continue;
    if (/default mode(?:s)? only|default modes/i.test(item.location ?? '')) continue;
    const label = item.location ? area.area + ' — ' + item.location : area.area;
    const requirements = overworldSourceRequirements.get(key) ?? [];
    requirements.push({ area: area.area, location: item.location ?? '', requiredFieldMoveOptions: requiredFieldMoveOptionsForLocation(item.location ?? '') });
    overworldSourceRequirements.set(key, requirements);
    const sources = overworldSources.get(key) ?? [];
    if (!sources.includes(label)) sources.push(label);
    overworldSources.set(key, sources);
  }
}

const wildSources = new Map<string, string[]>();
const encountersBySpecies = new Map<number, Array<{ areaName: string; method: string; timeOfDay?: string }>>();
for (const record of (encounterLocationData as EncounterLocationData).records) {
  if (record.kind !== 'wild') continue;
  const sources = encountersBySpecies.get(record.originalSpeciesId) ?? [];
  sources.push(record);
  encountersBySpecies.set(record.originalSpeciesId, sources);
}
for (const held of (heldItemData as HeldItemData).records) {
  const key = canonical(held.itemName);
  if (!key || HARDCORE_UNOBTAINABLE_ITEM_KEYS.has(key)) continue;
  for (const encounter of encountersBySpecies.get(held.speciesId) ?? []) {
    const wildAreas = wildSourceAreas.get(key) ?? new Set<string>();
    wildAreas.add(encounter.areaName);
    wildSourceAreas.set(key, wildAreas);
    const label = 'Wild-held by ' + held.speciesName + ' — ' + encounter.areaName +
      (encounter.timeOfDay ? ' (' + encounter.timeOfDay + ')' : '') +
      (encounter.method ? ' · ' + encounter.method : '');
    const sources = wildSources.get(key) ?? [];
    if (!sources.includes(label)) sources.push(label);
    wildSources.set(key, sources);
  }
}

const collectibleHeldItemKeys = new Set<string>();
for (const area of (itemLocationData as ItemLocationData).overworld) {
  for (const item of area.items) {
    const key = canonical(item.name);
    if (key) collectibleHeldItemKeys.add(key);
  }
}
for (const held of (heldItemData as HeldItemData).records) {
  const key = canonical(held.itemName);
  if (key && (wildSources.get(key)?.length ?? 0) > 0) collectibleHeldItemKeys.add(key);
}

type IndexedTrainer = { id: string; order: number; name: string; location: string; optional: boolean };
const indexedTrainers = (trainerIndexData as { trainers: IndexedTrainer[] }).trainers;

// Positions checked against the RR 4.1 ROM: these lie past Brendan's trigger,
// although their descriptions do not say so.
const PICKUP_TRAINER_OVERRIDES: Array<{ area: string; location: string; trainerId: string }> = [
  { area: 'Viridian Forest', location: 'top right area', trainerId: 'rr41-002' },
  { area: 'Viridian Forest', location: 'near northern exit', trainerId: 'rr41-002' },
];

/** Trainers an item description says must be beaten first. */
export function getTeamCheckPickupTrainerIds(area: string, location: string): string[] {
  const text = location.replace(/\s+/g, ' ');
  const found = new Set(PICKUP_TRAINER_OVERRIDES
    .filter((entry) => entry.area === area && text.includes(entry.location))
    .map((entry) => entry.trainerId));
  const shortName = (name: string) => name.replace(/ \(Rematch\)$/, '').split(' ').pop()!;
  for (const name of new Set(indexedTrainers.map((trainer) => shortName(trainer.name)))) {
    const named = new RegExp(
      '(?:\\bfrom (?:lt\\. |lass |black belt |dumbass |your )?|\\bafter (?:you )?(?:defeating|defeat|beating) |\\bfurther than where )' +
      name + '\\b', 'i');
    if (!named.test(text)) continue;
    const rematch = /rematch/i.test(text);
    const candidates = indexedTrainers.filter((trainer) => shortName(trainer.name) === name);
    const sameKind = candidates.filter((trainer) => /\(Rematch\)$/.test(trainer.name) === rematch);
    const pool = sameKind.length ? sameKind : candidates;
    // Prefer the trainer at a place the text names, then the one in this area.
    const match = pool.find((trainer) => normalize(text).includes(normalize(trainer.location))) ??
      pool.find((trainer) => normalize(trainer.location) === normalize(area)) ??
      pool.find((trainer) => !trainer.optional) ?? pool[0]!;
    found.add(match.id);
  }
  return [...found];
}

// Trainer locations that the item data lists under another area name.
const trainerAreaAliases: Record<string, string> = {
  nuggetbridge: 'route24', vermillioncity: 'vermilioncity', gamecorner: 'celadoncity',
  pokemontower: 'pokmontower', pokemonmansion: 'pokmonmansion', pokemonmansion4f: 'pokmonmansion',
  route12: 'route12upperarea',
};

/** Required trainers that stand between the player and the rest of each area. */
function buildAreaGates(): Array<{ area: string; trainerIds: Array<{ id: string; order: number }> }> {
  const areas = (itemLocationData as ItemLocationData).overworld
    .map((entry) => entry.area)
    .filter((area) => !/post-game/i.test(area));
  const byArea = areas.map((area) => (trainerIndexData as {
    trainers: Array<{ id: string; order: number; location: string; optional: boolean }>;
  }).trainers.filter((trainer) => {
    const key = normalize(trainer.location);
    // A town or city can be explored before its trainers are beaten.
    return !trainer.optional && !/ (city|town)$/i.test(area) &&
      (trainerAreaAliases[key] ?? key) === normalize(area);
  }));
  return areas.map((area, index) => {
    const laterOrders = byArea.slice(index + 1).flat().map((trainer) => trainer.order);
    const firstLater = laterOrders.length ? Math.min(...laterOrders) : Infinity;
    // Trainers met on a return visit (the late Route 22 rival) do not gate the first one.
    return { area, trainerIds: byArea[index]!.filter((trainer) => trainer.order < firstLater) };
  });
}

/**
 * Areas whose pickups the player can have by a given battle: walk the game in
 * order and stop at the first area with a required trainer still unbeaten.
 * Battles before the simulated one count as won, as do checked-off victories.
 */
export function getTeamCheckPassedAreas(
  trainerOrder: number,
  trainerVictories: Record<string, boolean> = {},
): string[] {
  const passed: string[] = [];
  for (const gate of buildAreaGates()) {
    if (gate.trainerIds.some((trainer) => trainer.order >= trainerOrder && !trainerVictories[trainer.id])) break;
    passed.push(gate.area);
  }
  return passed;
}

/**
 * Return one planned copy of each item with a documented overworld or wild-held
 * acquisition source. This is a collectible pool, not save-owned inventory;
 * the battle engine filters out entries that are not legal held items.
 */
export function getTeamCheckCollectibleHeldItemInventory(
  trainerOrder = 0,
  reachedLocations: string[] = [],
  availableFieldMoves: string[] = [],
  pickupAreas: string[] = reachedLocations,
  trainerVictories: Record<string, boolean> = {},
): Record<string, number> {
  const firstAvailableOrder: Record<string, number> = {
    focussash: 52,
    lifeorb: 82,
    choicespecs: 92,
    electricseed: 28,
    mistyseed: 53,
    psychicseed: 82,
  };
  // Required trainers before this battle count as beaten; optional ones must be checked off.
  const beaten = (id: string) => Boolean(trainerVictories[id]) || indexedTrainers.some(
    (trainer) => trainer.id === id && !trainer.optional && trainer.order < trainerOrder);
  const reached = reachedLocations.map(normalizeArea);
  const fieldMoves = new Set(availableFieldMoves.map(normalizeArea));
  const pickups = pickupAreas.map(normalizeArea);
  const areaReached = (area: string, locations = reached) => {
    const source = normalizeArea(area);
    return locations.some((location) => {
      if (location === source) return true;
      const sourceRoute = source.match(/^route(\d+)/);
      const reachedRoute = location.match(/^route(\d+)/);
      if (sourceRoute || reachedRoute) {
        return Boolean(sourceRoute && reachedRoute &&
          sourceRoute[1] === reachedRoute[1] && location.startsWith(source));
      }
      return location.startsWith(source);
    });
  };
  return Object.fromEntries(
    [...collectibleHeldItemKeys]
      .filter((key) => trainerOrder >= (firstAvailableOrder[key] ?? 0))
      .filter((key) => {
        const overworldAvailable = (overworldSourceRequirements.get(key) ?? []).some((source) =>
          trainerOrder >= getSourceAreaUnlockOrder(source.area) &&
          areaReached(source.area, pickups) &&
          getTeamCheckPickupTrainerIds(source.area, source.location).every(beaten) &&
          source.requiredFieldMoveOptions.every((options) => options.some((move) => fieldMoves.has(normalizeArea(move)))),
        );
        const wildAvailable = [...(wildSourceAreas.get(key) ?? [])].some((area) =>
          trainerOrder >= getSourceAreaUnlockOrder(area) && areaReached(area),
        );
        return overworldAvailable || wildAvailable;
      })
      .map((key) => [key, 1]),
  );
}

/**
 * Explain where an item can be collected in the current Radical Red data set.
 * Save inventory remains the ownership source; these are acquisition leads,
 * not claims that the item has already been collected.
 */
export function getTeamCheckItemAcquisitionSources(itemKey: string, limit = 3): string[] {
  const key = canonical(itemKey);
  if (HARDCORE_UNOBTAINABLE_ITEM_KEYS.has(key)) return [];
  const sources = [...(overworldSources.get(key) ?? []), ...(wildSources.get(key) ?? [])];
  return [...new Set(sources)].slice(0, Math.max(0, limit));
}


/** Hardcore MGM stat checks use species base stats, not EVs or calculated stats. */
export type TeamCheckMgmRequirementStat = 'atk' | 'spe' | 'def' | 'spa';
export const TEAM_CHECK_MGM_STAT_ITEM_REQUIREMENTS: Record<string, TeamCheckMgmRequirementStat> = {
  focussash: 'atk',
  galladite: 'atk',
  lifeorb: 'spe',
  toxtricitite: 'spe',
  assaultvest: 'def',
  steelixite: 'def',
  choicespecs: 'spa',
  charizarditex: 'spa',
  charizarditey: 'spa',
};

export function getTeamCheckMgmStatEligibleHeldItems(
  livingPokemonBaseStats: Array<Partial<Record<TeamCheckMgmRequirementStat, number>>>,
): Set<string> {
  const eligible = new Set<string>();
  for (const [itemKey, stat] of Object.entries(TEAM_CHECK_MGM_STAT_ITEM_REQUIREMENTS)) {
    if (livingPokemonBaseStats.some((stats) => Number(stats[stat] ?? 0) >= 125)) {
      eligible.add(itemKey);
    }
  }
  return eligible;
}
