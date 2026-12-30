import type { HardcoreOpponentRecord, TrainerIndexEntry } from './team-check-data';
import type { TeamCheckBattleState } from './team-check-battle-state';
import { qualifiesAtEightOfTen } from './team-check-battle-math';
import { CAMPAIGN_ROUTE_CHOICES, resolveCampaignOpponentRecords, type CampaignRouteChoice } from './team-check-data';

export type CampaignBattle = {
  trainer: TrainerIndexEntry;
  opponent: HardcoreOpponentRecord;
  /** Officially documented alternative E4 teams, sampled across the ten trials. */
  opponentVariants?: HardcoreOpponentRecord[];
  routeChoice?: CampaignRouteChoice;
  sequenceGroup: string | null;
};

/** Select a documented opponent variant deterministically across independent trials. */
export function getCampaignOpponentForTrial(battle: CampaignBattle, trialNumber: number): HardcoreOpponentRecord {
  if (!Number.isInteger(trialNumber) || trialNumber < 0) {
    throw new RangeError('Trial number must be a non-negative integer');
  }
  const variants = battle.opponentVariants;
  if (!variants?.length) return battle.opponent;
  return variants[trialNumber % variants.length] ?? battle.opponent;
}

export type CampaignBattleReplay = {
  /** Recovery performed before this battle, including the Center used when Vials were exhausted. */
  recovery?: { method: 'none' | 'poke-vial' | 'pokemon-center' | 'elite-four-auto-heal'; center: string | null };
  turns: number;
  winner: string | null;
  battleLog: string[];
  choiceLog: string[];
  playerTeam: Array<{ name?: string; species: string; level: number; nature: string; ability: string; item: string; moves: string[]; shopSource?: string | null }>;
  /** Encoded NPC tag partner, kept separate from the user's captured roster. */
  partnerTeam?: Array<{ name?: string; species: string; level: number; nature: string; ability: string; item: string; moves: string[] }>;
  opponentTeam: Array<{ species: string; level: number; nature: string; ability: string; item: string; moves: string[] }>;
  /** Exact persistent player state entering and leaving this battle, before checkpoint recovery. */
  carryoverState: {
    before: Array<{ id: string; species: string; hp: number; maxHp: number; status: string | null; fainted: boolean; heldItem: string | null; pp: Record<string, number> }>;
    after: Array<{ id: string; species: string; hp: number; maxHp: number; status: string | null; fainted: boolean; heldItem: string | null; pp: Record<string, number> }>;
  };
};

export type BattleTrialResult = {
  won: boolean;
  nextState: TeamCheckBattleState;
  /** Optional exact battle trace returned by the mechanics engine. */
  replay?: CampaignBattleReplay;
};

export type CampaignTrialRunner = (
  battle: CampaignBattle,
  state: TeamCheckBattleState,
  trialNumber: number,
 ) => BattleTrialResult | Promise<BattleTrialResult>;

export type CampaignTrialSummary = {
  trials: number;
  clearedBattleCount: number;
  qualifies: boolean;
  furthestClearedOrder: number | null;
  firstUnclearedTrainerId: string | null;
  clearedTrainerIds: string[];
  routeChoice?: CampaignRouteChoice;
  routeLabel?: string;
  outcomesByTrainer: Array<{
    trainerId: string;
    wins: number;
    attempts: number;
    qualifies: boolean;
  }>;
  /** Per-trial chronological outcomes; only Trial 1 retains full replays for the results UI. */
  trialLogs: Array<{
    trialNumber: number;
    battles: Array<{ trainerId: string; trainerName: string; won: boolean; replay?: CampaignBattleReplay }>;
  }>;
};

/**
 * Evaluate an already-resolved campaign in ten independent attempts.
 *
 * The caller must supply the real battle simulator and a correctly prepared
 * initial state. This orchestration layer does not invent move legality,
 * AI decisions, opponent mechanics, or between-battle recovery.
 *
 * Every trial starts from a fresh clone of the same initial state. Within a
 * trial, the returned state is passed to the next battle, preserving HP, PP,
 * status, fainting and held-item consumption. The caller's runner is
 * responsible for applying the correct checkpoint recovery before the next
 * non-B2B fight and no recovery before a B2B fight.
 */
