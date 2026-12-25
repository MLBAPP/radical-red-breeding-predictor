import encounterData from '@/data/encounter-locations.json';
import heldItemData from '@/data/held-items.json';
import shardData from '@/data/mansion-shards.json';
import speciesData from '@/data/species.json';
import evolutionData from '@/data/evolutions.json';
import baseExpData from '@/data/radical-red-41-base-exp-v2.json';
import wildEncounterLevelData from '@/data/rr-wild-encounter-levels.json';
import expEncounterSlotData from '@/data/rr-exp-encounter-slots-v4.1.json';
import type { AbilityPrediction } from './ability-randomizer';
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

/**
 * Wild land encounters available by the Viridian Forest Brendan battle.
 * This research-only pool intentionally excludes water/rod encounters,
 * gifts, roaming encounters, raids, and static encounters.
 *
 * The five areas are kept explicit so this research pool cannot silently
 * expand into post-Brendan routes when the source encounter index grows.
 */
export const PRE_BRENDAN_WILD_AREA_IDS = [4, 5, 10, 12, 13] as const;

export type PreBrendanResearchEncounter = {
  originalSpeciesId: number;
  actualSpeciesId: number;
  speciesName: string;
  areaId: number;
  areaName: string;
  time: 'Day' | 'Night';
  method: string;
  rate: number;
  minLevel: number;
  maxLevel: number;
};

export type PreBrendanResearchSpecies = {
  speciesId: number;
  name: string;
  types: string[];
  baseStats: SpeciesRecord['baseStats'];
  abilityPrediction: AbilityPrediction | null;
};

export type PreBrendanResearchPool = {
  slots: PreBrendanResearchEncounter[];
  speciesIds: number[];
  species: PreBrendanResearchSpecies[];
};

/**
 * Builds the full randomized wild encounter pool for early AI calibration.
 * Duplicate encounter slots are preserved; speciesIds is the deduplicated
 * roster source for constructing diverse research teams.
 */
