import encounterData from '@/data/encounter-locations.json';
import heldItemData from '@/data/held-items.json';
import shardData from '@/data/mansion-shards.json';
import speciesData from '@/data/species.json';
import evolutionData from '@/data/evolutions.json';
import {
  mapSpeciesFromRandomizerPool,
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
