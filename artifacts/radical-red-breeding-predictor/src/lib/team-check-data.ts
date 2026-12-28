import trainerIndexData from '@/data/rr41-hardcore-trainer-index.json';
import opponentData from '@/data/rr41-hardcore-opponents.partial.json';

export type TrainerIndexEntry = {
  id: string;
  order: number;
  name: string;
  location: string;
  levelCapLabel: string;
  optional: boolean;
  pdfIndexPage: number;
  sequenceGroup: string | null;
  routeBranch?: 'east' | 'west';
  teamDataStatus: 'not-yet-encoded' | 'verified';
};

export const rr41HardcoreTrainerIndex = trainerIndexData as {
  schemaVersion: number;
  game: string;
  mode: string;
  source: string;
  sourcePages: number[];
  notes: string[];
  trainers: TrainerIndexEntry[];
};

/** Team Check ends at the main-story Champion; postgame Sevii Islands content, including Pokémon Tower 8F–9F and One Island Battle Simulator challenges, is excluded. */
export const TEAM_CHECK_CAMPAIGN_END = 'Champion' as const;

export type CampaignRouteChoice = 'east' | 'west';

export const CAMPAIGN_ROUTE_CHOICES: Record<CampaignRouteChoice, { label: string; routes: string; weather: string }> = {
  west: { label: 'West route', routes: 'Route 16 → Route 18', weather: 'Sandstorm, then Rain' },
  east: { label: 'East route', routes: 'Route 12 → Route 15', weather: 'Snow, then Sun' },
};

export function getMainStoryTrainerIndex(routeChoice?: CampaignRouteChoice): TrainerIndexEntry[] {
  return getRequiredTrainerIndex().filter((trainer) =>
    trainer.order <= 115 &&
    (!trainer.routeBranch || (routeChoice ? trainer.routeBranch === routeChoice : false))
  );
}

/** Return index entries in source order, excluding entries explicitly marked optional. */
export function getRequiredTrainerIndex(): TrainerIndexEntry[] {
  return rr41HardcoreTrainerIndex.trainers
    .filter((trainer) => !trainer.optional)
    .slice()
    .sort((a, b) => a.order - b.order);
}

/**
 * The printed index sometimes gives alternative caps (for example 28/36)
 * or a plus suffix. Preserve those semantics instead of guessing a single cap.
 */
export function parsePrintedLevelCaps(label: string): {
  candidates: number[];
  hasPlusSuffix: boolean;
} {
  const trimmed = label.trim();
  const hasPlusSuffix = trimmed.endsWith('+');
  const candidates = trimmed
    .replace(/\+$/, '')
    .split('/')
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0);
  return { candidates, hasPlusSuffix };
}


export type HardcoreOpponentPokemon = {
  species: string;
  level?: number;
  levelRule?: string;
  nature: string;
  ability: string;
  item: string | null;
  moves: string[];
  baseStats: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
  ivs?: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
  evs?: { hp: number; atk: number; def: number; spa: number; spd: number; spe: number };
  speedStat: number;
  [key: string]: unknown;
};

export type HardcoreOpponentRecord = {
  id: string;
  trainerIndexId: string;
  name: string;
  location: string;
  levelCap: number;
  sourcePage: number;
  battleEffects: string[];
  team: HardcoreOpponentPokemon[];
  partnerName?: string;
  partnerTeam?: HardcoreOpponentPokemon[];
  partnerTeamStatus?: 'encoded' | 'not-provided-in-source';
  requiresPartnerTeam?: boolean;
  sequenceGroup?: string;
  sequenceOrder?: number;
  sequenceLength?: number;
  teamVariant?: string;
  starterBranch?: string;
};

const rr41HardcoreOpponentData = opponentData as {
  schemaVersion: number;
  game: string;
  status: 'partial-verified' | 'complete-verified';
  trainers: HardcoreOpponentRecord[];
};

/** Return all source-backed variants for a trainer, in source insertion order. */
export function getVerifiedOpponentRecords(trainerIndexId: string): HardcoreOpponentRecord[] {
  return rr41HardcoreOpponentData.trainers.filter((trainer) => trainer.trainerIndexId === trainerIndexId);
}

/**
 * Resolve a single variant safely. When a trainer has multiple teams, callers
 * must name the variant; silently selecting the first team would be incorrect.
 */
export function getVerifiedOpponentRecord(
  trainerIndexId: string,
  teamVariant?: string,
): HardcoreOpponentRecord | undefined {
  const records = getVerifiedOpponentRecords(trainerIndexId);
  if (teamVariant) return records.find((trainer) => trainer.teamVariant === teamVariant || trainer.starterBranch === teamVariant);
  return records.length === 1 ? records[0] : undefined;
}

