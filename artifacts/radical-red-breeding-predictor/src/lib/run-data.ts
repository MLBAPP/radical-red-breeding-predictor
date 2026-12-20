import encounterData from '@/data/encounter-locations.json';
import heldItemData from '@/data/held-items.json';
import shardData from '@/data/mansion-shards.json';
import speciesData from '@/data/species.json';
import evolutionData from '@/data/evolutions.json';
import baseExpData from '@/data/radical-red-41-base-exp-v2.json';
import wildEncounterLevelData from '@/data/rr-wild-encounter-levels.json';
import {
  canBreedWithDitto,
  mapSpeciesFromRandomizerPool,
  predictDayCareEgg,
  type SpeciesPool,
  type SpeciesRecord,
} from '@/lib/breeding-engine';

export type EncounterSourceRecord = {
  originalSpeciesId: number;
  areaId: number;
  areaName: string;
  bucket: string;
  kind: string;
  method: string;
  timeOfDay?: 'Day' | 'Night';
  raidStars?: number | null;
  displayName?: string;
};

export type RunLocation = EncounterSourceRecord & {
  actualSpeciesId: number;
  originalSpeciesIds: number[];
};

export type HeldItemRecord = {
  speciesId: number;
  speciesName: string;
  itemId: number;
  itemName: string;
  slot: number;
};

export type ShardPoolEntry = {
  position: number;
  listedName: string;
  speciesId: number;
};

export type ShardPool = {
  color: 'green' | 'blue' | 'red';
  label: string;
  entries: ShardPoolEntry[];
};

export type ObservedPikachuFormOutcome = {
  form: string;
  result: string;
};

export const species = speciesData as SpeciesRecord[];

const baseExpById = (baseExpData as { baseExpByInternalId: Record<string, number> }).baseExpByInternalId;

type WildLevelSlot = [number, number, number];
type WildLevelMethod = { rate: number; slots: WildLevelSlot[] };
type WildLevelMap = { group: number; map: number; name: string; methods: Record<string, WildLevelMethod> };
type WildLevelData = { day: WildLevelMap[]; night: WildLevelMap[]; other: WildLevelMap[] };
type WildMethodSelection = { methodName?: string; slotStart?: number; slotEnd?: number };
function resolveWildMethodFilter(methodFilter?: string): WildMethodSelection {
  if (!methodFilter) return {};
  if (methodFilter === 'Surfing') return { methodName: 'water' };
  if (methodFilter === 'Rock Smash') return { methodName: 'rock' };
  if (methodFilter === 'Fishing · Old Rod') return { methodName: 'fish', slotStart: 0, slotEnd: 1 };
  if (methodFilter === 'Fishing · Good Rod') return { methodName: 'fish', slotStart: 2, slotEnd: 4 };
  if (methodFilter === 'Fishing · Super Rod') return { methodName: 'fish', slotStart: 5, slotEnd: 9 };
  return { methodName: methodFilter };
}

const wildLevelTables = wildEncounterLevelData as unknown as WildLevelData;

export type BestWildExp = { speciesId: number; level: number; baseExp: number; score: number };

/**
 * Ranks randomized wild encounters independently for each encounter method.
 * Day and Night each use their land table. Other checks each ROM method
 * separately (surf, rock smash, and each fishing rod), then returns every
 * species tied for the top score in at least one method.
 */
