import encounterData from '@/data/encounter-locations.json';
import heldItemData from '@/data/held-items.json';
import shardData from '@/data/mansion-shards.json';
import speciesData from '@/data/species.json';
import evolutionData from '@/data/evolutions.json';
import baseExpData from '@/data/radical-red-41-base-exp-v2.json';
import wildEncounterLevelData from '@/data/rr-wild-encounter-levels.json';
import expEncounterSlotData from '@/data/rr-exp-encounter-slots-v4.1.json';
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
type ExpEncounterSlot = { areaId: number; areaName: string; time: 'Day' | 'Night' | 'Other'; method: string; speciesId: number; rate: number; minLevel: number; maxLevel: number };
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
const expEncounterSlots = (expEncounterSlotData as { slots: ExpEncounterSlot[] }).slots;
const expValidationEncounterRecords = (encounterData as { records: EncounterSourceRecord[] }).records;

function getExpEncounterSlots(areaId: number, time: 'Day' | 'Night' | 'Other', methodFilter?: string) {
  if (time === 'Other' && !methodFilter) return [];
  const method = methodFilter ?? 'Grass';
  const slots = expEncounterSlots.filter((slot) => slot.areaId === areaId && slot.time === time && slot.method === method);
  const sourceRecords = expValidationEncounterRecords.filter((record) => record.areaId === areaId && record.kind === 'wild' && (time === 'Other' ? record.method === method : record.timeOfDay === time));
  const sourceIds = new Set(sourceRecords.map((record) => record.originalSpeciesId));
  const slotIds = new Set(slots.map((slot) => slot.speciesId));
  const totalRate = slots.reduce((sum, slot) => sum + slot.rate, 0);
  if (!sourceIds.size || !slots.length || Math.abs(totalRate - 100) > 0.01 || sourceIds.size !== slotIds.size || [...sourceIds].some((id) => !slotIds.has(id))) return [];
  return slots;
}

export function hasWildEncounterMethodForArea(areaId: number, time: 'Day' | 'Night' | 'Other', methodFilter?: string): boolean {
  if (time === 'Other' && !methodFilter) return false;
  const method = methodFilter ?? 'Grass';
  return expValidationEncounterRecords.some((record) => record.areaId === areaId && record.kind === 'wild' && (time === 'Other' ? record.method === method : record.timeOfDay === time));
}

/** Expected wild EXP per encounter for one participating Pokémon, before modifiers. */
export function getExpectedWildExpForArea(areaId: number, time: 'Day' | 'Night' | 'Other', trainerId: number, pool: SpeciesPool, methodFilter?: string, dexNav = false, chain = 0): number | null {
  const slots = getExpEncounterSlots(areaId, time, methodFilter);
  if (!slots.length) return null;
  const levelBonus = dexNav ? 10 + Math.floor(chain / 5) : 0;
  let expected = 0;
  for (const slot of slots) {
    const randomizedSpeciesId = mapSpeciesFromRandomizerPool(slot.speciesId, trainerId, pool);
    const baseExp = baseExpById[String(randomizedSpeciesId)];
    if (!Number.isFinite(baseExp)) return null;
    const minLevel = Math.min(100, slot.minLevel + levelBonus);
    const maxLevel = Math.min(100, slot.maxLevel + levelBonus);
    let slotExp = 0;
    for (let level = minLevel; level <= maxLevel; level += 1) slotExp += Math.max(1, Math.floor((baseExp * level) / 7));
    expected += (slot.rate / 100) * (slotExp / (maxLevel - minLevel + 1));
  }
  return Math.round(expected * 100) / 100;
}

export type BestWildExp = { speciesId: number; level: number; baseExp: number; score: number };

export function getBestWildExpForRoute(routeName: string, time: 'Day' | 'Night' | 'Other', trainerId: number, pool: SpeciesPool, methodFilter?: string, excludedSpeciesIds: ReadonlySet<number> = new Set(), areaId?: number): Map<number, BestWildExp> {
  const maxLevelByRandomizedSpecies = new Map<number, number>();
  if (areaId !== undefined) {
    for (const slot of getExpEncounterSlots(areaId, time, methodFilter)) {
      const speciesId = mapSpeciesFromRandomizerPool(slot.speciesId, trainerId, pool);
      if (!excludedSpeciesIds.has(speciesId)) maxLevelByRandomizedSpecies.set(speciesId, Math.max(maxLevelByRandomizedSpecies.get(speciesId) ?? 0, slot.maxLevel));
    }
  } else {
    const table = time === 'Day' ? wildLevelTables.day : time === 'Night' ? wildLevelTables.night : wildLevelTables.other;
    const sourceRouteName = routeName === 'Pallet Town (Fishing / Surfing)' ? 'Pallet Town' : routeName;
    const selection = resolveWildMethodFilter(methodFilter);
    for (const entry of table.filter((item) => item.name === sourceRouteName)) for (const [methodName, method] of Object.entries(entry.methods)) {
      if (time !== 'Other' && methodName !== 'land') continue;
      if (selection.methodName && methodName !== selection.methodName) continue;
      for (const [slotIndex, slot] of method.slots.entries()) {
        if (selection.slotStart !== undefined && (slotIndex < selection.slotStart || slotIndex > selection.slotEnd!)) continue;
        const [, maxLevel, originalSpeciesId] = slot;
        const speciesId = mapSpeciesFromRandomizerPool(originalSpeciesId, trainerId, pool);
        if (!excludedSpeciesIds.has(speciesId)) maxLevelByRandomizedSpecies.set(speciesId, Math.max(maxLevelByRandomizedSpecies.get(speciesId) ?? 0, maxLevel));
      }
    }
  }
  const scored = [...maxLevelByRandomizedSpecies.entries()].flatMap(([speciesId, level]) => {
    const baseExp = baseExpById[String(speciesId)];
    return Number.isFinite(baseExp) ? [{ speciesId, level, baseExp, score: Math.max(1, Math.floor((baseExp * level) / 7)) }] : [];
  });
  const highest = Math.max(-1, ...scored.map((entry) => entry.score));
  return new Map(scored.filter((entry) => entry.score === highest).map((entry) => [entry.speciesId, entry] as const));
}

