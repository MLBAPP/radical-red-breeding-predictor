import { selectRandomizerSpeciesPool, type RandomizerMetadata } from './breeding-engine';
import randomizerMetadata from '@/data/randomizer-metadata.json';
import { buildPreBrendanResearchPool } from './run-data';
import { getTeamCheckMoveAvailability } from './team-check-move-pool';
import {
  simulateRadicalRedBattle,
  toRadicalRedOpponentSet,
  toRadicalRedPlayerSet,
  type RadicalRedBattleOutcome,
  type RadicalRedChoicePolicy,
} from './team-check-sim-engine';
import { chooseRadicalRedPlayerAction, chooseRadicalRedTrainerAction } from './team-check-ai-policy';
import { getVerifiedOpponentRecord } from './team-check-data';
import { rrDex } from '@/vendor/rrshowdown/gen9rr';

import type {
  PreBrendanResearchPool,
  PreBrendanResearchSpecies,
} from './run-data';

export type ResearchTeamObjective =
  | 'balanced-coverage'
  | 'fast-physical'
  | 'fast-special'
  | 'slow-bulk'
  | 'physical-wall'
  | 'special-wall'
  | 'immunity-switch'
  | 'ability-interactions';

export type ResearchTeamMember = {
  speciesId: number;
  speciesName: string;
  types: string[];
  abilitySlot: 'Primary' | 'Secondary' | 'Hidden' | null;
  abilityName: string | null;
};

export type ResearchTeamCoverage = {
  types: string[];
  fastCount: number;
  slowCount: number;
  physicalCount: number;
  specialCount: number;
  physicalWallCount: number;
  specialWallCount: number;
  randomizedAbilities: string[];
};

export type ResearchTeamVariant = {
  id: string;
  label: string;
  objective: ResearchTeamObjective;
  purpose: string;
  members: ResearchTeamMember[];
  coverage: ResearchTeamCoverage;
};

export type PreBrendanResearchTeamSet = {
  poolSpeciesCount: number;
  coverageTeams: ResearchTeamVariant[];
  profileTeams: ResearchTeamVariant[];
};

export type PreBrendanResearchRunContext = {
  ready: boolean;
  trainerId: number;
  speciesRandomizer: boolean;
  scaledSpeciesRandomizer: boolean;
  learnsetRandomizer: boolean;
  abilityRandomizer: boolean;
  restricted: boolean;
  hardcore: boolean;
  getAbilityPredictionForSpecies: (speciesId: number) => import('./ability-randomizer').AbilityPrediction | null;
};

export type PreBrendanResearchMatrix = {
  randomizerPoolKey: string;
  pool: PreBrendanResearchPool;
  teams: PreBrendanResearchTeamSet;
};

/**
 * Builds the research matrix from the currently loaded and confirmed save.
 * It refuses scaled-species profiles because that mapping is not verified.
 */
export function buildPreBrendanResearchMatrix(
  runData: PreBrendanResearchRunContext,
): PreBrendanResearchMatrix {
  if (!runData.ready) {
    throw new Error('Confirm the Radical Red 4.1 save profile before building the Brendan research matrix.');
  }
  if (!runData.speciesRandomizer) {
    throw new Error('The standard Species Randomizer must be enabled for the pre-Brendan research pool.');
  }
  if (runData.scaledSpeciesRandomizer) {
    throw new Error('Scaled Species Randomizer mapping is not verified for this research matrix.');
  }
  if (runData.abilityRandomizer && !runData.restricted) {
    throw new Error('Only the Restricted Ability Randomizer pool is currently verified for this research matrix.');
  }
  const selectedPool = selectRandomizerSpeciesPool(
    randomizerMetadata as RandomizerMetadata,
  );
  if (!selectedPool) {
    throw new Error('The verified standard Radical Red species randomizer pool is unavailable.');
  }
  const pool = buildPreBrendanResearchPool(
    runData.trainerId,
    selectedPool.pool,
    runData.getAbilityPredictionForSpecies,
  );
  if (runData.abilityRandomizer && pool.species.some(
    (entry) => !entry.abilityPrediction?.isVerifiedForSave,
  )) {
    throw new Error('Save-verified randomized abilities are unavailable for one or more pre-Brendan species.');
  }
  return {
    randomizerPoolKey: selectedPool.key,
    pool,
    teams: buildPreBrendanResearchTeams(pool),
  };
}

