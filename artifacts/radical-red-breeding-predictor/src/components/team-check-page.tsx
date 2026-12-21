import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ShieldCheck, Skull } from 'lucide-react';
import { useLoadedSave } from '@/contexts/save-context';
import SpeciesSprite from '@/components/species-sprite';
import TeamCheckProfileEditor from '@/components/team-check-profile-editor';
import { speciesById } from '@/lib/run-data';
import { getPlayerProfileReadiness, readTeamCheckPlayerProfiles, TEAM_CHECK_PLAYER_PROFILE_STORAGE_KEY } from '@/lib/team-check-player-data';
import {
  canRunCampaignTeamCheck,
  CAMPAIGN_ROUTE_CHOICES,
  type CampaignRouteChoice,
  getMainStoryTrainerIndex,
  getCampaignTrainerTeamDataCoverage,
  getCampaignOpponentIvCoverage,
  readNuzlockeRoster,
} from '@/lib/team-check-data';

const STORAGE_KEY = 'rr-nuzlocke-log-v1';

export default function TeamCheckPage() {
  const { save } = useLoadedSave();
  const saveId = save?.uploadId ?? (save ? `legacy-${save.fileName}-${save.size}-${save.analysis.trainerId}` : '');
  const [revision, setRevision] = useState(0);
  const [routeChoice, setRouteChoice] = useState<'auto' | CampaignRouteChoice>('auto');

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
  const opponentIvCoverage = getCampaignOpponentIvCoverage(routeChoice === 'auto' ? undefined : routeChoice);
  const requiredBattles = campaignIndex.length;
  const ready = routeChoice === 'auto'
    ? canRunCampaignTeamCheck('west') && canRunCampaignTeamCheck('east')
    : canRunCampaignTeamCheck(routeChoice);
  const living = roster.filter((entry) => !entry.dead);
  const dead = roster.filter((entry) => entry.dead);
  const playerProfiles = useMemo(() => readTeamCheckPlayerProfiles(window.localStorage.getItem(TEAM_CHECK_PLAYER_PROFILE_STORAGE_KEY), saveId), [saveId, revision]);
  const profileReadiness = living.map((entry) => ({ entry, readiness: getPlayerProfileReadiness(playerProfiles[String(entry.routeId)]) }));
  const readyProfiles = profileReadiness.filter((item) => item.readiness.ready).length;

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
                : 'Automatic mode will report which route won the comparison in the campaign results. The battle simulator is still being completed, so no route is being declared the winner yet.'}
            </p>
          </section>

          <section className="rr-panel" style={{ padding: 16, marginTop: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 10 }}>
              {ready ? <ShieldCheck size={19} /> : <AlertTriangle size={19} />}
              <strong>{ready ? 'Campaign data verified' : 'Campaign simulation not yet available'}</strong>
            </div>
            <p style={{ margin: '0 0 10px', lineHeight: 1.5 }}>
              {ready
                ? 'Required trainer records and opponent IV spreads are verified. Battle simulation still requires complete player Pokémon battle data and the validated trainer decision model.'
                : campaignMissingTrainerIds.length > 0
                  ? 'The required-trainer reference still has missing or ambiguous campaign data. Team Check will not guess missing battles or team variants.'
                  : `Trainer teams are indexed, but ${opponentIvCoverage.missingPokemon.length} opponent IV spreads are not verified. Team Check will not assume perfect IVs or invent missing stats.`}
            </p>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13, opacity: 0.85 }}>
              <span>{requiredBattles} {routeChoice === 'auto' ? 'shared campaign' : 'required campaign'} entries indexed</span>
              <span>{coverage.encoded}/{coverage.required} trainer records covered</span>
              <span>{opponentIvCoverage.verifiedPokemon}/{opponentIvCoverage.requiredPokemon} opponent IV spreads verified</span>
              <span>{readyProfiles}/{living.length} living Pokémon have complete battle profiles</span>
            </div>
            <p style={{ margin: '10px 0 0', fontSize: 12, opacity: 0.68 }}>
              Team Check covers the standard main-story campaign, including the required Pokémon Tower progression battles, through the Elite Four and Champion. Postgame content after the Champion is excluded.
            </p>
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
              The uploaded save parser currently verifies run settings, not individual Pokémon IVs, EVs, natures, randomized abilities, or moves. Since Minimal Grinding Mode is off, Team Check cannot assume perfect IVs or EVs. These values must be read reliably from the save before damage simulations can be trusted.
            </p>
            <p style={{ margin: '10px 0 0', lineHeight: 1.5, opacity: 0.8 }}>
              Player battle profiles are stored locally and separately for each loaded save. A profile is considered complete only when level, nature, randomized ability, IVs, EVs, and at least one move with its exact PP are supplied. No values are defaulted.
            </p>
            <p style={{ margin: '10px 0 0', lineHeight: 1.5, opacity: 0.8 }}>
              No qualifying strategy or “unwinnable” result will be reported until trainer teams, opponent stats, player battle data, and the battle decision model are verified.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
