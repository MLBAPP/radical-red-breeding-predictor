import metadata from '@/data/randomizer-metadata.json';
import type { SpeciesPool } from '@/lib/breeding-engine';

type Metadata = {
  RANDOMIZER_SPECIES_POOLS: Record<string, SpeciesPool>;
  RANDOMIZER_SPECIES_BRANCHES: Record<
    string,
    { deterministic: boolean; poolKey?: string }
  >;
};

const pools = (metadata as Metadata).RANDOMIZER_SPECIES_POOLS;
const branches = (metadata as Metadata).RANDOMIZER_SPECIES_BRANCHES;

export type ScaledBranchKey =
  | 'direct_330'
  | 'direct_569'
  | 'direct_904'
  | 'direct_927'
  | 'direct_979'
  | 'direct_1032'
  | 'special_132_a'
  | 'special_132_b'
  | 'special_921';

export type ScaledSpeciesState = {
  enabled: boolean;
  status:
    | 'disabled'
    | 'deterministic-pool'
    | 'special-nondeterministic'
    | 'guarded'
    | 'unrecognized';
  branchKey: ScaledBranchKey | null;
  checkpoint: string;
  poolKey: string | null;
  pool: SpeciesPool | null;
  note: string;
};

const flagKey = (id: number) => '0x' + id.toString(16);

/** Selects progression checkpoints; normal-mode and temporary battle flags are not pool checkpoints. */
export function detectScaledSpeciesState(
  enabled: boolean,
  eventFlags: Record<string, boolean | undefined> | undefined,
): ScaledSpeciesState {
  const has = (id: number) => Boolean(eventFlags?.[flagKey(id)]);
  const empty: ScaledSpeciesState = {
    enabled,
    status: enabled ? 'unrecognized' : 'disabled',
    branchKey: null,
    checkpoint: 'Unknown',
    poolKey: null,
    pool: null,
    note: enabled
      ? 'Scaled Species is on, but no recognized branch flags were found.'
      : 'Scaled Species is off.',
  };

  if (!enabled) return empty;

  let branchKey: ScaledBranchKey | null = null;
  let checkpoint = 'Unknown';

  if (!has(0x930) && has(0x827) && has(0x93a)) {
    branchKey = 'direct_1032';
    checkpoint = 'Clair';
  } else if (!has(0x930) && has(0x825) && has(0x93a)) {
    branchKey = 'direct_979';
    checkpoint = 'Sabrina';
  } else if (!has(0x930) && has(0x53) && has(0x93a)) {
    branchKey = 'direct_927';
    checkpoint = 'Silph Co. (Giovanni event)';
  } else if (!has(0x930) && has(0x823) && has(0x93a)) {
    branchKey = 'direct_904';
    checkpoint = 'Erika';
  } else if (!has(0x930) && has(0x821) && has(0x93a)) {
    branchKey = 'direct_569';
    checkpoint = 'Misty';
  } else if (!has(0x930) && has(0x93a)) {
    branchKey = 'direct_330';
    checkpoint = 'Start';
  } else if (!has(0x930) && has(0x94f)) {
    branchKey = 'special_132_a';
    checkpoint = 'Special branch A';
  } else if (!has(0x930) && has(0x103e)) {
    branchKey = 'special_132_b';
    checkpoint = 'Special branch B';
  } else if (has(0x104a)) {
    branchKey = 'special_921';
    checkpoint = 'Special branch 921';
  }

  if (!branchKey) {
    const guarded = has(0x930);
    return {
      ...empty,
      status: guarded ? 'guarded' : 'unrecognized',
      checkpoint: guarded ? 'Guarded (0x930)' : 'Unknown',
      note: guarded
        ? 'The 0x930 guard is set. Guarded deterministic branches are not selected.'
        : 'Scaled Species is enabled, but no recognized checkpoint branch is active.',
    };
  }

  const branch = branches[branchKey];
  if (!branch?.deterministic || !branch.poolKey) {
    return {
      enabled,
      status: 'special-nondeterministic',
      branchKey,
      checkpoint,
      poolKey: null,
      pool: null,
      note: "Can't predict: this is a non-deterministic special branch.",
    };
  }

  const pool = pools[branch.poolKey];
  if (!pool || pool.speciesIds.length !== pool.count) {
    return {
      enabled,
      status: 'unrecognized',
      branchKey,
      checkpoint,
      poolKey: null,
      pool: null,
      note: 'Selected pool is missing or failed its ordered-slot count check.',
    };
  }

  return {
    enabled,
    status: 'deterministic-pool',
    branchKey,
    checkpoint,
    poolKey: branch.poolKey,
    pool,
    note: checkpoint + ' checkpoint · ' + pool.count.toLocaleString() +
      ' ordered slots. Formula matched the tested starting and post-Misty observations.',
  };
}

