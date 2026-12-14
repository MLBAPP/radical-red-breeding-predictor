export const POOL_RESTRICTED: readonly number[];
export const POOL_NORMAL: readonly number[];

export function randomizeAbility(
  originalAbility: number,
  speciesId: number,
  trainerId: number,
  pool?: readonly number[],
): number;

export function trainerIdFromParts(tid: number, sid: number): number;
