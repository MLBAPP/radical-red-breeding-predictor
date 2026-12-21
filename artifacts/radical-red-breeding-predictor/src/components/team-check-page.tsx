import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ShieldCheck, Skull } from 'lucide-react';
import { useLoadedSave } from '@/contexts/save-context';
import SpeciesSprite from '@/components/species-sprite';
import TeamCheckProfileEditor from '@/components/team-check-profile-editor';
import { speciesById } from '@/lib/run-data';
import { getPlayerProfileReadiness, readTeamCheckPlayerProfiles, TEAM_CHECK_PLAYER_PROFILE_STORAGE_KEY } from '@/lib/team-check-player-data';
import { evaluateCampaignProgress, evaluateResolvedCampaignRoutes, type CampaignBattle, type CampaignTrialSummary } from '@/lib/team-check-campaign-runner';
import { buildInitialTeamCheckBattleState, createCampaignTrialRunner } from '@/lib/team-check-simulation';
import { RR_TRAINER_AI_MODEL } from '@/lib/team-check-ai-policy';
import {
  canRunCampaignTeamCheck,
  CAMPAIGN_ROUTE_CHOICES,
  type CampaignRouteChoice,
  getMainStoryTrainerIndex,
  getCampaignTrainerTeamDataCoverage,
  getCampaignOpponentIvCoverage,
  readNuzlockeRoster,
  resolveCampaignOpponentRecords,
  getMissingPartnerTeamTrainerIds,
} from '@/lib/team-check-data';


function replayEventText(line: string): string | null {
  const parts = line.split('|');
  const tag = parts[1];
  const actor = (value: string) => value?.replace(/^p[12][a-z]:\s*/, '') || 'Pokémon';
  switch (tag) {
    case 'turn': return 'Turn ' + parts[2];
    case 'move': return actor(parts[2]) + ' used ' + parts[3] + (parts[4] ? ' on ' + actor(parts[4]) : '');
    case 'switch':
    case 'drag': return actor(parts[2]) + ' entered the battle (' + parts[3] + ')';
    case '-damage': return actor(parts[2]) + ' took damage · ' + parts[3];
    case '-heal': return actor(parts[2]) + ' recovered HP · ' + parts[3];
    case 'faint': return actor(parts[2]) + ' fainted';
    case '-status': return actor(parts[2]) + ' was afflicted with ' + parts[3];
    case '-curestatus': return actor(parts[2]) + ' recovered from ' + parts[3];
    case 'cant': return actor(parts[2]) + ' could not move (' + parts[3] + ')';
    case '-boost': return actor(parts[2]) + "'s " + parts[3] + ' rose';
    case '-unboost': return actor(parts[2]) + "'s " + parts[3] + ' fell';
    case '-weather': return 'Weather: ' + parts[2];
    case '-ability': return actor(parts[2]) + ' activated ' + parts[3];
    case '-item': return actor(parts[2]) + ' obtained/activated ' + parts[3];
    case '-enditem': return actor(parts[2]) + ' consumed/lost ' + parts[3];
    case '-supereffective': return 'It was super effective!';
    case '-resisted': return 'It was not very effective.';
    case '-immune': return actor(parts[2]) + ' was immune';
    case '-crit': return 'Critical hit!';
    case '-miss': return actor(parts[2]) + ' missed';
    case '-fail': return 'The move failed';
    case 'win': return parts[2] + ' won the battle';
    case 'tie': return 'The battle ended in a tie';
    default: return null;
  }
}

