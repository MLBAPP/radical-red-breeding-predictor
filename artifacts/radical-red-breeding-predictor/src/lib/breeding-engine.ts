export type SpeciesRecord = {
  id: number;
  name: string;
  dexNumber: number;
  ancestorId: number;
  eggGroupIds: number[];
  typeIds?: number[];
  types?: string[];
  regularAbilityIds?: number[];
  regularAbilities?: string[];
  hiddenAbilityId?: number | null;
  hiddenAbility?: string | null;
  baseStats?: {
    hp: number;
    attack: number;
    defense: number;
    specialAttack: number;
    specialDefense: number;
    speed: number;
  };
  baseStatTotal?: number;
};

export type SpeciesPool = {
  count: number;
  speciesIds: number[];
};

export type AbilityRandomizationData = {
  sourceCommit: string;
  sourceVerification: string;
  normalAbilityIds: number[];
  restrictedAbilityIds: number[];
  abilityNames: Record<string, string>;
};

export type RandomizerMetadata = {
  RANDOMIZER_SPECIES_POOLS: Record<string, SpeciesPool>;
  RANDOMIZER_SPECIES_BRANCHES: Record<
    string,
    { deterministic: boolean; poolKey?: string }
  >;
  DEFAULT_RANDOMIZER_SPECIES_POOL: string;
  DEFAULT_RANDOMIZER_SPECIES_BRANCH: string;
};

export type SelectedSpeciesPool = {
  key: string;
  pool: SpeciesPool;
};

export type EggPrediction = {
  parent: SpeciesRecord;
  baseSpecies: SpeciesRecord;
  intermediateSpecies: SpeciesRecord;
  hatchSpecies: SpeciesRecord;
};

export type ReverseBreedingRoute = {
  baseSpecies: SpeciesRecord;
  intermediateSpecies: SpeciesRecord;
  hatchSpecies: SpeciesRecord;
  parentSpecies: SpeciesRecord[];
};

const MAX_INTERNAL_SPECIES_ID = 1375;
export const DITTO_SPECIES_ID = 132;
const FALLBACK_SPECIES_ID = 132;
const NONE_EGG_GROUP_ID = 0;
const UNDISCOVERED_EGG_GROUP_ID = 15;

function isUsablePool(pool: SpeciesPool | undefined): pool is SpeciesPool {
  return Boolean(
    pool &&
      Number.isInteger(pool.count) &&
      pool.count > 0 &&
      Array.isArray(pool.speciesIds) &&
      pool.speciesIds.length === pool.count &&
      pool.speciesIds.every(
        (id) => Number.isInteger(id) && id > 0 && id <= MAX_INTERNAL_SPECIES_ID,
      ),
  );
}

/**
 * Mirrors the Radical Red Dex pool selection:
 * a recognized branch selects its declared deterministic pool; with no branch
 * key, the configured default pool is used.
 */
export function selectRandomizerSpeciesPool(
  metadata: RandomizerMetadata,
  branchKey?: string | null,
): SelectedSpeciesPool | null {
  const pools = metadata.RANDOMIZER_SPECIES_POOLS;
  if (!pools || typeof pools !== 'object') return null;

  if (typeof branchKey === 'string') {
    const branch = metadata.RANDOMIZER_SPECIES_BRANCHES?.[branchKey];
    if (!branch?.deterministic || typeof branch.poolKey !== 'string') {
      return null;
    }
    const pool = pools[branch.poolKey];
    return isUsablePool(pool) ? { key: branch.poolKey, pool } : null;
  }

  const defaultKey = metadata.DEFAULT_RANDOMIZER_SPECIES_POOL;
  const defaultPool = pools[defaultKey];
  if (typeof defaultKey === 'string' && isUsablePool(defaultPool)) {
    return { key: defaultKey, pool: defaultPool };
  }

  const firstKey = Object.keys(pools)[0];
  const firstPool = firstKey ? pools[firstKey] : undefined;
  return firstKey && isUsablePool(firstPool)
    ? { key: firstKey, pool: firstPool }
    : null;
}