export function getBestWildExpForRoute(
  routeName: string,
  time: 'Day' | 'Night' | 'Other',
  trainerId: number,
  pool: SpeciesPool,
  methodFilter?: string,
  excludedSpeciesIds: ReadonlySet<number> = new Set(),
): Map<number, BestWildExp> {
  const table = time === 'Day' ? wildLevelTables.day : time === 'Night' ? wildLevelTables.night : wildLevelTables.other;
  const sourceRouteName = routeName === 'Pallet Town (Fishing / Surfing)' ? 'Pallet Town' : routeName;
  const routeEntries = table.filter((entry) => entry.name === sourceRouteName);
  const bestBySpecies = new Map<number, BestWildExp>();

  const selection = resolveWildMethodFilter(methodFilter);
  const methodNames = new Set<string>();
  for (const entry of routeEntries) {
    for (const methodName of Object.keys(entry.methods)) {
      if (time !== 'Other' && methodName !== 'land') continue;
      if (selection.methodName && methodName !== selection.methodName) continue;
      methodNames.add(methodName);
    }
  }

  for (const methodName of methodNames) {
    const maxLevelByRandomizedSpecies = new Map<number, number>();
    for (const entry of routeEntries) {
      const method = entry.methods[methodName];
      if (!method) continue;
      for (const [slotIndex, slot] of method.slots.entries()) {
        if (selection.slotStart !== undefined && (slotIndex < selection.slotStart || slotIndex > selection.slotEnd!)) continue;
        const [, maxLevel, originalSpeciesId] = slot;
        const randomizedSpeciesId = mapSpeciesFromRandomizerPool(originalSpeciesId, trainerId, pool);
        const current = maxLevelByRandomizedSpecies.get(randomizedSpeciesId) ?? 0;
        if (maxLevel > current) maxLevelByRandomizedSpecies.set(randomizedSpeciesId, maxLevel);
      }
    }

    const scored = [...maxLevelByRandomizedSpecies.entries()]
      .map(([speciesId, level]) => {
        const baseExp = baseExpById[String(speciesId)];
        if (excludedSpeciesIds.has(speciesId) || !Number.isFinite(baseExp)) return null;
        const score = baseExp * level * Math.pow(2 * level + 10, 2.5);
        return { speciesId, level, baseExp, score };
      })
      .filter((entry): entry is BestWildExp => entry !== null);

    const highest = Math.max(-1, ...scored.map((entry) => entry.score));
    for (const entry of scored) {
      if (entry.score === highest) bestBySpecies.set(entry.speciesId, entry);
    }
  }

  return bestBySpecies;
}
/** Highest randomized wild level for one species in a route/time encounter group. */
export function getWildEncounterLevelForSpecies(
  routeName: string,
  time: 'Day' | 'Night' | 'Other',
  trainerId: number,
  pool: SpeciesPool,
  randomizedSpeciesId: number,
  methodFilter?: string,
): number | null {
  const table = time === 'Day' ? wildLevelTables.day : time === 'Night' ? wildLevelTables.night : wildLevelTables.other;
  const sourceRouteName = routeName === 'Pallet Town (Fishing / Surfing)' ? 'Pallet Town' : routeName;
  const routeEntries = table.filter((entry) => entry.name === sourceRouteName);
  let highestLevel = 0;

  const selection = resolveWildMethodFilter(methodFilter);
  for (const entry of routeEntries) {
    for (const [methodName, method] of Object.entries(entry.methods)) {
      if (time !== 'Other' && methodName !== 'land') continue;
      if (selection.methodName && methodName !== selection.methodName) continue;
      for (const [slotIndex, slot] of method.slots.entries()) {
        if (selection.slotStart !== undefined && (slotIndex < selection.slotStart || slotIndex > selection.slotEnd!)) continue;
        const [, maxLevel, originalSpeciesId] = slot;
        if (mapSpeciesFromRandomizerPool(originalSpeciesId, trainerId, pool) === randomizedSpeciesId) {
          highestLevel = Math.max(highestLevel, maxLevel);
        }
      }
    }
  }

  return highestLevel > 0 ? highestLevel : null;
}

/** Highest level a DexNav encounter can actually generate for this randomized species. */
export function getDexNavEncounterLevelForSpecies(
  routeName: string,
  time: 'Day' | 'Night' | 'Other',
  trainerId: number,
  pool: SpeciesPool,
  randomizedSpeciesId: number,
  methodFilter?: string,
): number | null {
  const table = time === 'Day' ? wildLevelTables.day : time === 'Night' ? wildLevelTables.night : wildLevelTables.other;
  const sourceRouteName = routeName === 'Pallet Town (Fishing / Surfing)' ? 'Pallet Town' : routeName;
  const routeEntries = table.filter((entry) => entry.name === sourceRouteName);
  const selection = resolveWildMethodFilter(methodFilter);
  let highestLevel = 0;
  for (const entry of routeEntries) {
    for (const [methodName, method] of Object.entries(entry.methods)) {
      if (time !== 'Other' && methodName !== 'land') continue;
      if (selection.methodName && methodName !== selection.methodName) continue;
      for (const [slotIndex, slot] of method.slots.entries()) {
        if (selection.slotStart !== undefined && (slotIndex < selection.slotStart || slotIndex > selection.slotEnd!)) continue;
        const [minLevel, maxLevel, originalSpeciesId] = slot;
        if (mapSpeciesFromRandomizerPool(originalSpeciesId, trainerId, pool) !== randomizedSpeciesId) continue;
        // Radical Red uses min + Random() % (max - min), so max is exclusive
        // unless the encounter has a fixed level.
        const possibleMaximum = minLevel === maxLevel ? minLevel : maxLevel - 1;
        highestLevel = Math.max(highestLevel, possibleMaximum);
      }
    }
  }
  return highestLevel > 0 ? highestLevel : null;
}

