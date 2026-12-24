import speciesData from '@/data/species.json';
import encounterData from '@/data/encounter-locations.json';
import type { SpeciesRecord } from './breeding-engine';

export const speciesById = new Map(
  (speciesData as SpeciesRecord[]).map((entry) => [entry.id, entry] as const),
);

export type TeamCheckEncounterLocation = {
  areaId: number;
  areaName: string;
};

export const encounterSourceRecords = (
  encounterData as { records: TeamCheckEncounterLocation[] }
).records;