export type ResearchBattleTeam = {
  id: string;
  label: string;
  objective: ResearchTeamObjective;
  trainerIndexId: 'rr41-002';
  levelCap: 16;
  sets: ReturnType<typeof toRadicalRedPlayerSet>[];
};

type ResearchMoveCandidate = {
  moveId: string;
  maxPp: number;
  move: any;
};

function selectResearchMoves(
  availableMoves: Array<{ moveId: string; maxPp: number }>,
  objective: ResearchTeamObjective,
): Array<{ moveId: string; maxPp: number }> {
  const candidates: ResearchMoveCandidate[] = [];
  const seen = new Set<string>();
  for (const candidate of availableMoves) {
    if (seen.has(candidate.moveId)) continue;
    seen.add(candidate.moveId);
    const move = rrDex.moves.get(candidate.moveId);
    if (move?.exists) candidates.push({ ...candidate, move });
  }
  const selected: ResearchMoveCandidate[] = [];
  const add = (candidate: ResearchMoveCandidate | undefined) => {
    if (candidate && selected.length < 4 &&
        !selected.some((entry) => entry.moveId === candidate.moveId)) {
      selected.push(candidate);
    }
  };
  const pick = (predicate: (candidate: ResearchMoveCandidate) => boolean) => {
    add(candidates
      .filter((candidate) => predicate(candidate) &&
        !selected.some((entry) => entry.moveId === candidate.moveId))
      .sort((a, b) =>
        Number(b.move.basePower ?? 0) - Number(a.move.basePower ?? 0) ||
        a.moveId.localeCompare(b.moveId),
      )[0]);
  };
  const damaging = (candidate: ResearchMoveCandidate) =>
    candidate.move.category === 'Physical' || candidate.move.category === 'Special';
  const status = (candidate: ResearchMoveCandidate) => candidate.move.category === 'Status';

  switch (objective) {
    case 'fast-physical':
      pick((candidate) => candidate.move.category === 'Physical');
      pick((candidate) => damaging(candidate) && Number(candidate.move.priority ?? 0) > 0);
      pick(status);
      pick((candidate) => damaging(candidate) && !selected.some((entry) => entry.move.type === candidate.move.type));
      break;
    case 'fast-special':
      pick((candidate) => candidate.move.category === 'Special');
      pick((candidate) => damaging(candidate) && Number(candidate.move.priority ?? 0) > 0);
      pick(status);
      pick((candidate) => damaging(candidate) && !selected.some((entry) => entry.move.type === candidate.move.type));
      break;
    case 'slow-bulk':
      pick((candidate) => status(candidate) && Boolean(candidate.move.heal));
      pick((candidate) => status(candidate) && Boolean(candidate.move.boosts));
      pick(status);
      pick(damaging);
      break;
    case 'physical-wall':
      pick((candidate) => status(candidate) && Boolean(candidate.move.heal));
      pick(status);
      pick((candidate) => candidate.move.category === 'Physical');
      pick((candidate) => candidate.move.category === 'Special');
      break;
    case 'special-wall':
      pick((candidate) => status(candidate) && Boolean(candidate.move.heal));
      pick(status);
      pick((candidate) => candidate.move.category === 'Special');
      pick((candidate) => candidate.move.category === 'Physical');
      break;
    case 'immunity-switch':
      pick((candidate) => damaging(candidate) &&
        ['Fire', 'Water', 'Electric', 'Grass', 'Ground'].includes(candidate.move.type));
      pick(status);
      pick((candidate) => damaging(candidate) && Boolean(candidate.move.flags?.contact));
      pick(damaging);
      break;
    case 'ability-interactions':
      pick((candidate) => Boolean(
        candidate.move.flags?.contact || candidate.move.flags?.powder ||
        candidate.move.flags?.sound || candidate.move.flags?.bullet,
      ));
      pick(status);
      pick((candidate) => damaging(candidate) && Number(candidate.move.priority ?? 0) > 0);
      pick(damaging);
      break;
    case 'balanced-coverage':
      pick((candidate) => candidate.move.category === 'Physical');
      pick((candidate) => candidate.move.category === 'Special');
      pick(status);
      pick((candidate) => damaging(candidate) && Number(candidate.move.priority ?? 0) > 0);
      break;
  }
  for (const candidate of candidates
    .filter((entry) => !selected.some((chosen) => chosen.moveId === entry.moveId))
    .sort((a, b) =>
      Number(b.move.basePower ?? 0) - Number(a.move.basePower ?? 0) ||
      a.moveId.localeCompare(b.moveId),
    )) {
    add(candidate);
    if (selected.length >= 4) break;
  }
  return selected.map(({ moveId, maxPp }) => ({ moveId, maxPp }));
}