function CampaignReplayPanel({ summary, label }: { summary: CampaignTrialSummary; label: string }) {
  const [open, setOpen] = useState(false);
  const [trialNumber, setTrialNumber] = useState(1);
  const trial = summary.trialLogs.find((entry) => entry.trialNumber === trialNumber) ?? summary.trialLogs[0];
  if (!summary.trialLogs.length) return null;

  return (
    <div style={{ marginTop: 12, borderTop: '1px solid var(--rr-border, #555)', paddingTop: 10 }}>
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open}
        style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '9px 11px', borderRadius: 8, border: '1px solid var(--rr-border, #555)', background: 'rgba(127,127,127,.08)', color: 'inherit', fontWeight: 700, cursor: 'pointer' }}>
        <span>{open ? 'Hide simulation breakdown' : 'View simulation breakdown'}</span>
        <span aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      {open && (
        <div style={{ marginTop: 10 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 13 }}>
            Trial replay
            <select value={trialNumber} onChange={(event) => setTrialNumber(Number(event.target.value))}
              style={{ padding: '7px 9px', borderRadius: 7, background: 'var(--rr-panel, #171717)', color: 'inherit', border: '1px solid var(--rr-border, #555)' }}>
              {summary.trialLogs.map((entry) => <option key={entry.trialNumber} value={entry.trialNumber}>Trial {entry.trialNumber}</option>)}
            </select>
            <span style={{ opacity: .7 }}>{label}</span>
          </label>
          <div style={{ fontSize: 12, opacity: .72, margin: '8px 0 10px' }}>
            This replay is the recorded sequence from the selected simulation trial. Battles after the first loss are not run in that trial.
          </div>
          {trial?.battles.map((battle, index) => (
            <details key={battle.trainerId + '-' + index} style={{ border: '1px solid var(--rr-border, #555)', borderRadius: 8, marginTop: 8, overflow: 'hidden' }}>
              <summary style={{ padding: '10px 11px', cursor: 'pointer', fontWeight: 700 }}>
                {index + 1}. {battle.trainerName}
                <span style={{ marginLeft: 8, color: battle.won ? 'var(--rr-success, #64b879)' : 'var(--rr-danger, #e57373)' }}>{battle.won ? '· Victory' : '· Defeat'}</span>
                {battle.replay && <span style={{ marginLeft: 8, fontSize: 12, opacity: .7 }}>· {battle.replay.turns} turns</span>}
              </summary>
              {battle.replay ? (
                <div style={{ padding: '0 11px 12px' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, margin: '5px 0 7px' }}>Your selected battle team</div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 7 }}>
                    {battle.replay.playerTeam.map((member, memberIndex) => (
                      <div key={member.name ?? member.species + memberIndex} style={{ padding: 8, borderRadius: 7, background: 'rgba(127,127,127,.09)', fontSize: 12 }}>
                        <strong>{member.species} · Lv. {member.level}</strong>
                        <div>Nature: {member.nature}</div>
                        <div>Ability: {member.ability}</div>
                        <div>Item: {member.item || 'None'}</div>
                        <div>Moves: {member.moves.join(', ')}</div>
                      </div>
                    ))}
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 700, margin: '12px 0 7px' }}>Opponent team</div>
                  <div style={{ fontSize: 12, opacity: .82 }}>{battle.replay.opponentTeam.map((member) => member.species + ' Lv. ' + member.level).join(' · ')}</div>
                  <details style={{ marginTop: 12, fontSize: 12 }}>
                    <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Persistent team state: before and after this battle</summary>
                    <div style={{ overflowX: 'auto', marginTop: 8 }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                        <thead><tr>
                          <th style={{ padding: '6px 5px' }}>Pokémon</th>
                          <th style={{ padding: '6px 5px' }}>Before</th>
                          <th style={{ padding: '6px 5px' }}>After</th>
                        </tr></thead>
                        <tbody>
                          {battle.replay.carryoverState.before.map((member) => {
                            const after = battle.replay!.carryoverState.after.find((entry) => entry.id === member.id);
                            const stateText = (entry: typeof member | undefined) => entry
                              ? (entry.fainted ? 'Fainted' : entry.hp + '/' + entry.maxHp + ' HP') +
                                (entry.status ? ' · ' + entry.status : '') +
                                ' · Item: ' + (entry.heldItem || 'None') +
                                ' · PP: ' + Object.entries(entry.pp).map(([move, pp]) => move + ' ' + pp).join(', ')
                              : 'N/A';
                            return <tr key={member.id} style={{ borderTop: '1px solid var(--rr-border, #555)' }}>
                              <td style={{ padding: '7px 5px', fontWeight: 600 }}>{member.species}</td>
                              <td style={{ padding: '7px 5px', minWidth: 150 }}>{stateText(member)}</td>
                              <td style={{ padding: '7px 5px', minWidth: 150 }}>{stateText(after)}</td>
                            </tr>;
                          })}
                        </tbody>
                      </table>
                    </div>
                    <div style={{ opacity: .7, marginTop: 6 }}>These are the recorded persistent values at the battle boundary. Any healing or item restoration applied before the next battle appears in that next battle's “Before” state.</div>
                  </details>
                  <div style={{ fontSize: 12, fontWeight: 700, margin: '12px 0 7px' }}>Turn-by-turn battle events</div>
                  <ol style={{ margin: 0, paddingLeft: 22, fontSize: 12, lineHeight: 1.55 }}>
                    {battle.replay.battleLog.map((line, eventIndex) => {
                      const text = replayEventText(line);
                      return text ? <li key={eventIndex}>{text}</li> : null;
                    })}
                  </ol>
                  {battle.replay.choiceLog.length > 0 && (
                    <details style={{ marginTop: 10, fontSize: 12 }}>
                      <summary style={{ cursor: 'pointer' }}>Decision-policy commands ({battle.replay.choiceLog.length})</summary>
                      <ol style={{ paddingLeft: 20, lineHeight: 1.5 }}>
                        {battle.replay.choiceLog.map((choice, choiceIndex) => <li key={choiceIndex}>{choice}</li>)}
                      </ol>
                    </details>
                  )}
                </div>
              ) : (
                <p style={{ padding: '0 11px 10px', fontSize: 12, opacity: .72 }}>Detailed replay data is not available for this battle.</p>
              )}
            </details>
          ))}
          {!trial?.battles.length && <p style={{ fontSize: 12, opacity: .72 }}>No battle replay was recorded for this trial.</p>}
        </div>
      )}
    </div>
  );
}

