import speciesData from '@/data/species.json';
import type { SpeciesRecord } from './breeding-engine';

export const speciesById = new Map(
  (speciesData as SpeciesRecord[]).map((entry) => [entry.id, entry] as const),
);
