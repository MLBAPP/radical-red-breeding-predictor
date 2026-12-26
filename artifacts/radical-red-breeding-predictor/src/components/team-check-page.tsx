import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ShieldCheck, Skull } from 'lucide-react';
import { useTeamCheckRunData } from '@/contexts/save-context';
import SpeciesSprite from '@/components/species-sprite';
import TeamCheckProfileEditor from '@/components/team-check-profile-editor';
import { encounterSourceRecords } from '@/lib/team-check-reference-data';
import { speciesById } from '@/lib/team-check-species-data';
import { getPlayerProfileReadiness, readTeamCheckPlayerProfiles, TEAM_CHECK_PLAYER_PROFILE_STORAGE_KEY, type TeamCheckPlayerProfile } from '@/lib/team-check-player-data';
import type { CampaignTrialSummary } from '@/lib/team-check-campaign-runner';
import { RR_TRAINER_AI_MODEL } from '@/lib/team-check-ai-model';
import { getTeamCheckItemAcquisitionSources } from '@/lib/team-check-item-sources';
import { getReplayHpChanges, type ReplayHpChange } from '@/lib/team-check-replay';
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


function replayActorNames(battleLog: string[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const line of battleLog) {
    const parts = line.split('|');
    if (parts[1] !== 'switch' && parts[1] !== 'drag') continue;
    const slot = parts[2]?.trim();
    // Switch details contain the actual species, even when the battle log actor is a numeric nickname.
    const species = parts[3]?.split(',')[0]?.trim();
    if (slot && species) names.set(slot, species);
  }
  return names;
}

type ReplayNatureMember = { species: string; nature: string };

function natureAbbreviation(nature: string): string {
  const abbreviations: Record<string, string> = {
    Adamant: 'Adam', Bashful: 'Bash', Bold: 'Bold', Brave: 'Brav', Calm: 'Calm',
    Careful: 'Care', Docile: 'Doci', Gentle: 'Gent', Hardy: 'Hard', Hasty: 'Hast',
    Impish: 'Impi', Jolly: 'Joll', Lax: 'Lax', Lonely: 'Lone', Mild: 'Mild',
    Modest: 'Mode', Naive: 'Naiv', Naughty: 'Naug', Quiet: 'Quie', Quirky: 'Quir',
    Rash: 'Rash', Relaxed: 'Rela', Sassy: 'Sass', Serious: 'Seri', Timid: 'Timi',
  };
  return abbreviations[nature] ?? nature.slice(0, 4);
}

function replayEvents(
  battleLog: string[],
  playerTeam: ReplayNatureMember[] = [],
  opponentTeam: ReplayNatureMember[] = [],
): string[] {
  const actorNames = replayActorNames(battleLog);
  const actorNatures = new Map<string, string>();
  for (const line of battleLog) {
    const parts = line.split('|');
    if (parts[1] !== 'switch' && parts[1] !== 'drag') continue;
    const slot = parts[2]?.trim();
    const species = parts[3]?.split(',')[0]?.trim();
    if (!slot || !species) continue;
    const team = /^p1/.test(slot) ? playerTeam : opponentTeam;
    const matches = team.filter((member) => member.species.toLowerCase() === species.toLowerCase());
    const natures = [...new Set(matches.map((member) => member.nature).filter(Boolean))];
    // If duplicate species have different natures, retain the gender rather than guess.
    if (natures.length === 1) actorNatures.set(slot, natureAbbreviation(natures[0]));
  }
  const events: string[] = [];
  const hpChanges = getReplayHpChanges(battleLog);
  battleLog.forEach((line, index) => {
    const event = replayEventText(line, actorNames, actorNatures, hpChanges.get(index));
    // The battle engine can emit the same protocol event twice in a row.
    // Keep one visible copy while preserving later, genuinely repeated actions.
    if (event && events[events.length - 1] !== event) events.push(event);
  });
  return events;
}

