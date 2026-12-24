import encounterData from '@/data/encounter-locations.json';

export type TeamCheckEncounterLocation = {
  areaId: number;
  areaName: string;
};

export const encounterSourceRecords = (
  encounterData as { records: TeamCheckEncounterLocation[] }
).records;