/** Ranks the visible encounter group using DexNav's possible +10 level roll. */
export function getBestDexNavExpForRoute(
  routeName: string,
  time: 'Day' | 'Night' | 'Other',
  trainerId: number,
  pool: SpeciesPool,
  speciesIds: number[],
  methodFilter?: string,
  chain = 0,
  excludedSpeciesIds: ReadonlySet<number> = new Set(),
): Map<number, BestWildExp> {
  const scored = new Map<number, BestWildExp>();
  for (const speciesId of speciesIds) {
    if (excludedSpeciesIds.has(speciesId)) continue;
    const baseLevel = getDexNavEncounterLevelForSpecies(routeName, time, trainerId, pool, speciesId, methodFilter);
    const baseExp = baseExpById[String(speciesId)];
    if (!baseLevel || !Number.isFinite(baseExp)) continue;
    const level = Math.min(100, baseLevel + Math.floor(chain / 5) + 10);
    const score = baseExp * level * Math.pow(2 * level + 10, 2.5);
    scored.set(speciesId, { speciesId, level, baseExp, score });
  }
  const highest = Math.max(-1, ...[...scored.values()].map((entry) => entry.score));
  return new Map([...scored.entries()].filter(([, entry]) => entry.score === highest));
}

export const speciesById = new Map(species.map((entry) => [entry.id, entry]));

export type EvolutionOption = { speciesId: number; requirement: string };
const evolutionEntries = (evolutionData as { entries: { speciesId: number; evolutions: EvolutionOption[] }[] }).entries;
const evolutionsBySpecies = new Map(evolutionEntries.map((entry) => [entry.speciesId, entry.evolutions]));
const previousEvolutionBySpecies = new Map<number, { speciesId: number; requirement: string }[]>();
for (const entry of evolutionEntries) {
  for (const evolution of entry.evolutions) {
    const previous = previousEvolutionBySpecies.get(evolution.speciesId) ?? [];
    previous.push({ speciesId: entry.speciesId, requirement: evolution.requirement });
    previousEvolutionBySpecies.set(evolution.speciesId, previous);
  }
}
export function getEvolutionsForSpecies(speciesId: number): EvolutionOption[] {
  return evolutionsBySpecies.get(speciesId) ?? [];
}
export function getPreviousEvolutionsForSpecies(speciesId: number) {
  return previousEvolutionBySpecies.get(speciesId) ?? [];
}

export const encounterSourceRecords = (
  encounterData as { records: EncounterSourceRecord[] }
).records;
export const heldItemRecords = (heldItemData as { records: HeldItemRecord[] })
  .records;
export const shardPools = (
  shardData as {
    sourceLabel: string;
    sourceUrl: string;
    sourceVerification: string;
    randomizerMappingStatus: 'verified';
    randomizerMappingNote: string;
    observedRedShardResults: string[];
    observedPikachuFormOutcomes: ObservedPikachuFormOutcome[];
    observationVerification: string;
    pools: ShardPool[];
  }
);
export const runDataCounts = {
  encounterRecords: encounterSourceRecords.length,
  speciesWithSourceLocations: new Set(
    encounterSourceRecords.map((record) => record.originalSpeciesId),
  ).size,
  heldItemSlots: heldItemRecords.length,
  speciesWithHeldItems: new Set(
    heldItemRecords.map((record) => record.speciesId),
  ).size,
  gameCornerOffers: encounterSourceRecords.filter(
    (record) =>
      record.areaName === 'Celadon City Game Corner Exchange' &&
      record.bucket === 'fixed-gift',
  ).length,
  shardPoolEntries: shardPools.pools.reduce(
    (count, pool) => count + pool.entries.length,
    0,
  ),
};

function locationKey(record: EncounterSourceRecord) {
  return `${record.areaId}:${record.bucket}:${record.displayName ?? ''}`;
}