function replayEventText(line: string, actorNames: Map<string, string>, actorNatures: Map<string, string>, hpChange?: ReplayHpChange): string | null {
  const parts = line.split('|');
  const tag = parts[1];
  const actor = (value: string) => {
    const slot = value?.trim() ?? '';
    const isPartner = /^p1[a-z]?:\\s*partner-/i.test(slot);
    const side = isPartner ? 'NPC PARTNER' : /^p1[a-z]?:/.test(slot) ? 'YOUR TEAM' : /^p2[a-z]?:/.test(slot) ? 'OPPONENT' : '';
    const name = actorNames.get(slot) || slot.replace(/^p[12][a-z]?:\\s*/, '') || 'Pokémon';
    return side ? side + ' · ' + name : name;
  };
  const source = parts.find((part) => part.startsWith('[from] '))?.slice(7);
  const sourceLabel = source ? ' · caused by ' + source.replace(/^item: /, '') : '';
  switch (tag) {
    case 'turn': return 'Turn ' + parts[2];
    case 'move': return actor(parts[2]) + ' used ' + parts[3] + (parts[3]?.toLowerCase() === 'metronome' ? '' : parts[4] ? ' on ' + actor(parts[4]) : '');
    case 'switch':
    case 'drag': {
      const slot = parts[2]?.trim() ?? '';
      const details = (parts[3] ?? '').split(',');
      const nature = actorNatures.get(slot);
      if (nature && details.length >= 3 && /^[MF]$/.test(details[2].trim())) details[2] = ' ' + nature;
      return actor(slot) + ' entered the battle (' + details.join(',') + ')';
    }
    case '-damage': {
      const cause = parts.slice(4).find((part) => part.startsWith('[from] '));
      const detail = hpChange?.kind === 'damage'
        ? hpChange.amount + ' HP damage · ' + hpChange.condition + ' remaining'
        : 'damage · ' + parts[3] + ' remaining (amount unavailable)';
      return actor(parts[2]) + ' took ' + detail + (cause ? ' · ' + cause.slice(7) : '');
    }
    case '-heal': {
      const detail = hpChange?.kind === 'heal'
        ? hpChange.amount + ' HP · ' + hpChange.condition + ' remaining'
        : parts[3] + ' remaining (amount unavailable)';
      return actor(parts[2]) + ' recovered ' + detail + sourceLabel;
    }
    case 'faint': return actor(parts[2]) + ' fainted';
    case '-status': return actor(parts[2]) + ' was afflicted with ' + parts[3];
    case '-curestatus': return actor(parts[2]) + ' recovered from ' + parts[3];
    case 'cant': return actor(parts[2]) + ' could not move (' + parts[3] + ')';
    case '-boost': return actor(parts[2]) + "'s " + parts[3] + ' rose' + sourceLabel;
    case '-unboost': return actor(parts[2]) + "'s " + parts[3] + ' fell' + sourceLabel;
    case '-weather': return 'Weather: ' + parts[2];
    case '-ability': return actor(parts[2]) + ' activated ' + parts[3];
    case '-activate': return actor(parts[2]) + ' activated ' + parts.slice(3).filter((part) => !part.startsWith('[')).join(' · ');
    case '-eat': return actor(parts[2]) + ' ate ' + parts[3] + sourceLabel;
    case '-item': return actor(parts[2]) + ' obtained/activated ' + parts[3];
    case '-enditem': return actor(parts[2]) + ' consumed/lost ' + parts[3] + sourceLabel;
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
                  {battle.replay.recovery && battle.replay.recovery.method !== 'none' && (
                    <div style={{ fontSize: 12, margin: '5px 0 10px', padding: '7px 9px', borderRadius: 7, background: 'rgba(127,127,127,.09)' }}>
                      <strong>Recovery before battle:</strong> {battle.replay.recovery.method === 'poke-vial'
                        ? 'Poké Vial used (1 of 6 charges consumed).'
                        : battle.replay.recovery.method === 'pokemon-center'
                          ? 'Returned to the nearest Pokémon Center: ' + battle.replay.recovery.center + '. All six Poké Vials refilled.'
                          : 'Elite Four automatic recovery.'}
                    </div>
                  )}
                  <div style={{ fontSize: 12, fontWeight: 700, margin: '5px 0 7px' }}>Your selected battle team</div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 7 }}>
                    {battle.replay.playerTeam.map((member, memberIndex) => (
                      <div key={member.name ?? member.species + memberIndex} style={{ padding: 8, borderRadius: 7, background: 'rgba(127,127,127,.09)', fontSize: 12 }}>
                        <strong>{member.species} · Lv. {member.level}</strong>
                        <div>Nature: {member.nature}</div>
                        <div>Ability: {member.ability}</div>
                        <div>Item: {member.item || 'None'}{member.item ? (() => { const sources = getTeamCheckItemAcquisitionSources(member.item, 3); const details = [member.shopSource ? `Shop: ${member.shopSource}` : '', sources.length ? `Collect: ${sources.join(' / ')}` : ''].filter(Boolean); return details.length ? ` · ${details.join(' · ')}` : ''; })() : ''}</div>
                        <div>Moves: {member.moves.join(', ')}</div>
                      </div>
                    ))}
                  </div>
                  {battle.replay.partnerTeam?.length ? (
                    <>
                      <div style={{ fontSize: 12, fontWeight: 700, margin: '12px 0 7px' }}>NPC partner team · battle sets</div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 7 }}>
                        {battle.replay.partnerTeam.map((member, memberIndex) => (
                          <div key={member.name ?? member.species + memberIndex} style={{ padding: 8, borderRadius: 7, background: 'rgba(127,127,127,.09)', fontSize: 12 }}>
                            <strong>{member.species} · Lv. {member.level}</strong>
                            <div>Nature: {member.nature}</div>
                            <div>Ability: {member.ability}</div>
                            <div>Item: {member.item || 'None'}</div>
                            <div>Moves: {member.moves.join(', ')}</div>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : null}
                  <div style={{ fontSize: 12, fontWeight: 700, margin: '12px 0 7px' }}>Opponent team · battle sets</div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 7 }}>
                    {battle.replay.opponentTeam.map((member, memberIndex) => (
                      <div key={member.species + memberIndex} style={{ padding: 8, borderRadius: 7, background: 'rgba(127,127,127,.09)', fontSize: 12 }}>
                        <strong>{member.species} · Lv. {member.level}</strong>
                        <div>Nature: {member.nature}</div>
                        <div>Ability: {member.ability}</div>
                        <div>Item: {member.item || 'None'}</div>
                        <div>Moves: {member.moves.join(', ')}</div>
                      </div>
                    ))}
                  </div>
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
                    {replayEvents(battle.replay.battleLog, [...battle.replay.playerTeam, ...(battle.replay.partnerTeam ?? [])], battle.replay.opponentTeam).map((event, eventIndex) => {
                      const playerEvent = event.startsWith('YOUR TEAM · ') || event.startsWith('NPC PARTNER · ');
                      const opponentEvent = event.startsWith('OPPONENT · ');
                      return <li key={eventIndex} style={{
                        padding: '4px 7px', margin: '2px 0', borderRadius: 5,
                        background: playerEvent ? 'rgba(54, 145, 220, .13)' : opponentEvent ? 'rgba(218, 125, 65, .13)' : 'transparent',
                        borderLeft: playerEvent ? '3px solid #3995dc' : opponentEvent ? '3px solid #dc8a49' : '3px solid transparent',
                      }}>{event}</li>;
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

function CampaignBattleListItem({
  outcome,
  index,
  trainerName,
  replay,
}: {
  outcome: CampaignTrialSummary['outcomesByTrainer'][number];
  index: number;
  trainerName: string;
  replay: CampaignTrialSummary['trialLogs'][number]['battles'][number] | undefined;
}) {
  const [expanded, setExpanded] = useState(false);
  const [visibleEventCount, setVisibleEventCount] = useState(80);
  // Battle logs are intentionally converted only after the user opens this row.
  // Render them in small batches so a very long battle cannot lock up mobile
  // browsers while the details panel is opening.
  const events = useMemo(() => expanded && replay?.replay
    ? replayEvents(replay.replay.battleLog, [...replay.replay.playerTeam, ...(replay.replay.partnerTeam ?? [])], replay.replay.opponentTeam)
    : [], [expanded, replay]);
  const visibleEvents = events.slice(0, visibleEventCount);

  return <details className="rr-team-battle-item" onToggle={(event) => setExpanded(event.currentTarget.open)}>
    <summary><span>{index + 1}. {trainerName}</span><b>{outcome.wins}/{outcome.attempts}</b></summary>
    {expanded && <div className="rr-team-battle-detail">
      <p>{outcome.attempts === 0 ? 'Not reached in any trial' : `${outcome.wins} wins from ${outcome.attempts} attempts · ${outcome.qualifies ? 'Meets 8/10 threshold' : 'Below 8/10 threshold'}`}</p>
      {replay?.replay ? <>
        <div className="rr-team-battle-events">{visibleEvents.map((event, eventIndex) => {
          const playerEvent = event.startsWith('YOUR TEAM · ') || event.startsWith('NPC PARTNER · ');
          const opponentEvent = event.startsWith('OPPONENT · ');
          return <div key={eventIndex} style={{
            padding: '4px 7px', margin: '2px 0', borderRadius: 5,
            background: playerEvent ? 'rgba(54, 145, 220, .13)' : opponentEvent ? 'rgba(218, 125, 65, .13)' : 'transparent',
            borderLeft: playerEvent ? '3px solid #3995dc' : opponentEvent ? '3px solid #dc8a49' : '3px solid transparent',
          }}>{event}</div>;
        })}</div>
        {events.length > visibleEvents.length && <button type="button" className="rr-team-events-more" onClick={() => setVisibleEventCount((count) => Math.min(count + 80, events.length))}>Show next {Math.min(80, events.length - visibleEvents.length)} events · {events.length - visibleEvents.length} remaining</button>}
        <details><summary>Battle team and decision details</summary><div className="rr-team-battle-meta"><strong>Your team · nature and ability</strong><p>{replay.replay.playerTeam.map((member) => member.species + ' Lv. ' + member.level + ' · ' + member.nature + ' · ' + (member.ability || 'Ability N/A')).join(' | ')}</p>{replay.replay.partnerTeam?.length ? <><strong>NPC partner team · nature and ability</strong><p>{replay.replay.partnerTeam.map((member) => member.species + ' Lv. ' + member.level + ' · ' + member.nature + ' · ' + (member.ability || 'Ability N/A')).join(' | ')}</p></> : null}<strong>Opponent team · nature and ability</strong><p>{replay.replay.opponentTeam.map((member) => member.species + ' Lv. ' + member.level + ' · ' + member.nature + ' · ' + (member.ability || 'Ability N/A')).join(' | ')}</p></div></details>
      </> : <p>Turn-by-turn replay is not available for this battle in Trial 1.</p>}
    </div>}
  </details>;
}

function CampaignBattleList({ summary, route }: { summary: CampaignTrialSummary; route: CampaignRouteChoice }) {
  const trainers = getMainStoryTrainerIndex(route);
  const trainerNames = new Map(trainers.map((trainer) => [trainer.id, trainer.name]));
  // Index the first recorded replay once instead of flattening/searching every
  // trial for every trainer row (quadratic work on large campaigns).
  const replayByTrainer = new Map<string, CampaignTrialSummary['trialLogs'][number]['battles'][number]>();
  for (const trial of summary.trialLogs) {
    for (const battle of trial.battles) {
      if (!replayByTrainer.has(battle.trainerId)) replayByTrainer.set(battle.trainerId, battle);
    }
  }

  return <div className="rr-team-battle-list">
    <div className="rr-team-battle-list-heading"><strong>Main-story battles</strong><span>Tap a battle to expand its turn-by-turn events</span></div>
    {summary.outcomesByTrainer.map((outcome, index) => (
      <CampaignBattleListItem
        key={outcome.trainerId}
        outcome={outcome}
        index={index}
        trainerName={trainerNames.get(outcome.trainerId) ?? outcome.trainerId}
        replay={replayByTrainer.get(outcome.trainerId)}
      />
    ))}
  </div>;
}

const STORAGE_KEY = 'rr-nuzlocke-log-v1';
const readReachedRouteIds = (saveId: string): number[] => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
    if (!parsed || parsed.saveId !== saveId || !parsed.entries || typeof parsed.entries !== 'object') return [];
    return Object.values(parsed.entries as Record<string, any>)
      .filter((entry) => entry && Number.isFinite(entry.routeId) && (entry.status === 'caught' || entry.status === 'failed'))
      .map((entry) => Number(entry.routeId));
  } catch { return []; }
};
const readFieldMoveProgress = (saveId: string): string[] => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(`rr-nuzlocke-field-moves-${saveId}`) || '[]');
    return Array.isArray(parsed) ? parsed.filter((value): value is string =>
      ['Cut', 'Surf', 'Rock Smash', 'Strength'].includes(value),
    ) : [];
  } catch { return []; }
};
const readTrainerVictoryProgress = (saveId: string): Record<string, boolean> => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(`rr-nuzlocke-trainer-victories-${saveId}`) || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const valid: Record<string, boolean> = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (/^rr41-\d{3}$/.test(id) && value === true) valid[id] = true;
    }
    return valid;
  } catch { return {}; }
};