export function getWildEncounterLevelForSpecies(routeName: string, time: 'Day' | 'Night' | 'Other', trainerId: number, pool: SpeciesPool, randomizedSpeciesId: number, methodFilter?: string, areaId?: number): number | null {
  if (areaId !== undefined) {
    const levels = getExpEncounterSlots(areaId, time, methodFilter).filter((slot) => mapSpeciesFromRandomizerPool(slot.speciesId, trainerId, pool) === randomizedSpeciesId).map((slot) => slot.maxLevel);
    return levels.length ? Math.max(...levels) : null;
  }
  const table = time === 'Day' ? wildLevelTables.day : time === 'Night' ? wildLevelTables.night : wildLevelTables.other;
  const sourceRouteName = routeName === 'Pallet Town (Fishing / Surfing)' ? 'Pallet Town' : routeName;
  const selection = resolveWildMethodFilter(methodFilter);
  let highestLevel = 0;
  for (const entry of table.filter((item) => item.name === sourceRouteName)) for (const [methodName, method] of Object.entries(entry.methods)) {
    if (time !== 'Other' && methodName !== 'land') continue;
    if (selection.methodName && methodName !== selection.methodName) continue;
    for (const [slotIndex, slot] of method.slots.entries()) {
      if (selection.slotStart !== undefined && (slotIndex < selection.slotStart || slotIndex > selection.slotEnd!)) continue;
      const [, maxLevel, originalSpeciesId] = slot;
      if (mapSpeciesFromRandomizerPool(originalSpeciesId, trainerId, pool) === randomizedSpeciesId) highestLevel = Math.max(highestLevel, maxLevel);
    }
  }
  return highestLevel > 0 ? highestLevel : null;
}

/** Wild level maximum is inclusive; DexNav's possible encounter roll adds ten levels. */
export function getDexNavEncounterLevelForSpecies(routeName: string, time: 'Day' | 'Night' | 'Other', trainerId: number, pool: SpeciesPool, randomizedSpeciesId: number, methodFilter?: string, areaId?: number): number | null {
  return getWildEncounterLevelForSpecies(routeName, time, trainerId, pool, randomizedSpeciesId, methodFilter, areaId);
}

export function getBestDexNavExpForRoute(routeName: string, time: 'Day' | 'Night' | 'Other', trainerId: number, pool: SpeciesPool, speciesIds: number[], methodFilter?: string, chain = 0, excludedSpeciesIds: ReadonlySet<number> = new Set(), areaId?: number): Map<number, BestWildExp> {
  const scored = new Map<number, BestWildExp>();
  // The Nuzlocke page supplies randomized IDs from its grouped route data.
  // When an area is known, use its source encounter slots instead, so each
  // original ID is mapped exactly once and the selected method stays exact.
  const sourceSpeciesIds = areaId !== undefined
    ? getExpEncounterSlots(areaId, time, methodFilter).map((slot) => slot.speciesId)
    : speciesIds;
  for (const sourceSpeciesId of sourceSpeciesIds) {
    // Area encounter slots contain original IDs; grouped route species are
    // already randomized IDs. Do not apply the save mapping twice.
    const speciesId = areaId !== undefined
      ? mapSpeciesFromRandomizerPool(sourceSpeciesId, trainerId, pool)
      : sourceSpeciesId;
    if (excludedSpeciesIds.has(speciesId)) continue;
    const baseLevel = getDexNavEncounterLevelForSpecies(routeName, time, trainerId, pool, speciesId, methodFilter, areaId);
    const baseExp = baseExpById[String(speciesId)];
    if (!baseLevel || !Number.isFinite(baseExp)) continue;
    const level = Math.min(100, baseLevel + Math.floor(chain / 5) + 10);
    const score = Math.max(1, Math.floor((baseExp * level) / 7));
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