const STORAGE_KEY = 'rr-nuzlocke-log-v1';

export default function TeamCheckPage() {
  const { save } = useLoadedSave();
  const saveId = save?.uploadId ?? (save ? `legacy-${save.fileName}-${save.size}-${save.analysis.trainerId}` : '');
  const [revision, setRevision] = useState(0);
  const [routeChoice, setRouteChoice] = useState<'auto' | CampaignRouteChoice>('auto');
  const starterStorageKey = `rr-team-check-starter-branch-v1:${saveId}`;
  const [starterBranch, setStarterBranch] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [simulationProgress, setSimulationProgress] = useState<{ route: CampaignRouteChoice | null; trial: number; battle: number; totalBattles: number } | null>(null);
  const [simulationResult, setSimulationResult] = useState<any>(null);
  const [simulationError, setSimulationError] = useState<string | null>(null);

  useEffect(() => {
    setStarterBranch(saveId ? window.localStorage.getItem(starterStorageKey) ?? '' : '');
  }, [saveId, starterStorageKey]);

  useEffect(() => {
    if (starterBranch) window.localStorage.setItem(starterStorageKey, starterBranch);
    else window.localStorage.removeItem(starterStorageKey);
  }, [starterBranch, starterStorageKey]);

  useEffect(() => {
    setSimulationResult(null);
    setSimulationError(null);
  }, [routeChoice, starterBranch, revision]);

  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1);
    window.addEventListener('storage', refresh);
    window.addEventListener('rr-nuzlocke-reset', refresh);
    window.addEventListener('rr-team-check-profiles-updated', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('rr-nuzlocke-reset', refresh);
      window.removeEventListener('rr-team-check-profiles-updated', refresh);
    };
  }, []);

  const roster = useMemo(() => {
    if (!save || !saveId) return [];
    return readNuzlockeRoster(window.localStorage.getItem(STORAGE_KEY), saveId)
      .map((entry) => ({ ...entry, species: speciesById.get(entry.speciesId) }))
      .filter((entry) => entry.species)
      .sort((a, b) => a.recordedAt - b.recordedAt);
  }, [save, saveId, revision]);

  const coverage = getCampaignTrainerTeamDataCoverage(routeChoice === 'auto' ? undefined : routeChoice);
  const westCampaign = getMainStoryTrainerIndex('west');
  const eastCampaign = getMainStoryTrainerIndex('east');
  const campaignIndex = routeChoice === 'auto'
    ? westCampaign.filter((trainer) => eastCampaign.some((candidate) => candidate.id === trainer.id))
    : getMainStoryTrainerIndex(routeChoice);
  const selectedRoute = routeChoice === 'auto' ? null : CAMPAIGN_ROUTE_CHOICES[routeChoice];
  const campaignMissingTrainerIds = coverage.missingTrainerIds;
  const campaignIdsForPartnerCheck = new Set(
    routeChoice === 'auto'
      ? [...westCampaign, ...eastCampaign].map((trainer) => trainer.id)
      : campaignIndex.map((trainer) => trainer.id),
  );
  const missingPartnerTrainerNames = getMissingPartnerTeamTrainerIds()
    .filter((id) => campaignIdsForPartnerCheck.has(id))
    .map((id) => [...westCampaign, ...eastCampaign].find((trainer) => trainer.id === id)?.name ?? id);
  const opponentIvCoverage = getCampaignOpponentIvCoverage(routeChoice === 'auto' ? undefined : routeChoice);
  const requiredBattles = routeChoice === 'auto' ? Math.max(westCampaign.length, eastCampaign.length) : campaignIndex.length;
  const ready = routeChoice === 'auto'
    ? canRunCampaignTeamCheck('west') && canRunCampaignTeamCheck('east')
    : canRunCampaignTeamCheck(routeChoice);
  const living = roster.filter((entry) => !entry.dead);
  const dead = roster.filter((entry) => entry.dead);
  const playerProfiles = useMemo(() => readTeamCheckPlayerProfiles(window.localStorage.getItem(TEAM_CHECK_PLAYER_PROFILE_STORAGE_KEY), saveId), [saveId, revision]);
  const profileReadiness = living.map((entry) => ({ entry, readiness: getPlayerProfileReadiness(playerProfiles[String(entry.routeId)]) }));
  const readyProfiles = profileReadiness.filter((item) => item.readiness.ready).length;
  const canStartSimulation = ready && living.length > 0 && readyProfiles === living.length && Boolean(starterBranch) && !isRunning;

  const runSimulation = async () => {
    if (!canStartSimulation) return;
    setIsRunning(true);
    setSimulationResult(null);
    setSimulationError(null);
    setSimulationProgress(null);
    try {
      const simulationRoster = roster.map((entry) => ({
        id: String(entry.routeId),
        speciesName: entry.species?.name ?? 'N/A',
        dead: entry.dead,
      }));
      const initialState = buildInitialTeamCheckBattleState(simulationRoster, playerProfiles);
      if (!save) throw new Error('Load and confirm the Radical Red save before running Team Check.');
      const runner = createCampaignTrialRunner(simulationRoster, playerProfiles, {
        trainerId: save.analysis.trainerId,
        learnsetRandomizer: save.analysis.flags.learnsetRandomizer,
        restricted: save.analysis.flags.restricted,
        starterBranch,
        save,
      });
      const onProgress = (update: { route: CampaignRouteChoice | null; trial: number; battle: number; totalBattles: number }) => {
        if (update.battle === 1 || update.battle % 5 === 0 || update.battle === update.totalBattles) {
          setSimulationProgress(update);
        }
      };

      if (routeChoice === 'auto') {
        const evaluation = await evaluateResolvedCampaignRoutes(starterBranch, initialState, runner, onProgress);
        if (!evaluation.ready) {
          const issueCount = Object.values(evaluation.routeIssues).reduce((sum, issue) =>
            sum + issue.missingTrainerIds.length + issue.ambiguousTrainerIds.length + issue.partnerSourceLimitations.length, 0);
          throw new Error(`Automatic route evaluation is blocked by ${issueCount} unresolved required campaign records.`);
        }
        const westPartnerLimitations = resolveCampaignOpponentRecords(starterBranch, 'west').partnerSourceLimitations;
        const eastPartnerLimitations = resolveCampaignOpponentRecords(starterBranch, 'east').partnerSourceLimitations;
        setSimulationResult({ mode: 'auto', comparison: evaluation.comparison, partnerLimitations: [...new Set([...westPartnerLimitations, ...eastPartnerLimitations])] });
      } else {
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
        const summary = await evaluateCampaignProgress(campaign, initialState, runner, 10, routeChoice, onProgress);
        setSimulationResult({ mode: 'manual', route: routeChoice, summary, partnerLimitations: resolved.partnerSourceLimitations });
      }
    } catch (error) {
      setSimulationError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="rr-page" style={{ maxWidth: 1100, margin: '0 auto', padding: '20px 16px 48px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
        <ShieldCheck size={25} />
        <div>
          <h1 style={{ margin: 0 }}>Team Check</h1>
          <p style={{ margin: '4px 0 0', opacity: 0.72 }}>Main-story readiness · Radical Red 4.1 Hardcore</p>
        </div>
      </div>

      {!save ? (
        <section className="rr-panel" style={{ padding: 18, marginTop: 18 }}>
          Load your Radical Red save to connect Team Check to the current run.
        </section>
      ) : !save.versionConfirmed ? (
        <section className="rr-panel" style={{ padding: 18, marginTop: 18 }}>
          Confirm the loaded save is Radical Red 4.1 before using Team Check.
        </section>
      ) : (
        <>
          <section className="rr-panel" style={{ padding: 16, marginTop: 18 }}>
            <strong>Route choice after Sabrina</strong>
            <p style={{ margin: '6px 0 12px', opacity: 0.75, fontSize: 13 }}>By default, Team Check compares both branches and selects the stronger full-campaign result. You can also lock a route manually.</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
              <button type="button" onClick={() => setRouteChoice('auto')} aria-pressed={routeChoice === 'auto'}
                className="rr-panel" style={{ textAlign: 'left', padding: 13, cursor: 'pointer', border: routeChoice === 'auto' ? '2px solid var(--rr-accent, #4b9bdb)' : undefined, background: routeChoice === 'auto' ? 'rgba(70,145,210,.10)' : undefined }}>
                <strong>Automatic choice{routeChoice === 'auto' ? ' · Selected' : ''}</strong>
                <div style={{ fontSize: 13, marginTop: 5 }}>Compare West and East</div>
                <div style={{ fontSize: 12, opacity: .72, marginTop: 3 }}>Choose the route with the stronger campaign result</div>
              </button>
              {(['west', 'east'] as const).map((route) => {
                const choice = CAMPAIGN_ROUTE_CHOICES[route];
                const selected = routeChoice === route;
                return (
                  <button key={route} type="button" onClick={() => setRouteChoice(route)} aria-pressed={selected}
                    className="rr-panel" style={{ textAlign: 'left', padding: 13, cursor: 'pointer', border: selected ? '2px solid var(--rr-accent, #4b9bdb)' : undefined, background: selected ? 'rgba(70,145,210,.10)' : undefined }}>
                    <strong>{choice.label}{selected ? ' · Selected' : ''}</strong>
                    <div style={{ fontSize: 13, marginTop: 5 }}>{choice.routes}</div>
                    <div style={{ fontSize: 12, opacity: .72, marginTop: 3 }}>Weather: {choice.weather}</div>
                  </button>
                );
              })}
            </div>
            <p style={{ margin: '10px 0 0', fontSize: 12, opacity: .72 }}>
              {selectedRoute
                ? `Manual route locked: ${selectedRoute.label} (${selectedRoute.routes}).`
                : 'Automatic mode runs ten full-campaign trials on each branch and reports the stronger result.'}
            </p>
          </section>

          <section className="rr-panel" style={{ padding: 16, marginTop: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 10 }}>
              {ready ? <ShieldCheck size={19} /> : <AlertTriangle size={19} />}
              <strong>{ready ? 'Campaign data verified' : 'Campaign simulation not yet available'}</strong>
            </div>
            <p style={{ margin: '0 0 10px', lineHeight: 1.5 }}>
              {ready
                ? 'Required trainer records and opponent IV spreads are verified. Any unavailable partner team is labeled below and simulated without the NPC ally. The campaign runner uses a source-based beta trainer-AI model; later-game and doubles decisions remain estimates.'
                : campaignMissingTrainerIds.length > 0
                  ? 'The required-trainer reference still has missing or ambiguous campaign data. Team Check will not guess missing battles or team variants.'
                  : `Trainer teams are indexed, but ${opponentIvCoverage.missingPokemon.length} opponent IV spreads are not verified. Team Check will not assume perfect IVs or invent missing stats.`}
            </p>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13, opacity: 0.85 }}>
              <span>{requiredBattles} {routeChoice === 'auto' ? 'shared campaign' : 'required campaign'} entries indexed</span>
              <span>{coverage.encoded}/{coverage.required} trainer records covered{routeChoice === 'auto' ? ' across both branches' : ''}</span>
              <span>{opponentIvCoverage.verifiedPokemon}/{opponentIvCoverage.requiredPokemon} opponent IV spreads verified</span>
              <span>{readyProfiles}/{living.length} living Pokémon have complete battle profiles</span>
            </div>
            {missingPartnerTrainerNames.length > 0 && (
              <p role="note" style={{ margin: '10px 0 0', fontSize: 12, color: 'var(--rr-warning, #d7a84b)' }}>
                Partner team NOT AVAILABLE for: {missingPartnerTrainerNames.join(', ')}. These required doubles encounters are simulated without the NPC ally team, so results are estimates for those fights.
              </p>
            )}
            <p style={{ margin: '10px 0 0', fontSize: 12, opacity: 0.68 }}>
              Team Check covers the standard main-story campaign, including the required Pokémon Tower progression battles, through the Elite Four and Champion.
            </p>
          </section>

          <section className="rr-panel" style={{ padding: 16, marginTop: 18 }}>
            <strong>Run campaign simulation</strong>
            <p style={{ margin: '7px 0 12px', lineHeight: 1.5, opacity: 0.8 }}>
              Select the original starter slot so Rival teams resolve correctly. Your currently recorded living roster is treated as available for each simulated fight and trained to that fight's level cap. Ordinary fights assume full recovery and re-equip the configured held-item loadout; B2B and Elite Four fights preserve consumed items. HP, PP, status, and fainting carry through B2B sequences. Both documented Elite Four team variants are exercised evenly across the ten trials. At normal checkpoints, a score-based optimizer selects legal randomized level-up/relearner moves, unlocked reusable TMs, natures, and save-verified ability-pill choices after Saffron. Moves, nature, and ability are locked during B2B sequences and all five Elite Four battles.
            </p>
            <label style={{ display: 'grid', gap: 5, maxWidth: 420, fontSize: 13 }}>
              Original starter slot
              <select value={starterBranch} onChange={(event) => setStarterBranch(event.target.value)} disabled={isRunning}
                style={{ width: '100%', padding: 10, borderRadius: 8, background: 'var(--rr-panel, #171717)', color: 'inherit', border: '1px solid var(--rr-border, #555)' }}>
                <option value="">Choose your original starter slot</option>
                <option value="rival-has-charmander">Fire slot — Rival has Charmander</option>
                <option value="rival-has-bulbasaur">Grass slot — Rival has Bulbasaur</option>
                <option value="rival-has-squirtle">Water slot — Rival has Squirtle</option>
              </select>
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
              <button type="button" onClick={runSimulation} disabled={!canStartSimulation}
                style={{ padding: '10px 16px', borderRadius: 8, border: 0, fontWeight: 700, cursor: canStartSimulation ? 'pointer' : 'not-allowed', opacity: canStartSimulation ? 1 : 0.55 }}>
                {isRunning ? 'Simulating campaign…' : routeChoice === 'auto' ? 'Compare both routes · 10 trials each' : 'Run 10 campaign trials'}
              </button>
              <span style={{ fontSize: 12, opacity: 0.72 }}>
                {isRunning ? 'Please keep this page open while the battles run.' : readyProfiles + '/' + living.length + ' player profiles complete'}
              </span>
            </div>
            <p style={{ margin: '10px 0 0', fontSize: 12, opacity: 0.68 }}>
              Decision model: {RR_TRAINER_AI_MODEL.label}. It is reverse-engineered community research, not a byte-for-byte ROM emulator. A result below 8/10 is not proof that a run is unwinnable.
            </p>
            {isRunning && simulationProgress && (
              <div style={{ marginTop: 14, fontSize: 13 }}>
                <strong>{simulationProgress.route ? CAMPAIGN_ROUTE_CHOICES[simulationProgress.route].label : 'Campaign'} · Trial {simulationProgress.trial}/10</strong>
                <div style={{ marginTop: 4, opacity: 0.78 }}>Battle {simulationProgress.battle} of {simulationProgress.totalBattles}</div>
                <progress value={simulationProgress.battle} max={simulationProgress.totalBattles} style={{ width: '100%', marginTop: 8 }} />
              </div>
            )}
            {simulationError && <p role="alert" style={{ color: 'var(--rr-danger, #e57373)', margin: '12px 0 0' }}>{simulationError}</p>}
            {simulationResult?.partnerLimitations?.length > 0 && (
              <p role="note" style={{ margin: '10px 0 0', fontSize: 12, color: 'var(--rr-warning, #d7a84b)' }}>
                Ally-team data unavailable for {simulationResult.partnerLimitations.length} required encounter(s); those were simulated without the NPC partner team.
              </p>
            )}
            {simulationResult?.mode === 'auto' && (
              <div style={{ marginTop: 16, borderTop: '1px solid var(--rr-border, #555)', paddingTop: 12 }}>
                <strong>Automatic route comparison</strong>
                <p style={{ margin: '6px 0', lineHeight: 1.5 }}>
                  {CAMPAIGN_ROUTE_CHOICES[simulationResult.comparison.selectedRoute as CampaignRouteChoice].label} is the stronger simulated route. {simulationResult.comparison.reason}
                </p>
                {([
                  { route: simulationResult.comparison.selectedRoute as CampaignRouteChoice, summary: simulationResult.comparison.selected, selected: true },
                  { route: simulationResult.comparison.selectedRoute === 'west' ? 'east' : 'west', summary: simulationResult.comparison.alternative, selected: false },
                ] as const).map(({ route, summary, selected }) => {
                  const furthest = getMainStoryTrainerIndex(route).find((trainer) => trainer.order === summary.furthestClearedOrder);
                  const firstUncleared = getMainStoryTrainerIndex(route).find((trainer) => trainer.id === summary.firstUnclearedTrainerId);
                  return (
                    <div key={route} style={{ marginTop: 10, padding: 10, borderRadius: 8, background: 'rgba(127,127,127,.08)' }}>
                      <strong>{CAMPAIGN_ROUTE_CHOICES[route].label}{selected ? ' · Selected' : ''}: {summary.qualifies ? '8/10 threshold met' : 'Below 8/10 threshold'}</strong>
                      <div style={{ fontSize: 13, marginTop: 4 }}>{summary.trials} trials · {summary.clearedBattleCount}/{summary.outcomesByTrainer.length} required fights met the 8/10 threshold</div>
                      <div style={{ fontSize: 13, marginTop: 3 }}>Furthest clear: {furthest?.name ?? 'None recorded'}</div>
                      {firstUncleared && <div style={{ fontSize: 13, marginTop: 3 }}>First uncleared: {firstUncleared.name}</div>}
                      <CampaignReplayPanel summary={summary} label={selected ? 'Selected route' : 'Alternative route'} />
                    </div>
                  );
                })}
              </div>
            )}
            {simulationResult?.mode === 'manual' && (
              <div style={{ marginTop: 16, borderTop: '1px solid var(--rr-border, #555)', paddingTop: 12 }}>
                <strong>{CAMPAIGN_ROUTE_CHOICES[simulationResult.route as CampaignRouteChoice].label}: {simulationResult.summary.qualifies ? '8/10 threshold met' : 'Below 8/10 threshold'}</strong>
                <div style={{ fontSize: 13, marginTop: 5 }}>{simulationResult.summary.trials} trials · {simulationResult.summary.clearedBattleCount}/{simulationResult.summary.outcomesByTrainer.length} required fights met the 8/10 threshold</div>
                <div style={{ fontSize: 13, marginTop: 3 }}>Furthest clear: {getMainStoryTrainerIndex(simulationResult.route).find((trainer) => trainer.order === simulationResult.summary.furthestClearedOrder)?.name ?? 'None recorded'}</div>
                {simulationResult.summary.firstUnclearedTrainerId && (
                  <div style={{ fontSize: 13, marginTop: 3 }}>First uncleared: {getMainStoryTrainerIndex(simulationResult.route).find((trainer) => trainer.id === simulationResult.summary.firstUnclearedTrainerId)?.name ?? 'Not available'}</div>
                )}
                <CampaignReplayPanel summary={simulationResult.summary} label={CAMPAIGN_ROUTE_CHOICES[simulationResult.route as CampaignRouteChoice].label} />
              </div>
            )}
          </section>

          <section style={{ marginTop: 22 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0 }}>Your captured roster</h2>
              <span style={{ fontSize: 13, opacity: 0.75 }}>{living.length} living · {dead.length} dead</span>
            </div>
            {roster.length === 0 ? (
              <div className="rr-panel" style={{ padding: 16, marginTop: 12 }}>
                No caught Pokémon are recorded for this save yet. Record captures on the Nuzlocke page; this roster updates from that tracker.
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))', gap: 10, marginTop: 12 }}>
                {roster.map((entry) => entry.species && (
                  <div key={entry.routeId} className="rr-panel" style={{ padding: 10, textAlign: 'center', opacity: entry.dead ? 0.55 : 1, border: entry.dead ? '1px solid rgba(220,70,70,.5)' : undefined }}>
                    <SpeciesSprite speciesId={entry.species.id} name={entry.species.name} size="medium" />
                    <div style={{ fontWeight: 700, fontSize: 13 }}>{entry.species.name}</div>
                    <div style={{ fontSize: 11, marginTop: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                      {entry.dead && <Skull size={12} />}
                      {entry.dead ? 'Dead · unavailable' : 'Living'}
                    </div>
                    {!entry.dead && <TeamCheckProfileEditor
                      saveId={saveId}
                      rosterEntryId={String(entry.routeId)}
                      speciesId={entry.species.id}
                      speciesName={entry.species.name}
                    />}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rr-panel" style={{ padding: 16, marginTop: 22 }}>
            <strong>Battle-data requirements</strong>
            <p style={{ margin: '8px 0 0', lineHeight: 1.5, opacity: 0.8 }}>
              The uploaded save parser currently verifies run settings, not individual Pokémon IVs, EVs, natures, randomized abilities, moves, or held items. Since Minimal Grinding Mode is off, Team Check requires explicit battle profiles instead of assuming perfect stats.
            </p>
            <p style={{ margin: '10px 0 0', lineHeight: 1.5, opacity: 0.8 }}>
              Player battle profiles are stored locally and separately for each loaded save. A profile is complete when level, nature, randomized ability, IVs, and EVs are supplied; move entries are optional PP overrides. Team Check builds legal randomized level-up/relearner moves and unlocked reusable TMs at each checkpoint, then optimizes four moves before each normal fight. Moves are locked for B2B and all five Elite Four battles. Held item is optional. The simulation uses the current trainer level cap for all living Pokémon.
            </p>
            <p style={{ margin: '10px 0 0', lineHeight: 1.5, opacity: 0.8 }}>
              The trainer decision model is a source-based beta. Results are estimates, especially for later-game and doubles battles; failure to meet the 8/10 threshold is not proof of an unwinnable run.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