/**
 * Applies the game's deterministic species-pool mapping for one species ID.
 * Pool order and duplicate entries are significant.
 */
export function mapSpeciesFromRandomizerPool(
  speciesId: number,
  trainerId: number,
  pool: SpeciesPool,
): number {
  if (!pool || !Array.isArray(pool.speciesIds) || !pool.count) {
    return speciesId;
  }
  if (speciesId <= 0 || speciesId > MAX_INTERNAL_SPECIES_ID) {
    return speciesId;
  }

  const slot =
    (Math.imul(speciesId, trainerId >>> 0) >>> 0) % pool.count;
  const mappedSpeciesId =
    pool.speciesIds[slot] || FALLBACK_SPECIES_ID;
  if (mappedSpeciesId <= 0 || mappedSpeciesId > MAX_INTERNAL_SPECIES_ID) {
    return FALLBACK_SPECIES_ID;
  }
  return mappedSpeciesId;
}

export function canBreedWithDitto(species: SpeciesRecord): boolean {
  return (
    species.id !== DITTO_SPECIES_ID &&
    species.eggGroupIds.length > 0 &&
    !species.eggGroupIds.includes(NONE_EGG_GROUP_ID) &&
    !species.eggGroupIds.includes(UNDISCOVERED_EGG_GROUP_ID)
  );
}

/**
 * Predicts an ordinary, no-incense Day Care egg from a breedable parent.
 * The source species is the first species in that parent's evolution family.
 */
export function predictDayCareEgg(
  parentId: number,
  trainerId: number,
  pool: SpeciesPool,
  speciesById: ReadonlyMap<number, SpeciesRecord>,
): EggPrediction | null {
  const parent = speciesById.get(parentId);
  if (!parent || !canBreedWithDitto(parent)) return null;

  const baseSpecies = speciesById.get(parent.ancestorId) ?? parent;
  const intermediateId = mapSpeciesFromRandomizerPool(
    baseSpecies.id,
    trainerId,
    pool,
  );
  const hatchId = mapSpeciesFromRandomizerPool(
    intermediateId,
    trainerId,
    pool,
  );
  const intermediateSpecies = speciesById.get(intermediateId);
  const hatchSpecies = speciesById.get(hatchId);
  if (!intermediateSpecies || !hatchSpecies) return null;

  return {
    parent,
    baseSpecies,
    intermediateSpecies,
    hatchSpecies,
  };
}

/**
 * Finds all breedable first-stage source lines that map to a selected hatch.
 * Parent options are breedable members of that line that appear in the pool.
 */
export function findReverseBreedingRoutes(
  targetId: number,
  trainerId: number,
  pool: SpeciesPool,
  species: SpeciesRecord[],
): ReverseBreedingRoute[] {
  const availableIds = new Set(pool.speciesIds);
  if (!availableIds.has(targetId)) return [];

  const byId = new Map(species.map((entry) => [entry.id, entry]));
  const roots = species
    .filter((entry) => entry.id === entry.ancestorId)
    .sort((a, b) => a.name.localeCompare(b.name));
  const routes: ReverseBreedingRoute[] = [];

  for (const baseSpecies of roots) {
    const family = species.filter(
      (entry) => entry.id === baseSpecies.id || entry.ancestorId === baseSpecies.id,
    );
    const parentSpecies = family.filter(
      (entry) => availableIds.has(entry.id) && canBreedWithDitto(entry),
    );
    if (parentSpecies.length === 0) continue;

    const intermediateId = mapSpeciesFromRandomizerPool(
      baseSpecies.id,
      trainerId,
      pool,
    );
    const hatchId = mapSpeciesFromRandomizerPool(
      intermediateId,
      trainerId,
      pool,
    );
    if (hatchId !== targetId) continue;

    const intermediateSpecies = byId.get(intermediateId);
    const hatchSpecies = byId.get(hatchId);
    if (!intermediateSpecies || !hatchSpecies) continue;

    routes.push({
      baseSpecies,
      intermediateSpecies,
      hatchSpecies,
      parentSpecies: parentSpecies.sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
    });
  }

  return routes;
}