const REQUIRED_VARIANT_LABELS: Record<string, string[]> = {
  'rr41-011': ['Rival has Squirtle', 'Rival has Charmander', 'Rival has Bulbasaur'],
  'rr41-045': ['Rival has Squirtle', 'Rival has Charmander', 'Rival has Bulbasaur'],
  'rr41-101': ['Rival has Squirtle', 'Rival has Charmander', 'Rival has Bulbasaur'],
  'rr41-111': ['Team One', 'Team Two'],
  'rr41-112': ['Team One', 'Team Two'],
  'rr41-113': ['Team One', 'Team Two'],
  'rr41-114': ['Team One', 'Team Two'],
  'rr41-115': ['rival-has-squirtle', 'rival-has-charmander', 'rival-has-bulbasaur'],
};

/** Coverage counts trainers only when every documented variant is present. */
export function getTrainerTeamDataCoverage(): {
  required: number;
  encoded: number;
  missingTrainerIds: string[];
} {
  const required = getRequiredTrainerIndex();
  const missingTrainerIds = required.filter((entry) => {
    const records = getVerifiedOpponentRecords(entry.id);
    if (!records.length) return true;
    const expected = REQUIRED_VARIANT_LABELS[entry.id];
    if (!expected) return records.length !== 1;
    const actual = new Set(records.map((record) => record.starterBranch ?? record.teamVariant));
    return expected.some((variant) => !actual.has(variant));
  }).map((entry) => entry.id);
  return { required: required.length, encoded: required.length - missingTrainerIds.length, missingTrainerIds };
}


/** Return consecutive battles in their encoded order; simulate without recovery. */
export function getBackToBackSequence(sequenceGroup: string): HardcoreOpponentRecord[] {
  return rr41HardcoreOpponentData.trainers
    .filter((trainer) => trainer.sequenceGroup === sequenceGroup)
    .slice()
    .sort((a, b) => (a.sequenceOrder ?? 0) - (b.sequenceOrder ?? 0));
}

/** Required partner-team records must include the partner's complete team or an explicit source limitation. */
export function getMissingPartnerTeamTrainerIds(): string[] {
  return rr41HardcoreOpponentData.trainers
    .filter((trainer) => trainer.requiresPartnerTeam &&
      (trainer.partnerTeamStatus !== 'encoded' || !trainer.partnerTeam?.length))
    .map((trainer) => trainer.trainerIndexId);
}

/**
 * Coverage for the actual main-story campaign only. Postgame and other
 * out-of-campaign records must never block a route that ends at the Champion.
 * With no route supplied, report the union of both mutually exclusive branches.
 */
export function getCampaignTrainerTeamDataCoverage(routeChoice?: CampaignRouteChoice): {
  required: number;
  encoded: number;
  missingTrainerIds: string[];
} {
  const campaign = routeChoice
    ? getMainStoryTrainerIndex(routeChoice)
     : [...new Map<string, TrainerIndexEntry>(
        [...getMainStoryTrainerIndex('west'), ...getMainStoryTrainerIndex('east')]
          .map((trainer) => [trainer.id, trainer] as const),
      ).values()];
  const missingTrainerIds = campaign.filter((trainer) => {
    const records = getVerifiedOpponentRecords(trainer.id);
    if (!records.length) return true;
    const expected = REQUIRED_VARIANT_LABELS[trainer.id];
    if (!expected) return records.length !== 1;
    const actual = new Set(records.map((record) => record.starterBranch ?? record.teamVariant));
    return expected.some((variant) => !actual.has(variant));
  }).map((trainer) => trainer.id);
  return {
    required: campaign.length,
    encoded: campaign.length - missingTrainerIds.length,
    missingTrainerIds,
  };
}

export type CampaignOpponentIvCoverage = {
  requiredPokemon: number;
  verifiedPokemon: number;
  missingPokemon: Array<{ trainerId: string; trainerName: string; species: string; variant?: string }>;
};

