/**
 * Explicit move-legality gate for Team Check.
 *
 * This module deliberately does not infer Radical Red's randomized learnset.
 * The caller must supply the resolved move IDs from the active save/run and
 * the TMs actually obtainable by the current campaign checkpoint.
 */
export type TeamCheckMoveSource = 'level-up' | 'relearner' | 'tm';

export type TeamCheckMoveCandidate = {
  moveId: string;
  source: TeamCheckMoveSource;
  requiredLevel?: number;
  tmId?: string;
  maxPp: number;
};

export type TeamCheckMoveAvailability = {
  levelCap: number;
  duringEliteFour: boolean;
  /** Resolved level-up moves for this Pokémon, after applying randomizer rules. */
  levelUpMoves: Array<{ moveId: string; requiredLevel: number; maxPp: number }>;
  /** Moves the in-game relearner can currently teach; caller resolves this from game data. */
  relearnerMoves: Array<{ moveId: string; maxPp: number }>;
  /** Exact moves already prepared before entering the Elite Four. */
  lockedPreparedMoves?: Array<{ moveId: string; maxPp: number }>;
  /** TMs actually obtained/unlocked by this campaign checkpoint. */
  availableTmMoves: Array<{ moveId: string; tmId: string; maxPp: number }>;
};

export type TeamCheckMoveSet = {
  moveIds: string[];
  pp: Record<string, number>;
  maxPp: Record<string, number>;
};

function validMove(moveId: string, maxPp: number): boolean {
  return moveId.trim().length > 0 && Number.isInteger(maxPp) && maxPp > 0;
}

const HARDCORE_BANNED_MOVE_IDS = new Set([
  'aquastep', 'fellstinger', 'flamecharge', 'poweruppunch', 'scaleshot', 'skullbash', 'trailblaze',
  'chargebeam', 'electroshot', 'esperwing', 'fierydance', 'mete beam'.replace(/\s/g, ''), 'spitup', 'torchsong',
  'acidarmor', 'agility', 'amnesia', 'autotomize', 'barrier', 'bellydrum', 'bulkup', 'calmmind',
  'coaching', 'coil', 'cosmicpower', 'cottonguard', 'curse', 'defensecurl', 'dragondance',
  'filletaway', 'geomancy', 'growth', 'harden', 'honeclaws', 'howl', 'irondefense', 'meditate',
  'nastyplot', 'noretreat', 'quiverdance', 'rockpolish', 'shellsmash', 'shiftgear', 'stockpile',
  'swallow', 'swordsdance', 'tailglow', 'tailwind', 'tidyup', 'victorydance', 'withdraw', 'workup',
  'chillyreception', 'electricterrain', 'grassyterrain', 'mistyterrain', 'psychicterrain',
  'raindance', 'sandstorm', 'snowscape', 'sunnyday', 'trickroom',
  'spikes', 'stealthrock', 'stickyweb', 'toxicspikes',
]);

export function isHardcoreBannedMove(moveId: string): boolean {
  return HARDCORE_BANNED_MOVE_IDS.has(moveId.toLowerCase().replace(/[^a-z0-9]/g, ''));
}

/**
 * Return only moves legal at this checkpoint.
 * During the Elite Four, relearner access is disabled; already prepared moves
 * remain legal, but the caller must pass only the current prepared four.
 */
export function getLegalMoveCandidates(
  availability: TeamCheckMoveAvailability,
): TeamCheckMoveCandidate[] {
  if (!Number.isFinite(availability.levelCap) || availability.levelCap < 1) {
    throw new RangeError('A valid campaign level cap is required');
  }

  const candidates: TeamCheckMoveCandidate[] = [];
  const seen = new Set<string>();
  const add = (candidate: TeamCheckMoveCandidate) => {
    if (!validMove(candidate.moveId, candidate.maxPp) ||
        isHardcoreBannedMove(candidate.moveId) || seen.has(candidate.moveId)) return;
    seen.add(candidate.moveId);
    candidates.push(candidate);
  };

  if (availability.duringEliteFour) {
    for (const move of availability.lockedPreparedMoves ?? []) {
      add({ moveId: move.moveId, source: 'level-up', maxPp: move.maxPp });
    }
    return candidates;
  }

  for (const move of availability.levelUpMoves) {
    if (Number.isInteger(move.requiredLevel) && move.requiredLevel <= availability.levelCap) {
      add({ moveId: move.moveId, source: 'level-up', requiredLevel: move.requiredLevel, maxPp: move.maxPp });
    }
  }

  for (const move of availability.relearnerMoves) {
    add({ moveId: move.moveId, source: 'relearner', maxPp: move.maxPp });
  }

  for (const move of availability.availableTmMoves) {
    if (move.tmId.trim()) add({ moveId: move.moveId, source: 'tm', tmId: move.tmId, maxPp: move.maxPp });
  }

  return candidates;
}

/**
 * Validate a prepared moveset. Four slots maximum; duplicate move slots are
 * rejected. A supplied candidate list is the authority for what is legal.
 */
export function createLegalMoveSet(
  selectedMoveIds: string[],
  legalCandidates: TeamCheckMoveCandidate[],
): TeamCheckMoveSet {
  if (selectedMoveIds.length > 4) throw new RangeError('A Pokémon cannot prepare more than four moves');
  if (new Set(selectedMoveIds).size !== selectedMoveIds.length) {
    throw new Error('A Pokémon cannot occupy two move slots with the same move');
  }
  const byId = new Map(legalCandidates.map((candidate) => [candidate.moveId, candidate]));
  const pp: Record<string, number> = {};
  const maxPp: Record<string, number> = {};

  for (const moveId of selectedMoveIds) {
    const candidate = byId.get(moveId);
    if (!candidate) throw new Error('Selected move is not legal at this campaign checkpoint: ' + moveId);
    pp[moveId] = candidate.maxPp;
    maxPp[moveId] = candidate.maxPp;
  }

  return { moveIds: [...selectedMoveIds], pp, maxPp };
}

/** Revalidate a prepared moveset against a later checkpoint without changing it. */
export function isPreparedMoveSetLegal(
  preparedMoveIds: string[],
  legalCandidates: TeamCheckMoveCandidate[],
): boolean {
  if (preparedMoveIds.length > 4 || new Set(preparedMoveIds).size !== preparedMoveIds.length) return false;
  const legalIds = new Set(legalCandidates.map((candidate) => candidate.moveId));
  return preparedMoveIds.every((moveId) => legalIds.has(moveId));
}
