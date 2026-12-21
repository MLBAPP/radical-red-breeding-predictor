/**
 * Explicit player Pokémon battle profiles for Team Check.
 *
 * The save parser currently cannot extract party/box battle details. This
 * store therefore accepts only values explicitly entered or supplied by a
 * future verified save decoder; it never fills in default IVs, EVs, ability,
 * nature, or randomized moves.
 */
export const TEAM_CHECK_PLAYER_PROFILE_VERSION = 1 as const;
export const TEAM_CHECK_PLAYER_PROFILE_STORAGE_KEY = 'rr-team-check-player-profiles-v1';

export type TeamCheckStatKey = 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe';
export type TeamCheckStatValues = Record<TeamCheckStatKey, number>;

export type TeamCheckPlayerMove = {
  id: string;
  /** Exact in-game PP after PP Ups/Max, not a guessed base value. */
  maxPp: number;
  /** Remaining PP decoded from the active save; omitted for manual profiles. */
  currentPp?: number;
};

export type TeamCheckPlayerProfile = {
  /** Stable Nuzlocke encounter route ID, scoped to the active save. */
  rosterEntryId: string;
  speciesId: number;
  nickname?: string;
  level: number;
  nature: string;
  /** Current randomized ability shown in-game. */
  ability: string;
  abilitySlot?: 'Primary' | 'Secondary' | 'Hidden';
  /** Optional held item currently equipped in-game. */
  heldItem?: string | null;
  ivs: TeamCheckStatValues;
  evs: TeamCheckStatValues;
  moves: TeamCheckPlayerMove[];
  /** Optional form/variant label when species alone is insufficient. */
  form?: string;
  verifiedFrom: 'manual-entry' | 'verified-save-decoder' | 'simulation-default';
  updatedAt: number;
};

export type TeamCheckPlayerProfileEnvelope = {
  version: typeof TEAM_CHECK_PLAYER_PROFILE_VERSION;
  saveId: string;
  profiles: Record<string, TeamCheckPlayerProfile>;
};

const STAT_KEYS: TeamCheckStatKey[] = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isStatValues(value: unknown, max: number): value is TeamCheckStatValues {
  return isRecord(value) && STAT_KEYS.every((key) =>
    Number.isInteger(value[key]) && Number(value[key]) >= 0 && Number(value[key]) <= max
  );
}

export function validateTeamCheckPlayerProfile(value: unknown): value is TeamCheckPlayerProfile {
  if (!isRecord(value)) return false;
  if (typeof value.rosterEntryId !== 'string' || !value.rosterEntryId.trim()) return false;
  if (!Number.isInteger(value.speciesId) || Number(value.speciesId) <= 0) return false;
  if (!Number.isInteger(value.level) || Number(value.level) < 1 || Number(value.level) > 100) return false;
  if (typeof value.nature !== 'string' || !value.nature.trim()) return false;
  if (typeof value.ability !== 'string' || !value.ability.trim()) return false;
  if (value.abilitySlot !== undefined && value.abilitySlot !== 'Primary' && value.abilitySlot !== 'Secondary' && value.abilitySlot !== 'Hidden') return false;
  if (!isStatValues(value.ivs, 31) || !isStatValues(value.evs, 252)) return false;
  const evs = value.evs as TeamCheckStatValues;
  if (STAT_KEYS.reduce((sum, key) => sum + evs[key], 0) > 510) return false;
  if (!Array.isArray(value.moves) || value.moves.length > 4) return false;
  const moveIds = new Set<string>();
  for (const move of value.moves) {
    if (!isRecord(move) || typeof move.id !== 'string' || !move.id.trim() ||
        !Number.isInteger(move.maxPp) || Number(move.maxPp) < 1 ||
        (move.currentPp !== undefined && (!Number.isInteger(move.currentPp) || Number(move.currentPp) < 0 || Number(move.currentPp) > Number(move.maxPp)))) return false;
    if (moveIds.has(move.id)) return false;
    moveIds.add(move.id);
  }
  if (value.verifiedFrom !== 'manual-entry' && value.verifiedFrom !== 'verified-save-decoder' && value.verifiedFrom !== 'simulation-default') return false;
  if (!Number.isFinite(value.updatedAt) || Number(value.updatedAt) < 0) return false;
  if (value.nickname !== undefined && typeof value.nickname !== 'string') return false;
  if (value.form !== undefined && typeof value.form !== 'string') return false;
  if (value.heldItem !== undefined && value.heldItem !== null && typeof value.heldItem !== 'string') return false;
  return true;
}

/** Parse only profiles belonging to the currently loaded save. */
export function readTeamCheckPlayerProfiles(
  raw: string | null | undefined,
  activeSaveId: string,
): Record<string, TeamCheckPlayerProfile> {
  if (!raw || !activeSaveId) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== TEAM_CHECK_PLAYER_PROFILE_VERSION ||
        parsed.saveId !== activeSaveId || !isRecord(parsed.profiles)) return {};
    const result: Record<string, TeamCheckPlayerProfile> = {};
    for (const [key, profile] of Object.entries(parsed.profiles)) {
      if (validateTeamCheckPlayerProfile(profile) && key === profile.rosterEntryId) {
        result[key] = profile;
      }
    }
    return result;
  } catch {
    return {};
  }
}

/** Build a save-scoped envelope after validating every profile. */
export function createTeamCheckPlayerProfileEnvelope(
  saveId: string,
  profiles: Record<string, TeamCheckPlayerProfile>,
): TeamCheckPlayerProfileEnvelope {
  if (!saveId.trim()) throw new Error('An active save ID is required');
  const validated: Record<string, TeamCheckPlayerProfile> = {};
  for (const [key, profile] of Object.entries(profiles)) {
    if (key !== profile.rosterEntryId || !validateTeamCheckPlayerProfile(profile)) {
      throw new Error('Invalid player battle profile: ' + key);
    }
    validated[key] = {
      ...profile,
      ivs: { ...profile.ivs },
      evs: { ...profile.evs },
      moves: profile.moves.map((move) => ({ ...move })),
    };
  }
  return { version: TEAM_CHECK_PLAYER_PROFILE_VERSION, saveId, profiles: validated };
}

/** Serialize validated profiles; callers persist this string in local storage. */
export function serializeTeamCheckPlayerProfiles(
  saveId: string,
  profiles: Record<string, TeamCheckPlayerProfile>,
): string {
  return JSON.stringify(createTeamCheckPlayerProfileEnvelope(saveId, profiles));
}

/** Return the exact missing inputs that prevent a profile from entering battle simulation. */
export function getPlayerProfileReadiness(profile: TeamCheckPlayerProfile | undefined): {
  ready: boolean;
  missing: string[];
} {
  if (!profile || !validateTeamCheckPlayerProfile(profile)) {
    return { ready: false, missing: ['species/form', 'level', 'nature', 'randomized ability', 'IVs', 'EVs'] };
  }
  const missing: string[] = [];
  if (!Array.isArray(profile.moves) || profile.moves.length < 1 || profile.moves.length > 4) {
    missing.push('1–4 legal moves available by the opening battle cap');
  }
  return { ready: missing.length === 0, missing };
}
