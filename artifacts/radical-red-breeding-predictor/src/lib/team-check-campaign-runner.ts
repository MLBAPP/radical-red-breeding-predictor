import type { HardcoreOpponentRecord, TrainerIndexEntry } from './team-check-data';
import type { TeamCheckBattleState } from './team-check-battle-state';
import { qualifiesAtEightOfTen } from './team-check-battle-math';

export type CampaignBattle = {
  trainer: TrainerIndexEntry;
  opponent: HardcoreOpponentRecord;
  sequenceGroup: string | null;
};

export type BattleTrialResult = {
  won: boolean;
  nextState: TeamCheckBattleState;
};

export type CampaignTrialRunner = (
  battle: CampaignBattle,
  state: TeamCheckBattleState,
  trialNumber: number,
) => BattleTrialResult;

export type CampaignTrialSummary = {
  trials: number;
  clearedBattleCount: number;
  qualifies: boolean;
  furthestClearedOrder: number | null;
  firstUnclearedTrainerId: string | null;
  clearedTrainerIds: string[];
  outcomesByTrainer: Array<{
    trainerId: string;
    wins: number;
    attempts: number;
    qualifies: boolean;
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
export function evaluateCampaignProgress(
  campaign: CampaignBattle[],
  initialState: TeamCheckBattleState,
  simulateBattle: CampaignTrialRunner,
  trials = 10,
): CampaignTrialSummary {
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
      clearedTrainerIds: [],
      outcomesByTrainer: [],
    };
  }

  const outcomesByTrainer = campaign.map((battle) => ({
    trainerId: battle.trainer.id,
    wins: 0,
    attempts: trials,
    qualifies: false,
  }));

  for (let trial = 0; trial < trials; trial += 1) {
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
      const result = simulateBattle(campaign[index], state, trial);
      state = result.nextState;
      if (!result.won) break;
      outcomesByTrainer[index].wins += 1;
    }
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
    clearedTrainerIds,
    outcomesByTrainer,
  };
}