/**
 * Resolves every generated research team into legal level-16 Radical Red
 * battle sets using the current save's move-randomizer and ability mappings.
 * These are research-only rosters; they never replace the captured Nuzlocke
 * party used by normal Team Check.
 */
export function buildPreBrendanResearchBattleSets(
  matrix: PreBrendanResearchMatrix,
  runData: PreBrendanResearchRunContext,
): ResearchBattleTeam[] {
  const teams = [...matrix.teams.coverageTeams, ...matrix.teams.profileTeams];
  return teams.map((team) => ({
    id: team.id,
    label: team.label,
    objective: team.objective,
    trainerIndexId: 'rr41-002',
    levelCap: 16,
    sets: team.members.map((member, memberIndex) => {
      const availability = getTeamCheckMoveAvailability({
        speciesName: member.speciesName,
        speciesId: member.speciesId,
        trainerId: runData.trainerId,
        restricted: runData.restricted,
        learnsetRandomizer: runData.learnsetRandomizer,
        levelCap: 16,
        trainerOrder: 2,
        routeChoice: 'west',
      });
      const availableMoves = [
        ...availability.levelUpMoves,
        ...availability.relearnerMoves,
        ...availability.availableTmMoves,
      ];
      const moves = selectResearchMoves(availableMoves, team.objective);
      if (!moves.length) {
        throw new Error('No legal pre-Brendan moves are available for ' + member.speciesName);
      }
      if (!member.abilityName) {
        throw new Error('No save-verified ability is available for research species ' + member.speciesName);
      }
      return toRadicalRedPlayerSet({
        id: team.id + '-' + member.speciesId + '-' + memberIndex,
        species: member.speciesName,
        level: 16,
        nature: 'Hardy',
        ability: member.abilityName,
        heldItem: null,
        moves: moves.map((move) => ({ id: move.moveId, maxPp: move.maxPp })),
        evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
        ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
      });
    }),
  }));
}

export type BrendanResearchSimulationOptions = {
  seed?: number[];
  captureLog?: boolean;
  choosePlayerAction?: RadicalRedChoicePolicy;
  chooseOpponentAction?: RadicalRedChoicePolicy;
  maxRequests?: number;
  timeoutMs?: number;
};

export type BrendanResearchSimulationResult = {
  teamId: string;
  label: string;
  trainerIndexId: 'rr41-002';
  outcome: RadicalRedBattleOutcome;
};

/**
 * Runs one research roster against the source-verified Brendan team.
 * This tests our simulator's current AI policy; it is not a substitute for
 * observing the actual game AI in Pizza Boy or the mGBA live viewer.
 */
function researchSeedForTeam(teamId: string): number[] {
  let hash = 2166136261;
  for (let index = 0; index < teamId.length; index += 1) {
    hash = Math.imul(hash ^ teamId.charCodeAt(index), 16777619) >>> 0;
  }
  return [
    hash,
    (hash ^ 0x9e3779b9) >>> 0,
    (hash ^ 0x85ebca6b) >>> 0,
    (hash ^ 0xc2b2ae35) >>> 0,
  ];
}