export function buildPreBrendanResearchPool(
  trainerId: number,
  pool: SpeciesPool,
  getAbilityPredictionForSpecies?: (speciesId: number) => AbilityPrediction | null,
): PreBrendanResearchPool {
  const slots: PreBrendanResearchEncounter[] = [];
  for (const areaId of PRE_BRENDAN_WILD_AREA_IDS) {
    for (const time of ['Day', 'Night'] as const) {
      for (const slot of getExpEncounterSlots(areaId, time)) {
        const actualSpeciesId = mapSpeciesFromRandomizerPool(
          slot.speciesId, trainerId, pool,
        );
        const actualSpecies = speciesById.get(actualSpeciesId);
        if (!actualSpecies) {
          throw new Error(
            'Randomized pre-Brendan encounter species is missing from the verified species index: ' +
            actualSpeciesId,
          );
        }
        slots.push({
          originalSpeciesId: slot.speciesId,
          actualSpeciesId,
          speciesName: actualSpecies.name,
          areaId: slot.areaId,
          areaName: slot.areaName,
          time,
          method: slot.method,
          rate: slot.rate,
          minLevel: slot.minLevel,
          maxLevel: slot.maxLevel,
        });
      }
    }
  }
  const speciesIds = [...new Set(slots.map((slot) => slot.actualSpeciesId))];
  const researchSpecies = speciesIds.flatMap((speciesId) => {
    const entry = speciesById.get(speciesId);
    if (!entry) return [];
    return [{
      speciesId,
      name: entry.name,
      types: entry.types ?? [],
      baseStats: entry.baseStats,
      abilityPrediction: getAbilityPredictionForSpecies?.(speciesId) ?? null,
    }];
  });
  return {
    slots,
    speciesIds,
    species: researchSpecies,
  };
}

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
  // Radical Red's DexNav only generates land and water targets, never fishing encounters.
  if (dexNav && methodFilter?.startsWith('Fishing · ')) return null;
  const slots = getExpEncounterSlots(areaId, time, methodFilter);
  if (!slots.length) return null;
  // The in-game DexNav chain caps at 100; each five-chain step adds one level.
  const chainBonus = dexNav ? Math.floor(Math.min(100, Math.max(0, chain)) / 5) : 0;
  let expected = 0;
  for (const slot of slots) {
    const randomizedSpeciesId = mapSpeciesFromRandomizerPool(slot.speciesId, trainerId, pool);
    const baseExp = baseExpById[String(randomizedSpeciesId)];
    if (!Number.isFinite(baseExp)) return null;
    // Radical Red's DexNav rolls minLevel + Random() % (maxLevel - minLevel),
    // so maxLevel is exclusive unless the range is fixed.
    const lastBaseLevel = dexNav && slot.minLevel !== slot.maxLevel ? slot.maxLevel - 1 : slot.maxLevel;
    const firstLevel = Math.min(100, slot.minLevel + chainBonus);
    const lastLevel = Math.min(100, lastBaseLevel + chainBonus);
    let slotExp = 0;
    for (let level = firstLevel; level <= lastLevel; level += 1) {
      const normalExp = Math.max(1, Math.floor((baseExp * level) / 7));
      if (!dexNav) {
        slotExp += normalExp;
      } else {
        const boostedExp = Math.max(1, Math.floor((baseExp * Math.min(100, level + 10)) / 7));
        // The additional +10-level roll is 4%, not guaranteed.
        slotExp += normalExp * 0.96 + boostedExp * 0.04;
      }
    }
    expected += (slot.rate / 100) * (slotExp / (lastLevel - firstLevel + 1));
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

/** Returns the base wild level; DexNav applies its chain bonus and 4% +10-level roll separately. */
export function getDexNavEncounterLevelForSpecies(routeName: string, time: 'Day' | 'Night' | 'Other', trainerId: number, pool: SpeciesPool, randomizedSpeciesId: number, methodFilter?: string, areaId?: number): number | null {
  return getWildEncounterLevelForSpecies(routeName, time, trainerId, pool, randomizedSpeciesId, methodFilter, areaId);
}

export type DexNavLevelExp = { level: number; exp: number; isRareBonus: boolean; chance: number };

/** Exact EXP values for the selected randomized species at each DexNav level outcome. */
export function getDexNavExpByLevelForSpecies(areaId: number, time: 'Day' | 'Night' | 'Other', trainerId: number, pool: SpeciesPool, randomizedSpeciesId: number, methodFilter?: string, chain = 0): DexNavLevelExp[] {
  if (methodFilter?.startsWith('Fishing · ')) return [];
  const baseExp = baseExpById[String(randomizedSpeciesId)];
  if (!Number.isFinite(baseExp)) return [];
  const slots = getExpEncounterSlots(areaId, time, methodFilter).filter((slot) => mapSpeciesFromRandomizerPool(slot.speciesId, trainerId, pool) === randomizedSpeciesId);
  if (!slots.length) return [];
  const chainBonus = Math.floor(Math.min(100, Math.max(0, chain)) / 5);
  const levels = new Set<number>();
  for (const slot of slots) {
    const lastBaseLevel = slot.minLevel !== slot.maxLevel ? slot.maxLevel - 1 : slot.maxLevel;
    for (let level = Math.min(100, slot.minLevel + chainBonus); level <= Math.min(100, lastBaseLevel + chainBonus); level += 1) levels.add(level);
  }
  const rows: DexNavLevelExp[] = [];
  for (const level of [...levels].sort((a, b) => a - b)) {
    rows.push({ level, exp: Math.max(1, Math.floor((baseExp * level) / 7)), isRareBonus: false, chance: 96 });
    const boostedLevel = Math.min(100, level + 10);
    if (boostedLevel > level) rows.push({ level: boostedLevel, exp: Math.max(1, Math.floor((baseExp * boostedLevel) / 7)), isRareBonus: true, chance: 4 });
  }
  return rows;
}

export function getBestDexNavExpForRoute(routeName: string, time: 'Day' | 'Night' | 'Other', trainerId: number, pool: SpeciesPool, speciesIds: number[], methodFilter?: string, chain = 0, excludedSpeciesIds: ReadonlySet<number> = new Set(), areaId?: number): Map<number, BestWildExp> {
  if (methodFilter?.startsWith('Fishing · ')) return new Map();
  const levelRangesBySpecies = new Map<number, { minLevel: number; maxLevel: number }>();
  if (areaId !== undefined) {
    for (const slot of getExpEncounterSlots(areaId, time, methodFilter)) {
      const speciesId = mapSpeciesFromRandomizerPool(slot.speciesId, trainerId, pool);
      if (excludedSpeciesIds.has(speciesId)) continue;
      const current = levelRangesBySpecies.get(speciesId);
      levelRangesBySpecies.set(speciesId, current
        ? { minLevel: Math.min(current.minLevel, slot.minLevel), maxLevel: Math.max(current.maxLevel, slot.maxLevel) }
        : { minLevel: slot.minLevel, maxLevel: slot.maxLevel });
    }
  } else {
    // Grouped route data already contains randomized IDs. The legacy level
    // lookup only exposes a maximum, so retain a fixed-level fallback here.
    for (const speciesId of speciesIds) {
      if (excludedSpeciesIds.has(speciesId)) continue;
      const level = getDexNavEncounterLevelForSpecies(routeName, time, trainerId, pool, speciesId, methodFilter);
      if (level) levelRangesBySpecies.set(speciesId, { minLevel: level, maxLevel: level });
    }
  }

  const chainBonus = Math.floor(Math.min(100, Math.max(0, chain)) / 5);
  const scored = [...levelRangesBySpecies.entries()].flatMap(([speciesId, range]) => {
    const baseExp = baseExpById[String(speciesId)];
    if (!Number.isFinite(baseExp)) return [];
    const lastBaseLevel = range.minLevel !== range.maxLevel ? range.maxLevel - 1 : range.maxLevel;
    const firstLevel = Math.min(100, range.minLevel + chainBonus);
    const lastLevel = Math.min(100, lastBaseLevel + chainBonus);
    let expectedExp = 0;
    for (let level = firstLevel; level <= lastLevel; level += 1) {
      const normalExp = Math.max(1, Math.floor((baseExp * level) / 7));
      const boostedExp = Math.max(1, Math.floor((baseExp * Math.min(100, level + 10)) / 7));
      expectedExp += (normalExp * 0.96 + boostedExp * 0.04) / (lastLevel - firstLevel + 1);
    }
    // Show the rare maximum as an upper bound, while ranking by expected EXP.
    const level = Math.min(100, lastBaseLevel + chainBonus + 10);
    return [{ speciesId, level, baseExp, score: expectedExp }];
  });
  const highest = Math.max(-1, ...scored.map((entry) => entry.score));
  return new Map(scored.filter((entry) => Math.abs(entry.score - highest) < 0.000001).map((entry) => [entry.speciesId, entry] as const));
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