export type ScaledMappingResult =
  | {
      status: 'mapped';
      predictedSpeciesId: number;
      slot: number;
      verification: 'EMPIRICALLY VERIFIED';
      reason: string;
    }
  | {
      status: 'unknown';
      predictedSpeciesId: null;
      slot: null;
      verification: 'NOT VERIFIED';
      reason: string;
    };

/** Applies the verified Trainer ID/species-ID slot formula to the active Scaled pool. */
export function mapScaledSpecies(
  originalSpeciesId: number,
  trainerId: number,
  pool: SpeciesPool | null,
): ScaledMappingResult {
  if (
    !pool ||
    !pool.count ||
    pool.speciesIds.length !== pool.count ||
    !Number.isInteger(originalSpeciesId) ||
    originalSpeciesId <= 0 ||
    !Number.isInteger(trainerId)
  ) {
    return {
      status: 'unknown',
      predictedSpeciesId: null,
      slot: null,
      verification: 'NOT VERIFIED',
      reason: 'A valid species ID, Trainer ID, and ordered progression pool are required.',
    };
  }

  const slot =
    (Math.imul(originalSpeciesId, trainerId >>> 0) >>> 0) % pool.count;
  const predictedSpeciesId = pool.speciesIds[slot];

  if (!Number.isInteger(predictedSpeciesId) || predictedSpeciesId <= 0) {
    return {
      status: 'unknown',
      predictedSpeciesId: null,
      slot: null,
      verification: 'NOT VERIFIED',
      reason: 'The selected ordered pool slot is invalid.',
    };
  }

  return {
    status: 'mapped',
    predictedSpeciesId,
    slot,
    verification: 'EMPIRICALLY VERIFIED',
    reason:
      'Matched the tested wild-encounter observations and two Day Care hatch observations at the starting and post-Misty checkpoints. Later checkpoints are not independently verified.',
  };
}

export type ScaledCandidate = {
  id: 'fnv1a-stage' | 'xorshift-seed' | 'species-hash';
  label: string;
  caveat: string;
  slot: number;
  speciesId: number;
};

/** Test-only generic hypotheses. Never used by production predictions. */
export function evaluateScaledCandidates(
  trainerId: number,
  checkpoint: string,
  originalSpeciesId: number,
  pool: SpeciesPool,
): ScaledCandidate[] {
  if (!pool.count || pool.speciesIds.length !== pool.count) return [];

  const salt = checkpoint
    .split('')
    .reduce((sum, char) => sum + char.charCodeAt(0), 0) >>> 0;
  const input = (trainerId >>> 0) + '|' + checkpoint + '|' + originalSpeciesId;

  let fnv = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    fnv ^= input.charCodeAt(i);
    fnv = Math.imul(fnv, 0x01000193) >>> 0;
  }

  let xor = (trainerId >>> 0) ^ (originalSpeciesId >>> 0) ^ salt;
  if (!xor) xor = 0x6d2b79f5;
  xor ^= xor << 13;
  xor ^= xor >>> 17;
  xor ^= xor << 5;
  xor >>>= 0;

  let hash = (originalSpeciesId >>> 0) ^ 0x9e3779b9;
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d) >>> 0;
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b) >>> 0;
  hash ^= hash >>> 16;
  hash >>>= 0;

  const candidates = [
    {
      id: 'fnv1a-stage' as const,
      label: 'FNV-1a hash: Trainer ID + checkpoint + species',
      caveat: 'Generic string-hash hypothesis; no ROM evidence.',
      value: fnv,
    },
    {
      id: 'xorshift-seed' as const,
      label: 'Xorshift32 seeded by XOR of Trainer ID, checkpoint, species',
      caveat: 'Generic PRNG-seed hypothesis; no ROM evidence.',
      value: xor,
    },
    {
      id: 'species-hash' as const,
      label: 'Species-only integer hash',
      caveat: 'Tests whether mapping ignores Trainer ID and checkpoint.',
      value: hash,
    },
  ];

  return candidates.map((candidate) => {
    const slot = candidate.value % pool.count;
    return {
      id: candidate.id,
      label: candidate.label,
      caveat: candidate.caveat,
      slot,
      speciesId: pool.speciesIds[slot],
    };
  });
}
