import movePools from '@/data/move-randomization-pools.json';

export type LearnsetRecord = {
  l?: [number, number][];
  t?: number[];
  u?: number[];
  e?: number[];
};

type MovePools = {
  normal: number[];
  restricted: number[];
};

const pools = movePools as MovePools;

/**
 * Mirrors Radical Red Dex's tryRandomizeMove() algorithm.
 * Keep JavaScript Number multiplication and remainder semantics: Math.imul()
 * produces different results and will not match the game.
 */
export function randomizeLearnsetMove(
  moveId: number,
  speciesId: number,
  trainerId: number,
  restricted: boolean,
): number {
  // The original Dex preserves empty moves and Struggle (0xA5).
  if (moveId === 0 || moveId === 0xa5) return moveId;

  const trainedId = Math.max(1, trainerId >>> 0);
  const pool = restricted ? pools.restricted : pools.normal;
  const product = (trainedId * speciesId * moveId) % 0x100000000;
  return pool[product % pool.length] ?? moveId;
}

/** Maps every learnset category using the species' Radical Red internal ID. */
export function getMappedLearnset(
  record: LearnsetRecord | undefined,
  speciesId: number,
  trainerId: number,
  randomize: boolean,
  restricted: boolean,
): LearnsetRecord | undefined {
  if (!record || !randomize) return record;

  return {
    ...record,
    l: record.l?.map(([moveId, level]) => [
      randomizeLearnsetMove(moveId, speciesId, trainerId, restricted),
      level,
    ] as [number, number]),
    t: record.t?.map((moveId) =>
      randomizeLearnsetMove(moveId, speciesId, trainerId, restricted),
    ),
    u: record.u?.map((moveId) =>
      randomizeLearnsetMove(moveId, speciesId, trainerId, restricted),
    ),
    e: record.e?.map((moveId) =>
      randomizeLearnsetMove(moveId, speciesId, trainerId, restricted),
    ),
  };
}