/** Count only source-verified IV spreads for required campaign opponent Pokémon. */
export function getCampaignOpponentIvCoverage(routeChoice?: CampaignRouteChoice): CampaignOpponentIvCoverage {
  const campaign = routeChoice
    ? getMainStoryTrainerIndex(routeChoice)
    : [...new Map<string, TrainerIndexEntry>(
        [...getMainStoryTrainerIndex('west'), ...getMainStoryTrainerIndex('east')]
          .map((trainer) => [trainer.id, trainer] as const),
      ).values()];
  const missingPokemon: CampaignOpponentIvCoverage['missingPokemon'] = [];
  let requiredPokemon = 0;
  let verifiedPokemon = 0;
  for (const trainer of campaign) {
    for (const record of getVerifiedOpponentRecords(trainer.id)) {
      // Partner Pokémon are active combatants in doubles battles and must be
      // included in the same source-IV coverage guarantee as the lead team.
      for (const pokemon of [...record.team, ...(record.partnerTeam ?? [])]) {
        requiredPokemon += 1;
        const ivs = pokemon.ivs;
        const verified = !!ivs && ['hp', 'atk', 'def', 'spa', 'spd', 'spe'].every((stat) =>
          Number.isInteger(ivs[stat as keyof typeof ivs]) &&
          ivs[stat as keyof typeof ivs] >= 0 &&
          ivs[stat as keyof typeof ivs] <= 31,
        );
        if (verified) verifiedPokemon += 1;
        else missingPokemon.push({
          trainerId: trainer.id,
          trainerName: trainer.name,
          species: pokemon.species,
          variant: record.starterBranch ?? record.teamVariant,
        });
      }
    }
  }
  return { requiredPokemon, verifiedPokemon, missingPokemon };
}

/** Campaign simulation is limited to required main-story battles through the Champion. */
export function canRunCampaignTeamCheck(routeChoice: CampaignRouteChoice): boolean {
  const trainerCoverage = getCampaignTrainerTeamDataCoverage(routeChoice);
  const opponentIvCoverage = getCampaignOpponentIvCoverage(routeChoice);
  const hasUnmodeledPartnerTeam = getMainStoryTrainerIndex(routeChoice).some((trainer) =>
    getVerifiedOpponentRecords(trainer.id).some((record) =>
      record.requiresPartnerTeam &&
      (record.partnerTeamStatus !== 'encoded' || !record.partnerTeam?.length),
    ),
  );
  return trainerCoverage.missingTrainerIds.length === 0 &&
    opponentIvCoverage.missingPokemon.length === 0 &&
    !hasUnmodeledPartnerTeam;
}

/**
 * Resolve the required campaign in source order. Rival battles with documented
 * starter branches are selected explicitly; all other variant ambiguity and
 * missing source data remain visible instead of silently choosing a team.
 */
export function resolveCampaignOpponentRecords(starterBranch?: string, routeChoice?: CampaignRouteChoice): {
  records: Array<{ trainer: TrainerIndexEntry; opponent: HardcoreOpponentRecord; opponentVariants?: HardcoreOpponentRecord[] }>;
  missingTrainerIds: string[];
  ambiguousTrainerIds: string[];
  partnerSourceLimitations: string[];
  routeChoice: CampaignRouteChoice | null;
  routeLabel: string | null;
} {
  const branchTrainerIds = new Set(['rr41-011', 'rr41-045', 'rr41-101', 'rr41-115']);
  const records: Array<{ trainer: TrainerIndexEntry; opponent: HardcoreOpponentRecord; opponentVariants?: HardcoreOpponentRecord[] }> = [];
  const missingTrainerIds: string[] = [];
  const ambiguousTrainerIds: string[] = [];
  const partnerSourceLimitations: string[] = [];

  for (const trainer of getMainStoryTrainerIndex(routeChoice)) {
    const available = getVerifiedOpponentRecords(trainer.id);
    if (!available.length) {
      missingTrainerIds.push(trainer.id);
      continue;
    }

    let selected: HardcoreOpponentRecord | undefined;
    let opponentVariants: HardcoreOpponentRecord[] | undefined;
    if (branchTrainerIds.has(trainer.id)) {
      if (!starterBranch) {
        ambiguousTrainerIds.push(trainer.id);
        continue;
      }
      const rivalStarterName = starterBranch.startsWith('rival-has-')
        ? starterBranch.slice('rival-has-'.length)
        : '';
      const expectedVariant = rivalStarterName
        ? 'Rival has ' + rivalStarterName.charAt(0).toUpperCase() + rivalStarterName.slice(1)
        : '';
      selected = available.find((record) =>
        record.starterBranch === starterBranch ||
        record.teamVariant === starterBranch ||
        (expectedVariant !== '' && record.teamVariant === expectedVariant),
      );
    } else if (available.length === 1) {
      selected = available[0];
    } else if (
      available.length === 2 &&
      available.some((record) => record.teamVariant === 'Team One') &&
      available.some((record) => record.teamVariant === 'Team Two')
    ) {
      // The official Hardcore sheet documents two valid E4 variants. Both
      // must be exercised across the independent trials; neither is assumed.
      opponentVariants = available;
      selected = available[0];
    }

    if (!selected) {
      ambiguousTrainerIds.push(trainer.id);
      continue;
    }
    records.push({ trainer, opponent: selected, opponentVariants });
    if (selected.requiresPartnerTeam &&
        (selected.partnerTeamStatus !== 'encoded' || !selected.partnerTeam?.length)) {
      partnerSourceLimitations.push(trainer.id);
    }
  }

  return {
    records,
    missingTrainerIds,
    ambiguousTrainerIds,
    partnerSourceLimitations,
    routeChoice: routeChoice ?? null,
    routeLabel: routeChoice ? CAMPAIGN_ROUTE_CHOICES[routeChoice].label : null,
  };
}

