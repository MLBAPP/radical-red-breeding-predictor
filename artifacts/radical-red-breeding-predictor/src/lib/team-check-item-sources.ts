import itemLocationData from '@/data/radical-red-items.json';
import heldItemData from '@/data/held-items.json';
import encounterLocationData from '@/data/encounter-locations.json';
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
const overworldSourceRequirements = new Map<string, Array<{ area: string; requiredFieldMoveOptions: FieldMoveName[][] }>>();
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
    requirements.push({ area: area.area, requiredFieldMoveOptions: requiredFieldMoveOptionsForLocation(item.location ?? '') });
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

/**
 * Return one planned copy of each item with a documented overworld or wild-held
 * acquisition source. This is a collectible pool, not save-owned inventory;
 * the battle engine filters out entries that are not legal held items.
 */
export function getTeamCheckCollectibleHeldItemInventory(
  trainerOrder = 0,
  reachedLocations: string[] = [],
  availableFieldMoves: string[] = [],
): Record<string, number> {
  const firstAvailableOrder: Record<string, number> = {
    focussash: 52,
    lifeorb: 82,
    choicespecs: 92,
    electricseed: 28,
    mistyseed: 53,
    psychicseed: 82,
  };
  const reached = reachedLocations.map(normalizeArea);
  const fieldMoves = new Set(availableFieldMoves.map(normalizeArea));
  const areaReached = (area: string) => {
    const source = normalizeArea(area);
    return reached.some((location) => {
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
      .filter((key) => {
        const sourceOrders = [
          ...(overworldSourceRequirements.get(key) ?? []).map((source) => getSourceAreaUnlockOrder(source.area)),
          ...[...(wildSourceAreas.get(key) ?? new Set<string>())].map(getSourceAreaUnlockOrder),
        ];
        const earliestSourceOrder = sourceOrders.length ? Math.min(...sourceOrders) : Number.POSITIVE_INFINITY;
        return trainerOrder >= Math.max(firstAvailableOrder[key] ?? 0, earliestSourceOrder);
      })
      .filter((key) => {
        const overworldAvailable = (overworldSourceRequirements.get(key) ?? []).some((source) =>
          areaReached(source.area) &&
          source.requiredFieldMoveOptions.every((options) => options.some((move) => fieldMoves.has(normalizeArea(move)))),
        );
        const wildAvailable = [...(wildSourceAreas.get(key) ?? [])].some(areaReached);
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
