/**
 * Explicit player Pokémon battle profiles for Team Check.
 *
 * Simulation-default profiles are built from the app's Radical Red data and
 * active run randomizer mapping. They do not claim to represent a captured
 * Pokémon's exact in-game IVs, EVs, nature, moves or PP. Manual profiles remain
 * available as optional overrides.
 */
export const TEAM_CHECK_PLAYER_PROFILE_VERSION = 1 as const;
export const TEAM_CHECK_PLAYER_PROFILE_STORAGE_KEY = 'rr-team-check-player-profiles-v1';

export type TeamCheckStatKey = 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe';
export type TeamCheckStatValues = Record<TeamCheckStatKey, number>;

export type TeamCheckPlayerMove = {
  id: string;
  /** Maximum PP after the saved PP-Up count is applied. */
  maxPp: number;
  /** Optional remaining PP; simulation defaults start with fresh PP. */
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
  // Automatic profiles deliberately leave moves empty: the campaign runner
  // builds the legal randomized move pool from the active run mapping at each
  // checkpoint and optimizes the four equipped moves itself.
  if (profile.verifiedFrom !== 'simulation-default' &&
      (!Array.isArray(profile.moves) || profile.moves.length < 1 || profile.moves.length > 4)) {
    missing.push('1–4 legal moves available by the opening battle cap');
  }
  return { ready: missing.length === 0, missing };
}

export type TeamCheckSaveSpeciesMatch = {
  speciesDexNumber: number;
};

export type TeamCheckRosterSpeciesMatch = {
  id: string;
  speciesId: number;
  ancestorId: number;
};

/**
 * Match Nuzlocke captures to the current party/box records in the uploaded
 * save. Exact internal species IDs take priority. If a captured Pokémon has
 * evolved, allow a family match only when exactly one unclaimed save record
 * and one unmatched roster entry share that evolution ancestor. Ambiguous
 * matches are deliberately left unmatched rather than assigning another
 * Pokémon's stats, moves or ability.
 */
export function matchTeamCheckSavedPokemon(
  roster: TeamCheckRosterSpeciesMatch[],
  savedPokemon: TeamCheckSaveSpeciesMatch[],
  speciesById: ReadonlyMap<number, { ancestorId: number }>,
): Map<string, number> {
  const matches = new Map<string, number>();
  const usedSaved = new Set<number>();
  const unmatched: TeamCheckRosterSpeciesMatch[] = [];

  for (const entry of roster) {
    const exact = savedPokemon
      .map((pokemon, index) => ({ pokemon, index }))
      .filter(({ pokemon, index }) => !usedSaved.has(index) && pokemon.speciesDexNumber === entry.speciesId);
    if (exact.length === 1) {
      matches.set(entry.id, exact[0].index);
      usedSaved.add(exact[0].index);
    } else {
      unmatched.push(entry);
    }
  }

  for (const entry of unmatched) {
    const familySaved = savedPokemon
      .map((pokemon, index) => ({ pokemon, index, species: speciesById.get(pokemon.speciesDexNumber) }))
      .filter(({ index, species }) => !usedSaved.has(index) && species?.ancestorId === entry.ancestorId);
    const familyRoster = unmatched.filter((candidate) =>
      !matches.has(candidate.id) && candidate.ancestorId === entry.ancestorId,
    );
    if (familySaved.length === 1 && familyRoster.length === 1) {
      matches.set(entry.id, familySaved[0].index);
      usedSaved.add(familySaved[0].index);
    }
  }

  return matches;
}