export default function TeamCheckPage() {
  const runData = useTeamCheckRunData();
  const saveId = runData?.runId ?? '';
  const [revision, setRevision] = useState(0);
  const trainerVictories = useMemo(() => saveId ? readTrainerVictoryProgress(saveId) : {}, [saveId, revision]);
  const availableFieldMoves = useMemo(() => saveId ? readFieldMoveProgress(saveId) : [], [saveId, revision]);
  const [excludedRosterIds, setExcludedRosterIds] = useState<string[]>([]);
  const [routeChoice, setRouteChoice] = useState<'auto' | CampaignRouteChoice>('auto');
  const [starterBranch, setStarterBranch] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [simulationProgress, setSimulationProgress] = useState<{ route: CampaignRouteChoice | null; trial: number; battle: number; totalBattles: number; completedBattles: number } | null>(null);
  const [simulationResult, setSimulationResult] = useState<any>(null);
  const [simulationError, setSimulationError] = useState<string | null>(null);
  const simulationWorkerRef = useRef<Worker | null>(null);
  const simulationStartLockRef = useRef(false);

  useEffect(() => () => {
    simulationWorkerRef.current?.terminate();
    simulationWorkerRef.current = null;
  }, []);

  useEffect(() => {
    if (!saveId) { setExcludedRosterIds([]); return; }
    try {
      const raw = window.localStorage.getItem(`rr-team-check-excluded-${saveId}`);
      const parsed = raw ? JSON.parse(raw) : [];
      setExcludedRosterIds(Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : []);
    } catch { setExcludedRosterIds([]); }
  }, [saveId]);

  const setRosterExcluded = (rosterId: string, excluded: boolean) => {
    setExcludedRosterIds((current) => {
      const next = excluded ? [...new Set([...current, rosterId])] : current.filter((id) => id !== rosterId);
      if (saveId) window.localStorage.setItem(`rr-team-check-excluded-${saveId}`, JSON.stringify(next));
      setSimulationResult(null);
      setSimulationError(null);
      return next;
    });
  };

  useEffect(() => {
    const slot = saveId ? window.localStorage.getItem(`rr-team-check-starter-${saveId}`) : null;
    const branch = slot === '0' ? 'rival-has-squirtle'
      : slot === '1' ? 'rival-has-bulbasaur'
      : slot === '2' ? 'rival-has-charmander' : '';
    setStarterBranch(branch);
  }, [saveId, revision]);

  useEffect(() => {
    setSimulationResult(null);
    setSimulationError(null);
  }, [routeChoice, starterBranch, revision]);

  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1);
    window.addEventListener('storage', refresh);
    window.addEventListener('rr-nuzlocke-reset', refresh);
    window.addEventListener('rr-team-check-profiles-updated', refresh);
    window.addEventListener('rr-nuzlocke-starter-updated', refresh);
    window.addEventListener('rr-nuzlocke-log-updated', refresh);
    window.addEventListener('rr-nuzlocke-trainer-progress-updated', refresh);
    window.addEventListener('rr-nuzlocke-field-moves-updated', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('rr-nuzlocke-reset', refresh);
      window.removeEventListener('rr-team-check-profiles-updated', refresh);
      window.removeEventListener('rr-nuzlocke-starter-updated', refresh);
      window.removeEventListener('rr-nuzlocke-log-updated', refresh);
      window.removeEventListener('rr-nuzlocke-trainer-progress-updated', refresh);
      window.removeEventListener('rr-nuzlocke-field-moves-updated', refresh);
    };
  }, []);

  const roster = useMemo(() => {
    if (!runData || !saveId) return [];
    return readNuzlockeRoster(window.localStorage.getItem(STORAGE_KEY), saveId)
      .map((entry) => ({ ...entry, species: speciesById.get(entry.speciesId) }))
      .filter((entry) => entry.species)
      .sort((a, b) => a.recordedAt - b.recordedAt);
  }, [runData, saveId, revision]);

  const reachedRouteIds = useMemo(() => readReachedRouteIds(saveId), [saveId, revision]);
  const reachedLocations = useMemo(() => [...new Set(encounterSourceRecords.filter((record) => reachedRouteIds.includes(record.areaId)).map((record) => record.areaName))], [reachedRouteIds]);

  const coverage = getCampaignTrainerTeamDataCoverage(routeChoice === 'auto' ? undefined : routeChoice);
  const westCampaign = getMainStoryTrainerIndex('west') ?? [];
  const eastCampaign = getMainStoryTrainerIndex('east') ?? [];
  const campaignIndex = routeChoice === 'auto'
    ? westCampaign.filter((trainer) => eastCampaign.some((candidate) => candidate.id === trainer.id))
    : getMainStoryTrainerIndex(routeChoice) ?? [];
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
  const activeRoster = roster.filter((entry) => !excludedRosterIds.includes(String(entry.routeId)));
  const excludedRoster = roster.filter((entry) => excludedRosterIds.includes(String(entry.routeId)));
  const living = activeRoster.filter((entry) => !entry.dead);
  const dead = activeRoster.filter((entry) => entry.dead);
  const playerProfiles = useMemo(() => {
    // The uploaded save supplies the run's randomizer identity and Trainer ID.
    // Individual Pokémon battle profiles come from the app's Radical Red
    // species/learnset/ability databases, so captures never need to be present
    // in the uploaded party or PC and no repeat save upload is required.
    const savedOverrides = readTeamCheckPlayerProfiles(
      window.localStorage.getItem(TEAM_CHECK_PLAYER_PROFILE_STORAGE_KEY), saveId,
    );
    if (!runData?.ready) return {};
    const profiles: Record<string, TeamCheckPlayerProfile> = {};

    for (const entry of living) {
      if (!entry.species) continue;
      const id = String(entry.routeId);
      const override = savedOverrides[id];
      if (override?.verifiedFrom === 'manual-entry') {
        profiles[id] = {
          ...override,
          speciesId: entry.species.id,
          form: entry.species.name,
          // Hardcore forces Minimal Grinding Mode: all player EVs are zero.
          evs: runData.hardcore
            ? { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }
            : override.evs,
        };
        continue;
      }

      const prediction = runData.getAbilityPredictionForSpecies(entry.species.id);
      const primary = prediction?.slots.find((slot) => slot.slot === 'Primary');
      const ability = primary?.randomizedName ?? primary?.originalName;
      if (!ability) continue;

      // Simulation defaults are an explicit optimized-build baseline, not
      // claims about the captured Pokémon's real IVs, EVs, nature or moves.
      // The battle runner chooses the legal randomized moves, best nature,
      // ability option and held-item loadout for each campaign checkpoint.
      const baseStats = entry.species.baseStats;
      const offensiveStat = baseStats && baseStats.attack >= baseStats.specialAttack ? 'atk' : 'spa';
      const optimizedEvs: TeamCheckPlayerProfile['evs'] = runData.hardcore
        ? { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }
        : {
            hp: 4,
            atk: offensiveStat === 'atk' ? 252 : 0,
            def: 0,
            spa: offensiveStat === 'spa' ? 252 : 0,
            spd: 0,
            spe: 252,
          };
      profiles[id] = {
        rosterEntryId: id,
        speciesId: entry.species.id,
        form: entry.species.name,
        level: 5,
        nature: 'Hardy',
        ability,
        abilitySlot: 'Primary',
        heldItem: null,
        ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
        evs: optimizedEvs,
        moves: [],
        verifiedFrom: 'simulation-default',
        updatedAt: 0,
      };
    }
    return profiles;
  }, [runData, saveId, living, revision]);
  const availableHeldItemCounts = runData?.itemInventory ?? {};
  const profileReadiness = living.map((entry) => ({ entry, readiness: getPlayerProfileReadiness(playerProfiles[String(entry.routeId)]) }));
  const readyProfiles = profileReadiness.filter((item) => item.readiness.ready).length;
  const canStartSimulation = ready && living.length > 0 && readyProfiles === living.length && Boolean(starterBranch) && !isRunning;

  const runSimulation = async () => {
    if (!canStartSimulation || !runData || simulationStartLockRef.current) return;
    simulationStartLockRef.current = true;
    setIsRunning(true);
    setSimulationResult(null);
    setSimulationError(null);
    setSimulationProgress({
      route: routeChoice === 'auto' ? 'west' : routeChoice,
      trial: 1,
      battle: 0,
      totalBattles: campaignIndex.length,
      completedBattles: 0,
    });
    try {
      const simulationRoster = activeRoster.map((entry) => ({
        id: String(entry.routeId),
        speciesName: entry.species?.name ?? 'N/A',
        dead: entry.dead,
      }));
      const context = {
        trainerId: runData.trainerId,
        learnsetRandomizer: runData.learnsetRandomizer,
        speciesRandomizer: runData.speciesRandomizer,
        abilityRandomizer: runData.abilityRandomizer,
        restricted: runData.restricted,
        hardcore: runData.hardcore,
        starterBranch,
        itemInventory: availableHeldItemCounts,
        trainerVictories,
        reachedLocations,
        availableFieldMoves,
        // Item stat checks use every living caught Pokémon, even if excluded from the battle simulation.
        itemEligibilityRoster: roster.map((entry) => ({
          id: String(entry.routeId),
          speciesName: entry.species?.name ?? 'N/A',
          dead: entry.dead,
        })),
      };
      const worker = new Worker(new URL('../workers/team-check.worker.ts', import.meta.url), { type: 'module' });
      simulationWorkerRef.current = worker;

      await new Promise<void>((resolve, reject) => {
        worker.onmessage = (event: MessageEvent<{
          type: 'progress' | 'result' | 'error';
          progress?: { route: CampaignRouteChoice | null; trial: number; battle: number; totalBattles: number; completedBattles: number };
          result?: any;
          error?: string;
        }>) => {
          const message = event.data;
          if (message.type === 'progress' && message.progress) {
            const update = message.progress;
            setSimulationProgress(update);
            return;
          }
          if (message.type === 'result') {
            setSimulationResult(message.result);
            resolve();
            return;
          }
          if (message.type === 'error') reject(new Error(message.error || 'Team Check could not complete the campaign simulation.'));
        };
        worker.onerror = (event) => reject(new Error(event.message || 'The Team Check background worker stopped unexpectedly.'));
        worker.onmessageerror = () => reject(new Error('The background simulation returned data the app could not read.'));
        worker.postMessage({
          type: 'start',
          routeChoice,
          starterBranch,
          roster: simulationRoster,
          profiles: playerProfiles,
          context,
        });
      });
    } catch (error) {
      setSimulationError(error instanceof Error ? error.message : String(error));
    } finally {
      simulationWorkerRef.current?.terminate();
      simulationWorkerRef.current = null;
      simulationStartLockRef.current = false;
      setIsRunning(false);
    }
  };

  return (
    <div className="rr-page rr-team-check-page" style={{ maxWidth: 1240, margin: '0 auto', padding: '20px 16px 48px' }}>
      <div className="rr-team-check-heading">
        <div><span className="rr-eyebrow">BATTLE SIMULATOR</span><h1 style={{ margin: '3px 0 0' }}>Team Check</h1></div>
        <span className="rr-team-check-scope">Main story · through Champion</span>
      </div>

      {!runData ? (
        <section className="rr-panel" style={{ padding: 18, marginTop: 16 }}>Load your Radical Red save to connect Team Check to the current run.</section>
      ) : !runData.ready ? (
        <section className="rr-panel" style={{ padding: 18, marginTop: 16 }}>Confirm the loaded save is Radical Red 4.1 before using Team Check.</section>
      ) : (
        <>
          <section className="rr-team-roster-panel">
            <div className="rr-team-roster-heading"><div><strong>Your captured team</strong><span>{living.length} living · {dead.length} dead</span></div><span>{readyProfiles}/{living.length} auto-built for simulation</span></div>
            <p className="rr-team-run-hint">Team Check reads the run settings and randomized ability results already calculated by the app. Captures and deaths update from your Nuzlocke log.</p>
            {activeRoster.length === 0 ? (
              <p className="rr-team-empty">No caught Pokémon recorded yet. Add captures on the Nuzlocke page.</p>
            ) : (
              <div className="rr-team-roster-strip rr-team-pc-box" aria-label="Captured Pokémon PC box">
                {activeRoster.map((entry) => entry.species && (
                  <details key={entry.routeId} className={'rr-team-roster-card rr-team-pc-slot' + (entry.dead ? ' is-dead' : '')}>
                    <summary aria-label={entry.species.name} title={entry.species.name}>
                      <SpeciesSprite speciesId={entry.species.id} name={entry.species.name} size="small" variant="box" />
                    </summary>
                    <div className="rr-team-pc-slot-actions">
                      {!entry.dead && <TeamCheckProfileEditor saveId={saveId} rosterEntryId={String(entry.routeId)} speciesId={entry.species.id} speciesName={entry.species.name}/>}
                      <button type="button" className="rr-team-roster-remove" onClick={() => setRosterExcluded(String(entry.routeId), true)}>Remove from Team Check</button>
                    </div>
                  </details>
                ))}
              </div>
            )}
            {excludedRoster.length > 0 && (
              <div className="rr-team-roster-excluded">
                <strong>Removed from Team Check</strong>
                <span>These Pokémon remain caught in your Nuzlocke log. Add any of them back whenever you want.</span>
                <div className="rr-team-roster-strip rr-team-pc-box" aria-label="Excluded Pokémon PC box">
                  {excludedRoster.map((entry) => entry.species && (
                    <details key={entry.routeId} className="rr-team-roster-card rr-team-pc-slot">
                      <summary aria-label={entry.species.name} title={entry.species.name}>
                        <SpeciesSprite speciesId={entry.species.id} name={entry.species.name} size="small" variant="box" />
                      </summary>
                      <div className="rr-team-pc-slot-actions">
                        <button type="button" className="rr-team-roster-remove" onClick={() => setRosterExcluded(String(entry.routeId), false)}>Add back to Team Check</button>
                      </div>
                    </details>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="rr-team-run-layout">
            <div className="rr-team-run-main">
              <div className="rr-team-run-controls">
                <div className="rr-team-run-control-row">
                  <label>Route after Sabrina
                    <select value={routeChoice} onChange={(event) => setRouteChoice(event.target.value as 'auto' | CampaignRouteChoice)} disabled={isRunning}>
                      <option value="auto">Automatic · compare both routes</option>
                      <option value="west">{CAMPAIGN_ROUTE_CHOICES.west.label}</option>
                      <option value="east">{CAMPAIGN_ROUTE_CHOICES.east.label}</option>
                    </select>
                  </label>
                </div>
                <button type="button" className={isRunning ? 'rr-team-run-button is-running' : 'rr-team-run-button'} onClick={runSimulation} disabled={!canStartSimulation} aria-busy={isRunning}>
                  {isRunning ? <><span className="rr-team-run-spinner" aria-hidden="true" />Running campaign simulation…</> : routeChoice === 'auto' ? 'Start Team Check · Compare routes' : 'Start Team Check'}
                </button>
                <div className="rr-team-run-hint">
                  {isRunning ? 'Keep this page open while the trials run.' :
                    !living.length ? 'Record at least one living Pokémon to begin.' :
                    !readyProfiles ? 'Automatic battle data is unavailable for one or more captured species. Check that the species/form is supported by the Radical Red data.' :
                    !starterBranch ? 'Mark your Oak’s Lab starter as caught in Nuzlocke to identify the Rival branch automatically.' :
                    !ready ? 'Required campaign data is not fully verified; simulation is unavailable.' :
                    'Runs 10 full-campaign trials using your captured living roster.'}
                </div>
                {isRunning && simulationProgress && <div className="rr-team-progress" role="status" aria-live="polite"><strong>{simulationProgress.battle === 0 ? 'Preparing Team Check…' : `${simulationProgress.route ? CAMPAIGN_ROUTE_CHOICES[simulationProgress.route].label : 'Campaign'} · Trial ${simulationProgress.trial}/10`}</strong><span>{simulationProgress.battle === 0 ? 'Preparing your team and battle data. The page remains responsive while it works.' : `Battle ${simulationProgress.battle} of ${simulationProgress.totalBattles} · ${simulationProgress.completedBattles} battles completed this route`}</span><progress value={Math.min(10, Math.max(0, simulationProgress.trial - 1 + (simulationProgress.battle / (simulationProgress.totalBattles || 1))))} max={10} /></div>}
                {simulationError && <p role="alert" className="rr-team-error">{simulationError}</p>}
              </div>

              {simulationResult && <section className="rr-team-result-panel">
                <span className="rr-eyebrow">SIMULATION RESULT</span>
                <div className="rr-team-run-hint" role="note" style={{ margin: '8px 0 14px', padding: '10px 12px', border: '1px solid var(--rr-border, #555)', borderRadius: 8 }}>
                  <strong>Optimized-build result:</strong> This campaign result assumes an optimized legal build at each checkpoint, not the exact stats, nature, ability, moves or held items your captured Pokémon currently have. The assumptions are listed under “Simulation assumptions and data notes.”
                </div>
                {simulationResult.mode === 'auto' ? (
                  <>
                    <div className="rr-team-result-overview">
                      <h2>{CAMPAIGN_ROUTE_CHOICES[simulationResult.comparison.selectedRoute as CampaignRouteChoice].label} is the stronger route</h2>
                      <p>{simulationResult.comparison.reason}</p>
                      <div className="rr-team-result-grid">
                      {[{route:simulationResult.comparison.selectedRoute as CampaignRouteChoice,summary:simulationResult.comparison.selected},{route:(simulationResult.comparison.selectedRoute==='west'?'east':'west') as CampaignRouteChoice,summary:simulationResult.comparison.alternative}].map(({route,summary})=><div key={route}><strong>{CAMPAIGN_ROUTE_CHOICES[route].label}</strong><b>{summary.clearedBattleCount}/{summary.outcomesByTrainer.length}</b><span>{summary.qualifies?'8/10 threshold met':'Below 8/10 threshold'}</span></div>)}
                    </div>
                    </div>
                    <div className="rr-team-result-battles"><CampaignBattleList summary={simulationResult.comparison.selected} route={simulationResult.comparison.selectedRoute as CampaignRouteChoice}/></div>
                  </>
                ) : (
                  <>
                    <div className="rr-team-result-overview">
                      <h2>{CAMPAIGN_ROUTE_CHOICES[simulationResult.route as CampaignRouteChoice].label}: {simulationResult.summary.qualifies ? '8/10 threshold met' : 'Below 8/10 threshold'}</h2>
                      <p>{simulationResult.summary.trials} trials · {simulationResult.summary.clearedBattleCount}/{simulationResult.summary.outcomesByTrainer.length} required battles met the 8/10 threshold.</p>
                    </div>
                    <div className="rr-team-result-battles"><CampaignBattleList summary={simulationResult.summary} route={simulationResult.route as CampaignRouteChoice}/></div>
                  </>
                )}
              </section>}
            </div>

            <aside className="rr-team-check-sidebar">
              <strong>Campaign readiness</strong>
              <div><span>Required battles</span><b>{requiredBattles}</b></div>
              <div><span>Trainer records</span><b>{coverage.encoded}/{coverage.required}</b></div>
              <div><span>Opponent IVs verified</span><b>{opponentIvCoverage.verifiedPokemon}/{opponentIvCoverage.requiredPokemon}</b></div>
              <div><span>Auto-build data</span><b>{readyProfiles}/{living.length}</b></div>
              <details><summary>Simulation assumptions and data notes</summary>
                <p>{ready ? 'Required trainer records and opponent IV spreads are verified. The trainer decision model is source-based and later-game/doubles decisions remain estimates.' : 'Required campaign records or opponent IV spreads are incomplete. Team Check will not guess missing battles or stats.'}</p>
                {missingPartnerTrainerNames.length > 0 && <p>Partner team NOT AVAILABLE for: {missingPartnerTrainerNames.join(', ')}. Campaign simulation is blocked until the required NPC partner team can be verified.</p>}
                <p><strong>Optimized-build assumptions used by the results:</strong></p>
                <ul>
                  <li><strong>IVs:</strong> 31 in all six stats.</li>
                  <li><strong>EVs:</strong> Hardcore mode uses 0 EVs in every stat (Minimal Grinding rules). Outside Hardcore, the baseline uses 252 EVs in the species' higher attacking stat, 252 Speed and 4 HP.</li>
                  <li><strong>Level:</strong> Each selected Pokémon is simulated at the applicable campaign level cap.</li>
                  <li><strong>Nature:</strong> The simulator chooses the best of the 25 natures at a team-optimization checkpoint. It keeps that choice through modeled locked sequences, including the Elite Four.</li>
                  <li><strong>Moves:</strong> It builds and selects the strongest legal four-move set available by that campaign checkpoint, using the run's learnset randomization when enabled.</li>
                  <li><strong>Abilities:</strong> It selects only from the run's verified randomized ability slots. Switching slots requires an available Ability Pill or Dream Patch; the selected ability is kept through modeled locked sequences, including the Elite Four.</li>
                  <li><strong>Held items:</strong> It equips the best modeled loadout from save-owned inventory, eligible reached pickups, unlocked shops and recorded trainer rewards. It does not assume every item is available from the start or that every item is obtainable. Shop stock is treated as purchasable after its unlock; the player's exact money balance is not simulated. Loadouts persist through modeled locked sequences.</li>
                  <li><strong>Team:</strong> It chooses the battle party from the living Nuzlocke roster; excluded and permanently dead Pokémon are not selected.</li>
                </ul>
                <p>These are optimized simulation assumptions, not claims about each captured Pokémon's actual in-game build. The uploaded save supplies run identity and randomizer settings; the Nuzlocke tracker supplies captures and deaths.</p>
                <p><strong>Can the build be obtained in-game at that point?</strong> Natures: yes. Radical Red 4.1 provides a Nature Changer in every Pokémon Center, so all 25 natures can be selected whenever the player can reach one; Team Check does not change nature during a locked sequence. Abilities: conditionally. Only the Pokémon's randomized regular/Hidden ability slots are considered, and changing slots requires the matching Ability Pill or Dream Patch. Team Check uses save-owned items before the Saffron Trainer Fan Club unlock and models that shop's renewable stock once reached. Held items: not all. Only modeled owned items, reachable eligible pickups, unlocked shop stock and recorded rewards are candidates; uncertain sources are excluded, and shop affordability is not checked.</p>
                <p>Decision model: {RR_TRAINER_AI_MODEL.label}. Results are estimates, not a byte-for-byte ROM emulation.</p>
              </details>
            </aside>
          </section>
        </>
      )}
    </div>
  );
}