export async function evaluateCampaignProgress(
  campaign: CampaignBattle[],
  initialState: TeamCheckBattleState,
  simulateBattle: CampaignTrialRunner,
  trials = 10,
  routeChoice?: CampaignRouteChoice,
  onProgress?: (update: { route: CampaignRouteChoice | null; trial: number; battle: number; totalBattles: number; completedBattles: number; completedBattlesThisTrial: number; trainerName: string }) => void,
): Promise<CampaignTrialSummary> {
  if (!Number.isInteger(trials) || trials !== 10) {
    throw new RangeError('Team Check reliability is defined as exactly 10 trials');
  }
  if (campaign.length === 0) {
    return {
      trials,
      clearedBattleCount: 0,
      qualifies: false,
      furthestClearedOrder: null,
      firstUnclearedTrainerId: null,
      routeChoice,
      routeLabel: routeChoice ? CAMPAIGN_ROUTE_CHOICES[routeChoice].label : undefined,
      clearedTrainerIds: [],
      outcomesByTrainer: [],
      trialLogs: [],
    };
  }

  const outcomesByTrainer = campaign.map((battle) => ({
    trainerId: battle.trainer.id,
    wins: 0,
    attempts: 0,
    qualifies: false,
  }));

  const trialLogs: CampaignTrialSummary['trialLogs'] = [];
  let completedBattles = 0;
  for (let trial = 0; trial < trials; trial += 1) {
    const battleEntries: CampaignTrialSummary['trialLogs'][number]['battles'] = [];
    // Avoid mutating caller-owned state or sharing trial state across attempts.
    let state: TeamCheckBattleState = {
      ...initialState,
      pokemon: initialState.pokemon.map((member) => ({
        ...member,
        pp: { ...member.pp },
        maxPp: { ...member.maxPp },
      })),
    };

    for (let index = 0; index < campaign.length; index += 1) {
      outcomesByTrainer[index].attempts += 1;
      onProgress?.({ route: routeChoice ?? null, trial: trial + 1, battle: index + 1, totalBattles: campaign.length, completedBattles, completedBattlesThisTrial: index, trainerName: campaign[index].trainer.name });
      const result = await simulateBattle({ ...campaign[index], routeChoice: routeChoice ?? campaign[index].routeChoice }, state, trial);
      state = result.nextState;
      completedBattles += 1;
      onProgress?.({ route: routeChoice ?? null, trial: trial + 1, battle: index + 1, totalBattles: campaign.length, completedBattles, completedBattlesThisTrial: index + 1, trainerName: campaign[index].trainer.name });
      battleEntries.push({
        trainerId: campaign[index].trainer.id,
        trainerName: campaign[index].trainer.name,
        won: result.won,
        // The results UI displays Trial 1 as its representative turn-by-turn
        // replay. Retaining full logs for every other trial duplicates a large
        // amount of battle protocol text without adding any currently visible
        // information, especially when automatic mode evaluates both routes.
        ...(trial === 0 && result.replay ? { replay: result.replay } : {}),
      });
      if (!result.won) break;
      outcomesByTrainer[index].wins += 1;
    }
    trialLogs.push({ trialNumber: trial + 1, battles: battleEntries });
  }

  let furthestClearedOrder: number | null = null;
  let firstUnclearedTrainerId: string | null = null;
  const clearedTrainerIds: string[] = [];

  for (let index = 0; index < outcomesByTrainer.length; index += 1) {
    const outcome = outcomesByTrainer[index];
    outcome.qualifies = qualifiesAtEightOfTen(
      Array.from({ length: trials }, (_, trial) => trial < outcome.wins),
    );
    if (!outcome.qualifies) {
      firstUnclearedTrainerId = outcome.trainerId;
      break;
    }
    furthestClearedOrder = campaign[index].trainer.order;
    clearedTrainerIds.push(outcome.trainerId);
  }

  const clearedBattleCount = outcomesByTrainer.filter((outcome) => outcome.qualifies).length;
  return {
    trials,
    clearedBattleCount,
    qualifies: firstUnclearedTrainerId === null,
    furthestClearedOrder,
    firstUnclearedTrainerId,
    routeChoice,
    routeLabel: routeChoice ? CAMPAIGN_ROUTE_CHOICES[routeChoice].label : undefined,
    clearedTrainerIds,
    outcomesByTrainer,
    trialLogs,
  };
}


export type AutomaticRouteComparison = {
  selectedRoute: CampaignRouteChoice;
  selected: CampaignTrialSummary;
  alternative: CampaignTrialSummary;
  reason: string;
};