export async function simulatePreBrendanResearchTeam(
  team: ResearchBattleTeam,
  options: BrendanResearchSimulationOptions = {},
): Promise<BrendanResearchSimulationResult> {
  const opponent = getVerifiedOpponentRecord(team.trainerIndexId);
  if (!opponent) {
    throw new Error('A single verified Brendan team record is required for this research battle.');
  }
  if (opponent.battleEffects.length) {
    throw new Error('Brendan has battle effects that this research runner does not yet apply.');
  }
  const opponentTeam = opponent.team.map((pokemon) =>
    toRadicalRedOpponentSet(pokemon, opponent.levelCap, opponent.trainerIndexId),
  );
  const outcome = await simulateRadicalRedBattle(team.sets, opponentTeam, {
    gameType: 'singles',
    seed: options.seed ?? researchSeedForTeam(team.id),
    choosePlayerAction: options.choosePlayerAction ?? chooseRadicalRedPlayerAction,
    chooseOpponentAction: options.chooseOpponentAction ?? chooseRadicalRedTrainerAction,
    captureLog: options.captureLog ?? true,
    maxRequests: options.maxRequests,
    timeoutMs: options.timeoutMs,
  });
  return {
    teamId: team.id,
    label: team.label,
    trainerIndexId: team.trainerIndexId,
    outcome,
  };
}

const TEAM_SIZE = 6;
const IMMUNITY_TYPES = new Set(['Normal', 'Flying', 'Ghost', 'Dark', 'Ground', 'Steel']);
const SWITCH_ABILITIES = new Set([
  'Levitate', 'Flash Fire', 'Water Absorb', 'Volt Absorb', 'Sap Sipper',
  'Storm Drain', 'Lightning Rod', 'Motor Drive', 'Dry Skin', 'Earth Eater',
  'Well-Baked Body', 'Intimidate', 'Unaware', 'Magic Bounce', 'Regenerator',
  'Natural Cure', 'Prankster', 'Speed Boost', 'Swift Swim', 'Chlorophyll',
  'Sand Rush', 'Slush Rush', 'Surge Surfer',
]);

function statsOf(species: PreBrendanResearchSpecies) {
  return species.baseStats ?? {
    hp: 1, attack: 1, defense: 1, specialAttack: 1, specialDefense: 1, speed: 1,
  };
}

function rolesOf(species: PreBrendanResearchSpecies) {
  const stats = statsOf(species);
  return {
    fast: stats.speed >= 100,
    slow: stats.speed <= 60,
    physical: stats.attack >= 80 && stats.attack >= stats.specialAttack + 15,
    special: stats.specialAttack >= 80 && stats.specialAttack >= stats.attack + 15,
    physicalWall: stats.defense >= 100,
    specialWall: stats.specialDefense >= 100,
  };
}

function abilityNamesOf(species: PreBrendanResearchSpecies): string[] {
  return (species.abilityPrediction?.slots ?? [])
    .map((slot) => slot.randomizedName)
    .filter((name): name is string => Boolean(name));
}

