import itemLocationData from '@/data/radical-red-items.json';
import heldItemData from '@/data/held-items.json';
import encounterLocationData from '@/data/encounter-locations.json';

type ItemLocationData = {
  overworld: Array<{ area: string; items: Array<{ name: string; location: string }> }>;
};
type HeldItemData = { records: Array<{ speciesId: number; speciesName: string; itemName: string }> };
type EncounterLocationData = { records: Array<{ originalSpeciesId: number; areaName: string; kind: string; method: string; timeOfDay?: string }> };

const normalize = (value: string) => value.toLowerCase().replace(/\s*\[[^\]]*\]/g, '').replace(/[^a-z0-9]/g, '');
const aliases: Record<string, string> = { dreammist: 'dreampatch' };
const canonical = (value: string) => aliases[normalize(value)] ?? normalize(value);

const sourceAreas = new Map<string, Set<string>>();
const addSourceArea = (key: string, area: string) => {
  const areas = sourceAreas.get(key) ?? new Set<string>();
  areas.add(area);
  sourceAreas.set(key, areas);
};

const overworldSources = new Map<string, string[]>();
for (const area of (itemLocationData as ItemLocationData).overworld) {
  for (const item of area.items) {
    const key = canonical(item.name);
    if (!key) continue;
    const label = item.location ? area.area + ' — ' + item.location : area.area;
    addSourceArea(key, area.area);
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
  if (!key) continue;
  for (const encounter of encountersBySpecies.get(held.speciesId) ?? []) {
    addSourceArea(key, encounter.areaName);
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
export function getTeamCheckCollectibleHeldItemInventory(trainerOrder = 0, reachedLocations: string[] = []): Record<string, number> {
  // These are fixed pickup/encounter sources, but a future source must not be
  // treated as available at an earlier campaign checkpoint. Life Orb's
  // documented pickup is only reachable after the Koga battle (order 55).
  const firstAvailableOrder: Record<string, number> = {
    focussash: 52,
    lifeorb: 82,
    choicespecs: 92,
  };
  const normalizeArea = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  const reached = reachedLocations.map(normalizeArea);
  return Object.fromEntries(
    [...collectibleHeldItemKeys]
      .filter((key) => trainerOrder >= (firstAvailableOrder[key] ?? 0))
      .filter((key) => reached.some((location) => [...(sourceAreas.get(key) ?? [])].some((area) => {
        const source = normalizeArea(area);
        if (location === source) return true;
        // Route 1 must never match Route 10, while Route 21 may match a
        // named sub-area such as Route 21 North.
        const sourceRoute = source.match(/^route(\d+)/);
        const reachedRoute = location.match(/^route(\d+)/);
        if (sourceRoute || reachedRoute) {
          return Boolean(sourceRoute && reachedRoute &&
            sourceRoute[1] === reachedRoute[1] && location.startsWith(source));
        }
        return location.startsWith(source);
      })))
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