/**
 * Simulate both mutually exclusive Sabrina branches and select the stronger
 * complete-campaign outcome. A qualifying clear outranks a non-clear; otherwise
 * compare the proportion of required battles cleared, then average battle win
 * rate. The returned summary carries the route label for the results UI.
 */
export async function evaluateBothCampaignRoutes(
  westCampaign: CampaignBattle[],
  eastCampaign: CampaignBattle[],
  initialState: TeamCheckBattleState,
  simulateBattle: CampaignTrialRunner,
  onProgress?: (update: { route: CampaignRouteChoice | null; trial: number; battle: number; totalBattles: number; completedBattles: number }) => void,
): Promise<AutomaticRouteComparison> {
  const west = await evaluateCampaignProgress(westCampaign, initialState, simulateBattle, 10, 'west', onProgress);
  const east = await evaluateCampaignProgress(eastCampaign, initialState, simulateBattle, 10, 'east', onProgress);
  const score = (result: CampaignTrialSummary) => {
    const completion = result.outcomesByTrainer.length
      ? result.clearedBattleCount / result.outcomesByTrainer.length
      : 0;
    const winRate = result.outcomesByTrainer.length
      ? result.outcomesByTrainer.reduce((sum, item) => sum + item.wins / item.attempts, 0) / result.outcomesByTrainer.length
      : 0;
    return { qualifies: result.qualifies ? 1 : 0, completion, winRate };
  };
  const ws = score(west);
  const es = score(east);
  const eastWins = es.qualifies > ws.qualifies ||
    (es.qualifies === ws.qualifies && (es.completion > ws.completion ||
      (es.completion === ws.completion && es.winRate > ws.winRate)));
  const selected = eastWins ? east : west;
  const alternative = eastWins ? west : east;
  return {
    selectedRoute: eastWins ? 'east' : 'west',
    selected,
    alternative,
    reason: selected.qualifies
      ? 'This route met the 8-of-10 full-campaign reliability threshold.'
      : 'Neither route qualified; this route had the stronger campaign completion and battle win-rate result.',
  };
}


export type ResolvedAutomaticCampaignEvaluation =
  | { ready: true; comparison: AutomaticRouteComparison }
  | {
      ready: false;
      routeIssues: Record<CampaignRouteChoice, {
        missingTrainerIds: string[];
        ambiguousTrainerIds: string[];
        partnerSourceLimitations: string[];
      }>;
    };

/**
 * Resolve the two tracker-backed campaign branches and run the automatic
 * comparison. Refuses to simulate if either branch has missing or ambiguous
 * required trainer records. Partner-team metadata outside the required battle
 * roster is not treated as a campaign blocker.
 */
export async function evaluateResolvedCampaignRoutes(
  starterBranch: string,
  initialState: TeamCheckBattleState,
  simulateBattle: CampaignTrialRunner,
  onProgress?: (update: { route: CampaignRouteChoice | null; trial: number; battle: number; totalBattles: number; completedBattles: number }) => void,
): Promise<ResolvedAutomaticCampaignEvaluation> {
  const west = resolveCampaignOpponentRecords(starterBranch, 'west');
  const east = resolveCampaignOpponentRecords(starterBranch, 'east');
  const routeIssues = {
    west: {
      missingTrainerIds: west.missingTrainerIds,
      ambiguousTrainerIds: west.ambiguousTrainerIds,
      partnerSourceLimitations: west.partnerSourceLimitations,
    },
    east: {
      missingTrainerIds: east.missingTrainerIds,
      ambiguousTrainerIds: east.ambiguousTrainerIds,
      partnerSourceLimitations: east.partnerSourceLimitations,
    },
  };
  const blocked = [west, east].some((route) =>
    route.missingTrainerIds.length > 0 ||
    route.ambiguousTrainerIds.length > 0 ||
    route.partnerSourceLimitations.length > 0
  );
  if (blocked) return { ready: false, routeIssues };

  const toCampaign = (resolved: typeof west): CampaignBattle[] => resolved.records.map(({ trainer, opponent, opponentVariants }) => ({
    trainer,
    opponent,
    opponentVariants,
    routeChoice: resolved.routeChoice ?? undefined,
    sequenceGroup: trainer.sequenceGroup,
  }));
  return {
    ready: true,
    comparison: await evaluateBothCampaignRoutes(
      toCampaign(west),
      toCampaign(east),
      initialState,
      simulateBattle,
      onProgress,
    ),
  };
}