function sortRunLocations(a: RunLocation, b: RunLocation) {
  return (
    a.areaName.localeCompare(b.areaName) ||
    (a.timeOfDay ?? '').localeCompare(b.timeOfDay ?? '') ||
    a.method.localeCompare(b.method) ||
    (a.raidStars ?? 0) - (b.raidStars ?? 0)
  );
}

export function buildRunAvailability(
  trainerId: number,
  pool: SpeciesPool,
): Map<number, RunLocation[]> {
  const byActualSpecies = new Map<number, Map<string, RunLocation>>();

  for (const record of encounterSourceRecords) {
    const actualSpeciesId = mapSpeciesFromRandomizerPool(
      record.originalSpeciesId,
      trainerId,
      pool,
    );
    let locationMap = byActualSpecies.get(actualSpeciesId);
    if (!locationMap) {
      locationMap = new Map();
      byActualSpecies.set(actualSpeciesId, locationMap);
    }

    const key = locationKey(record);
    const current = locationMap.get(key);
    if (current) {
      if (!current.originalSpeciesIds.includes(record.originalSpeciesId)) {
        current.originalSpeciesIds.push(record.originalSpeciesId);
      }
    } else {
      locationMap.set(key, {
        ...record,
        actualSpeciesId,
        originalSpeciesIds: [record.originalSpeciesId],
      });
    }
  }

  // Direct wild, gift, trade, raid, and other indexed sources are the
  // starting point. Then expand the obtainable set through Day Care eggs:
  // a parent must itself be obtainable before its mapped egg can be added.
  const obtainableIds = new Set(byActualSpecies.keys());
  const poolParentIds = [...new Set(pool.speciesIds)];
  let changed = true;
  while (changed) {
    changed = false;
    for (const parentId of poolParentIds) {
      if (!obtainableIds.has(parentId)) continue;
      const parent = speciesById.get(parentId);
      if (!parent || !canBreedWithDitto(parent)) continue;
      const prediction = predictDayCareEgg(parentId, trainerId, pool, speciesById);
      if (!prediction) continue;
      const hatchId = prediction.hatchSpecies.id;
      let locationMap = byActualSpecies.get(hatchId);
      if (!locationMap) {
        locationMap = new Map();
        byActualSpecies.set(hatchId, locationMap);
      }
      const key = 'day-care:breeding';
      if (!locationMap.has(key)) {
        locationMap.set(key, {
          originalSpeciesId: prediction.baseSpecies.id,
          areaId: -1,
          areaName: 'Pokémon Day Care',
          bucket: 'breeding',
          kind: 'breeding',
          method: 'Day Care egg',
          actualSpeciesId: hatchId,
          originalSpeciesIds: [prediction.baseSpecies.id],
        });
      }
      if (!obtainableIds.has(hatchId)) {
        obtainableIds.add(hatchId);
        changed = true;
      }
    }
  }

  return new Map(
    [...byActualSpecies.entries()].map(([speciesId, locationMap]) => [
      speciesId,
      [...locationMap.values()].sort(sortRunLocations),
    ]),
  );
}

export function getGameCornerMappings(
  trainerId: number,
  pool: SpeciesPool,
) {
  return encounterSourceRecords
    .filter(
      (record) =>
        record.areaName === 'Celadon City Game Corner Exchange' &&
        record.bucket === 'fixed-gift',
    )
    .map((record) => ({
      ...record,
      actualSpeciesId: mapSpeciesFromRandomizerPool(
        record.originalSpeciesId,
        trainerId,
        pool,
      ),
      originalSpecies:
        speciesById.get(record.originalSpeciesId) ?? null,
      actualSpecies:
        speciesById.get(
          mapSpeciesFromRandomizerPool(
            record.originalSpeciesId,
            trainerId,
            pool,
          ),
        ) ?? null,
    }));
}

export function getLocationsForSpecies(
  locationsBySpecies: Map<number, RunLocation[]> | null,
  speciesId: number,
) {
  return locationsBySpecies?.get(speciesId) ?? [];
}

export function formatLocation(location: RunLocation) {
  const name = location.displayName ?? location.areaName;
  if (location.kind === 'raid' && location.raidStars) {
    return `${name} · ${location.raidStars}-star Raid Den`;
  }
  if (location.timeOfDay) {
    return `${name} · ${location.method} (${location.timeOfDay})`;
  }
  return `${name} · ${location.method}`;
}
