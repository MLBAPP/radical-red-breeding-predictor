import { getAbilityPrediction } from '@/lib/ability-randomizer';
import { speciesById } from '@/lib/team-check-species-data';
import { buildInitialTeamCheckBattleState, createCampaignTrialRunner, type TeamCheckRandomizerContext, type TeamCheckSimulationRosterEntry, type TeamCheckPlayerProfiles } from '@/lib/team-check-simulation';
import { evaluateCampaignProgress, evaluateResolvedCampaignRoutes, type CampaignBattle } from '@/lib/team-check-campaign-runner';
import { resolveCampaignOpponentRecords, type CampaignRouteChoice } from '@/lib/team-check-data';
import type { LoadedSave } from '@/contexts/save-context';
import type { RadicalRedSaveAnalysis } from '@/lib/save-parser';

type WorkerStartMessage = {
  type: 'start';
  routeChoice: 'auto' | CampaignRouteChoice;
  starterBranch: string;
  roster: TeamCheckSimulationRosterEntry[];
  profiles: TeamCheckPlayerProfiles;
  context: Omit<TeamCheckRandomizerContext, 'getAbilityPredictionForSpecies'> & {
    abilityRandomizer: boolean;
  };
};

type WorkerMessage = WorkerStartMessage;
type ProgressUpdate = { route: CampaignRouteChoice | null; trial: number; battle: number; totalBattles: number };

function postProgress(progress: ProgressUpdate) {
  // Keep the UI informed without flooding the main thread with a message for
  // every single trainer battle in a ten-trial campaign.
  if (progress.battle === 1 || progress.battle % 5 === 0 || progress.battle === progress.totalBattles) {
    self.postMessage({ type: 'progress', progress });
  }
}

async function run(message: WorkerMessage) {
  const { routeChoice, starterBranch, roster, profiles, context } = message;
  const initialState = buildInitialTeamCheckBattleState(roster, profiles, context.hardcore);

  // Recreate the same save-backed ability mapping in this worker. Only the
  // fields read by getAbilityPrediction are transferred; no save bytes or
  // account data are needed.
  const workerSave = {
    fileName: 'Team Check worker context',
    size: 0,
    versionConfirmed: true,
    analysis: {
      trainerId: context.trainerId,
      flags: {
        abilityRandomizer: context.abilityRandomizer,
        restricted: context.restricted,
        hardcore: context.hardcore,
      },
    } as RadicalRedSaveAnalysis,
  } as LoadedSave;

  const runner = createCampaignTrialRunner(roster, profiles, {
    ...context,
    starterBranch,
    getAbilityPredictionForSpecies: (speciesId: number) => {
      const species = speciesById.get(speciesId);
      return species ? getAbilityPrediction(species, workerSave) : null;
    },
  });

  if (routeChoice === 'auto') {
    const evaluation = await evaluateResolvedCampaignRoutes(starterBranch, initialState, runner, postProgress);
    if (!evaluation.ready) {
      const issueCount = Object.values(evaluation.routeIssues).reduce((sum, issue) =>
        sum + issue.missingTrainerIds.length + issue.ambiguousTrainerIds.length + issue.partnerSourceLimitations.length, 0);
      throw new Error(`Automatic route evaluation is blocked by ${issueCount} unresolved required campaign records.`);
    }
    const westPartnerLimitations = resolveCampaignOpponentRecords(starterBranch, 'west').partnerSourceLimitations;
    const eastPartnerLimitations = resolveCampaignOpponentRecords(starterBranch, 'east').partnerSourceLimitations;
    return {
      mode: 'auto' as const,
      comparison: evaluation.comparison,
      partnerLimitations: [...new Set([...westPartnerLimitations, ...eastPartnerLimitations])],
    };
  }

  const resolved = resolveCampaignOpponentRecords(starterBranch, routeChoice);
  if (resolved.missingTrainerIds.length || resolved.ambiguousTrainerIds.length) {
    throw new Error('This route still has unresolved required trainer or Rival variant data. No missing battle will be guessed.');
  }
  const campaign: CampaignBattle[] = resolved.records.map(({ trainer, opponent, opponentVariants }) => ({
    trainer,
    opponent,
    opponentVariants,
    routeChoice,
    sequenceGroup: trainer.sequenceGroup,
  }));
  const summary = await evaluateCampaignProgress(campaign, initialState, runner, 10, routeChoice, postProgress);
  return { mode: 'manual' as const, route: routeChoice, summary, partnerLimitations: resolved.partnerSourceLimitations };
}

self.onmessage = async (event: MessageEvent<WorkerMessage>) => {
  if (event.data?.type !== 'start') return;
  try {
    const result = await run(event.data);
    self.postMessage({ type: 'result', result });
  } catch (error) {
    self.postMessage({ type: 'error', error: error instanceof Error ? error.message : String(error) });
  }
};

export {};