function scoreCandidate(
  candidate: PreBrendanResearchSpecies,
  selected: PreBrendanResearchSpecies[],
  objective: ResearchTeamObjective,
): number {
  const stats = statsOf(candidate);
  const roles = rolesOf(candidate);
  const selectedTypes = new Set(selected.flatMap((entry) => entry.types));
  const newTypes = candidate.types.filter((type) => !selectedTypes.has(type)).length;
  const selectedRoles = selected.map(rolesOf);
  const hasRole = (key: keyof ReturnType<typeof rolesOf>) =>
    selectedRoles.some((role) => role[key]);
  const selectedAbilities = new Set(selected.flatMap(abilityNamesOf));
  const newAbilities = abilityNamesOf(candidate).filter((name) => !selectedAbilities.has(name)).length;

  let score = newTypes * 5 + newAbilities * 1.5;
  switch (objective) {
    case 'fast-physical':
      score += stats.speed * 0.08 + stats.attack * 0.07 + (roles.fast ? 8 : 0) + (roles.physical ? 8 : 0);
      break;
    case 'fast-special':
      score += stats.speed * 0.08 + stats.specialAttack * 0.07 + (roles.fast ? 8 : 0) + (roles.special ? 8 : 0);
      break;
    case 'slow-bulk':
      score += (200 - Math.min(200, stats.speed)) * 0.06 +
        (stats.hp + stats.defense + stats.specialDefense) * 0.045 +
        (roles.slow ? 8 : 0);
      break;
    case 'physical-wall':
      score += stats.hp * 0.05 + stats.defense * 0.12 + (roles.physicalWall ? 10 : 0);
      break;
    case 'special-wall':
      score += stats.hp * 0.05 + stats.specialDefense * 0.12 + (roles.specialWall ? 10 : 0);
      break;
    case 'immunity-switch':
      score += candidate.types.filter((type) => IMMUNITY_TYPES.has(type)).length * 7 +
        abilityNamesOf(candidate).filter((name) => SWITCH_ABILITIES.has(name)).length * 10;
      break;
    case 'ability-interactions':
      score += abilityNamesOf(candidate).filter((name) => SWITCH_ABILITIES.has(name)).length * 14;
      break;
    case 'balanced-coverage':
      score += (roles.fast && !hasRole('fast') ? 5 : 0) +
        (roles.slow && !hasRole('slow') ? 5 : 0) +
        (roles.physical && !hasRole('physical') ? 5 : 0) +
        (roles.special && !hasRole('special') ? 5 : 0) +
        (roles.physicalWall && !hasRole('physicalWall') ? 4 : 0) +
        (roles.specialWall && !hasRole('specialWall') ? 4 : 0);
      if (selected.length) {
        const averageSpeed = selected.reduce((sum, entry) => sum + statsOf(entry).speed, 0) / selected.length;
        score += Math.abs(stats.speed - averageSpeed) * 0.025;
      }
      break;
  }
  return score;
}

function chooseMembers(
  candidates: PreBrendanResearchSpecies[],
  objective: ResearchTeamObjective,
  teamIndex: number,
  fillerCandidates: PreBrendanResearchSpecies[] = candidates,
): PreBrendanResearchSpecies[] {
  const selected: PreBrendanResearchSpecies[] = [];
  while (selected.length < TEAM_SIZE) {
    const remaining = candidates.filter((candidate) =>
      !selected.some((entry) => entry.speciesId === candidate.speciesId),
    );
    if (!remaining.length) break;
    const ranked = remaining.map((candidate) => ({
      candidate,
      score: scoreCandidate(candidate, selected, objective),
    })).sort((a, b) =>
      b.score - a.score || a.candidate.speciesId - b.candidate.speciesId,
    );
    selected.push(ranked[0].candidate);
  }
  // The final coverage batch can be shorter than six; fill it from the full
  // pool without duplicating a species inside the same team.
  if (selected.length < TEAM_SIZE) {
    const fillers = fillerCandidates
      .filter((candidate) => !selected.some((entry) => entry.speciesId === candidate.speciesId))
      .map((candidate) => ({
        candidate,
        score: scoreCandidate(candidate, selected, objective),
      }))
      .sort((a, b) => b.score - a.score || a.candidate.speciesId - b.candidate.speciesId);
    for (const filler of fillers) {
      if (selected.length >= TEAM_SIZE) break;
      selected.push(filler.candidate);
    }
  }
  return selected;
}

function buildVariant(
  id: string,
  label: string,
  purpose: string,
  objective: ResearchTeamObjective,
  species: PreBrendanResearchSpecies[],
  teamIndex: number,
): ResearchTeamVariant {
  const members = species.map((entry, memberIndex) => {
    const allSlots = entry.abilityPrediction?.slots ?? [];
    const randomizedSlots = allSlots.filter((slot) => Boolean(slot.randomizedName));
    const slots = randomizedSlots.length
      ? randomizedSlots
      : allSlots.filter((slot) => Boolean(slot.originalName));
    const preferred = objective === 'ability-interactions'
      ? slots.find((slot) => SWITCH_ABILITIES.has(slot.randomizedName ?? slot.originalName))
      : undefined;
    const ability = preferred ?? (slots.length
      ? slots[(teamIndex + memberIndex) % slots.length]
      : undefined);
    return {
      speciesId: entry.speciesId,
      speciesName: entry.name,
      types: entry.types,
      abilitySlot: ability?.slot ?? null,
      abilityName: ability?.randomizedName ?? ability?.originalName ?? null,
    };
  });
  const roleEntries = species.map(rolesOf);
  return {
    id,
    label,
    objective,
    purpose,
    members,
    coverage: {
      types: [...new Set(members.flatMap((member) => member.types))],
      fastCount: roleEntries.filter((role) => role.fast).length,
      slowCount: roleEntries.filter((role) => role.slow).length,
      physicalCount: roleEntries.filter((role) => role.physical).length,
      specialCount: roleEntries.filter((role) => role.special).length,
      physicalWallCount: roleEntries.filter((role) => role.physicalWall).length,
      specialWallCount: roleEntries.filter((role) => role.specialWall).length,
      randomizedAbilities: [...new Set(members.map((member) => member.abilityName).filter((name): name is string => Boolean(name)))],
    },
  };
}