/**
 * Full-route readiness is scoped to the required main-story route through the
 * Champion. Optional/postgame records may remain absent without blocking the
 * user's campaign. Every required trainer variant, opponent IV spread, and
 * required partner team for this route must still be source-backed.
 */
export function canRunFullRouteTeamCheck(routeChoice: CampaignRouteChoice): boolean {
  const trainerCoverage = getCampaignTrainerTeamDataCoverage(routeChoice);
  const ivCoverage = getCampaignOpponentIvCoverage(routeChoice);
  const campaignIds = new Set(getMainStoryTrainerIndex(routeChoice).map((trainer) => trainer.id));
  const missingPartnerTeams = getMissingPartnerTeamTrainerIds()
    .filter((trainerId) => campaignIds.has(trainerId));
  return trainerCoverage.missingTrainerIds.length === 0 &&
    ivCoverage.missingPokemon.length === 0 &&
    missingPartnerTeams.length === 0;
}

export type NuzlockeRosterEntry = {
  speciesId: number;
  routeId: number;
  dead: boolean;
  recordedAt: number;
};

type StoredEncounter = {
  status?: unknown;
  routeId?: unknown;
  dead?: unknown;
  recordedAt?: unknown;
  updatedAt?: unknown;
  speciesId?: unknown;
};

type StoredNuzlockeEnvelope = {
  saveId?: unknown;
  entries?: unknown;
};

/**
 * Reads the existing Nuzlocke tracker envelope without mutating browser storage.
 * Entries are keyed by route ID; speciesId must therefore come from the entry,
 * never from the object key. The active save ID prevents cross-save leakage.
 */
export function readNuzlockeRoster(
  raw: string | null | undefined,
  activeSaveId: string,
): NuzlockeRosterEntry[] {
  if (!raw || !activeSaveId) return [];
  try {
    const parsed = JSON.parse(raw) as StoredNuzlockeEnvelope;
    if (
      !parsed ||
      parsed.saveId !== activeSaveId ||
      !parsed.entries ||
      typeof parsed.entries !== 'object' ||
      Array.isArray(parsed.entries)
    ) return [];

    return Object.entries(parsed.entries as Record<string, StoredEncounter>)
      .flatMap(([key, entry]) => {
        if (
          !entry ||
          entry.status !== 'caught' ||
          !(typeof entry.speciesId === 'number' && Number.isInteger(entry.speciesId) && entry.speciesId > 0) ||
          !(typeof entry.routeId === 'number' && Number.isFinite(entry.routeId))
        ) return [];
        const speciesId = entry.speciesId;
        const recordedAt = typeof entry.recordedAt === 'number' && Number.isFinite(entry.recordedAt)
          ? entry.recordedAt
          : typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt)
            ? entry.updatedAt
            : 0;
        return [{
          speciesId,
          routeId: Number(entry.routeId),
          dead: Boolean(entry.dead),
          recordedAt,
        }];
      })
      .sort((a, b) => a.recordedAt - b.recordedAt || a.speciesId - b.speciesId);
  } catch {
    return [];
  }
}

export type BattlePokemonCondition = {
  pokemonId: string;
  currentHp: number;
  maxHp: number;
  remainingPp: Record<string, number>;
  status: string | null;
  fainted: boolean;
  heldItemId: string | null;
};

export type BattleConditionSnapshot = {
  pokemon: BattlePokemonCondition[];
};

/**
 * Carry battle condition into an immediate next fight. HP, PP, status,
 * fainting and held-item consumption are all represented by the resulting
 * snapshot supplied by the battle runner. This helper intentionally does not
 * heal, restore PP, revive, or replenish held items.
 */
export function carryConditionIntoBackToBackBattle(
  result: BattleConditionSnapshot,
): BattleConditionSnapshot {
  return {
    pokemon: result.pokemon.map((member) => ({
      ...member,
      remainingPp: { ...member.remainingPp },
    })),
  };
}

/** A held item is present only if it survived the preceding battle. */
export function getHeldItemForNextBattle(
  heldItemId: string | null,
  wasConsumed: boolean,
): string | null {
  return wasConsumed ? null : heldItemId;
}

/** The user's agreed reliability threshold: at least 8 wins in 10 trials. */
export function qualifiesAsReliable(wins: number, attempts = 10): boolean {
  if (!Number.isInteger(wins) || !Number.isInteger(attempts)) return false;
  if (attempts !== 10 || wins < 0 || wins > attempts) return false;
  return wins >= 8;
}