/**
 * Generates a research matrix, not an optimized campaign team.
 * Coverage batches include every available species at least once; profile
 * teams deliberately vary speed, offense, defense, type immunities, and
 * save-randomized ability interactions.
 */
export function buildPreBrendanResearchTeams(
  pool: PreBrendanResearchPool,
): PreBrendanResearchTeamSet {
  const candidates = [...pool.species].sort((a, b) => a.speciesId - b.speciesId);
  if (!candidates.length) {
    return { poolSpeciesCount: 0, coverageTeams: [], profileTeams: [] };
  }

  const coverageTeams: ResearchTeamVariant[] = [];
  const remaining = [...candidates];
  let teamIndex = 0;
  while (remaining.length) {
    const members = chooseMembers(remaining, 'balanced-coverage', teamIndex, candidates);
    if (!members.length) break;
    const selectedIds = new Set(members.map((member) => member.speciesId));
    coverageTeams.push(buildVariant(
      `coverage-${teamIndex + 1}`,
      `Pool coverage ${teamIndex + 1}`,
      'Covers uncaught randomized species from the full pre-Brendan wild pool without ranking by total team strength.',
      'balanced-coverage',
      members,
      teamIndex,
    ));
    for (let i = remaining.length - 1; i >= 0; i--) {
      if (selectedIds.has(remaining[i].speciesId)) remaining.splice(i, 1);
    }
    teamIndex += 1;
  }

  const profiles: Array<{
    id: string;
    label: string;
    purpose: string;
    objective: ResearchTeamObjective;
  }> = [
    { id: 'fast-physical', label: 'Fast physical pressure', purpose: 'Test fast physical attackers, priority races, and offensive switch responses.', objective: 'fast-physical' },
    { id: 'fast-special', label: 'Fast special pressure', purpose: 'Test fast special attackers, special bulk, and special-damage switch decisions.', objective: 'fast-special' },
    { id: 'slow-bulk', label: 'Slow bulky team', purpose: 'Test slow attackers, bulky switch-ins, Trick Room sensitivity, and survival thresholds.', objective: 'slow-bulk' },
    { id: 'physical-wall', label: 'Physical wall profile', purpose: 'Test physical walls, contact moves, setup opportunities, and physical damage prediction.', objective: 'physical-wall' },
    { id: 'special-wall', label: 'Special wall profile', purpose: 'Test special walls, special damage prediction, and status/switch decisions.', objective: 'special-wall' },
    { id: 'immunity-switch', label: 'Immunity and pivot profile', purpose: 'Test type immunities and randomized ability-based attack absorption or blocking.', objective: 'immunity-switch' },
    { id: 'ability-interactions', label: 'Ability interaction profile', purpose: 'Test randomized immunities, speed abilities, status control, and switch-triggering abilities.', objective: 'ability-interactions' },
    { id: 'balanced-coverage', label: 'Mixed type and role profile', purpose: 'Test varied types, speed tiers, offense, and defensive roles together.', objective: 'balanced-coverage' },
  ];
  const profileTeams = profiles.map((profile, index) => {
    const members = chooseMembers(candidates, profile.objective, index + coverageTeams.length);
    return buildVariant(
      profile.id, profile.label, profile.purpose, profile.objective, members,
      index + coverageTeams.length,
    );
  });

  return {
    poolSpeciesCount: candidates.length,
    coverageTeams,
    profileTeams,
  };
}
