import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Circle, Skull, X, Layers, ListCollapse } from 'lucide-react';
import { useLoadedSave } from '@/contexts/save-context';
import { buildRunAvailability, speciesById, type RunLocation } from '@/lib/run-data';
import { detectScaledSpeciesState } from '@/lib/scaled-species';
import { selectRandomizerSpeciesPool, type RandomizerMetadata } from '@/lib/breeding-engine';
import randomizerMetadataData from '@/data/randomizer-metadata.json';
import SpeciesSprite from '@/components/species-sprite';

type EncounterStatus = 'caught' | 'failed';
type LogEntry = { status: EncounterStatus; dead?: boolean; routeId: number; updatedAt: number };
type Log = Record<string, LogEntry>;
const STORAGE_KEY = 'rr-nuzlocke-log-v1';
const RESET_EVENT = 'rr-nuzlocke-reset';

function readLog(): Log {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Log : {};
  } catch { return {}; }
}

function getPool() {
  const selected = selectRandomizerSpeciesPool(randomizerMetadataData as RandomizerMetadata);
  return selected?.pool ?? null;
}

function groupLocations(locations: Map<number, RunLocation[]>) {
  const groups = new Map<number, { id: number; name: string; speciesIds: Set<number> }>();
  for (const records of locations.values()) {
    for (const record of records) {
      let group = groups.get(record.areaId);
      if (!group) {
        group = { id: record.areaId, name: record.areaName, speciesIds: new Set() };
        groups.set(record.areaId, group);
      }
      group.speciesIds.add(record.actualSpeciesId);
    }
  }
  return [...groups.values()].map((group) => ({
    ...group,
    species: [...group.speciesIds].map((id) => speciesById.get(id)).filter((entry): entry is NonNullable<typeof entry> => Boolean(entry)).sort((a,b) => a.name.localeCompare(b.name)),
  })).sort((a,b) => a.id - b.id);
}

export default function NuzlockePage() {
  const { save } = useLoadedSave();
  const [log, setLog] = useState<Log>(() => readLog());
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const supported = Boolean(save?.versionConfirmed && save.analysis.flags.speciesRandomizer && !save.analysis.flags.scaledSpeciesRandomizer);
  const locations = useMemo(() => supported && save ? buildRunAvailability(save.analysis.trainerId, getPool()!) : null, [save, supported]);
  const routes = useMemo(() => locations ? groupLocations(locations) : [], [locations]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(log));
  }, [log]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const markedRouteIds = Object.values(log).map((entry) => entry.routeId);
      setExpanded((current) => {
        const next = { ...current };
        markedRouteIds.forEach((id) => { next[id] = false; });
        return next;
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [log]);

  useEffect(() => {
    const reset = () => setLog({});
    window.addEventListener(RESET_EVENT, reset);
    return () => window.removeEventListener(RESET_EVENT, reset);
  }, []);

  const caught = Object.values(log).filter((entry) => entry.status === 'caught').length;
  const failed = Object.values(log).filter((entry) => entry.status === 'failed').length;
  const dead = Object.values(log).filter((entry) => entry.status === 'caught' && entry.dead).length;

  const updateStatus = (speciesId: number, routeId: number, status: EncounterStatus) => {
    const key = String(speciesId);
    setLog((current) => {
      if (current[key]) return current;
      return { ...current, [key]: { status, routeId, updatedAt: Date.now() } };
    });
    setMenuFor(null);
  };
  const clearEntry = (speciesId: number) => setLog((current) => {
    const next = { ...current }; delete next[String(speciesId)]; return next;
  });
  const toggleDead = (speciesId: number) => setLog((current) => {
    const key = String(speciesId), entry = current[key];
    if (!entry || entry.status !== 'caught') return current;
    return { ...current, [key]: { ...entry, dead: !entry.dead, updatedAt: Date.now() } };
  });

  const allExpanded = routes.length > 0 && routes.every((route) => expanded[route.id] !== false);
  const toggleAll = () => setExpanded(Object.fromEntries(routes.map((route) => [route.id, !allExpanded])));
  const routeStatus = (id: number) => Object.entries(log).filter(([,entry]) => entry.routeId === id);

  return <div className="rr-page rr-nuzlocke-page">
    <header className="rr-nuzlocke-heading">
      <div><span className="rr-eyebrow">RUN TRACKER</span><h1>Nuzlocke Tracker</h1><p>Track one encounter per Pokémon across the run. Your log is stored in this browser and is separate from the uploaded save.</p></div>
      <div className="rr-nuzlocke-counts"><strong>{caught} caught</strong><span>·</span><strong>{failed} failed</strong><span>·</span><strong>{dead} dead</strong></div>
    </header>
    <div className="rr-nuzlocke-toolbar"><span>{routes.length} route / encounter areas</span><button type="button" onClick={toggleAll}>{allExpanded ? <ListCollapse size={16}/> : <Layers size={16}/>} {allExpanded ? 'Collapse all' : 'Expand all'}</button></div>
    {!supported ? <section className="rr-nuzlocke-notice"><strong>Load a supported randomized save</strong><p>{save?.analysis.flags.scaledSpeciesRandomizer ? 'Scaled Species mapping is not supported by this encounter tracker yet.' : 'Upload and confirm your Radical Red 4.1 save with the normal Species Randomizer enabled to calculate the Pokémon available at each route.'}</p></section> : routes.map((route) => {
      const isExpanded = expanded[route.id] !== false;
      const statuses = routeStatus(route.id);
      return <section className="rr-route-card" key={route.id}>
        <button className="rr-route-header" type="button" onClick={() => setExpanded((current) => ({...current,[route.id]:!isExpanded}))}>
          <span className="rr-route-title"><span className="rr-route-id">{route.id}</span><strong>{route.name}</strong></span>
          <span className="rr-route-summary">{statuses.length ? statuses.length+' marked' : 'No encounter marked'} {isExpanded ? <ChevronDown size={18}/> : <ChevronRight size={18}/>}</span>
        </button>
        {isExpanded && <div className="rr-route-grid">{route.species.map((pokemon) => {
          const entry = log[String(pokemon.id)];
          return <div className={'rr-encounter-tile'+(entry ? ' is-'+entry.status : '')+(entry?.dead ? ' is-dead' : '')} key={pokemon.id}>
            <button type="button" className="rr-encounter-main" onClick={() => entry ? clearEntry(pokemon.id) : setMenuFor(menuFor === pokemon.id ? null : pokemon.id)} aria-label={entry ? 'Undo '+pokemon.name+' status' : 'Mark encounter for '+pokemon.name}>
              <SpeciesSprite speciesId={pokemon.id} name={pokemon.name} size="medium"/>
              <strong>{pokemon.name}</strong>
              <span className="rr-encounter-indicator">{entry?.dead ? <><Skull size={15}/>{pokemon.name}</> : entry?.status === 'caught' ? <><Check size={15}/>{pokemon.name}</> : entry?.status === 'failed' ? <><X size={15}/>{'Failed'}</> : <><Circle size={14}/>Unmarked</>}</span>
            </button>
            {entry?.status === 'caught' && <button type="button" className="rr-mark-dead" onClick={() => toggleDead(pokemon.id)}>{entry.dead ? 'Undo death' : 'Mark dead'}</button>}
            {menuFor === pokemon.id && !entry && <div className="rr-encounter-menu"><button type="button" onClick={() => updateStatus(pokemon.id,route.id,'caught')}>✓ Caught</button><button type="button" onClick={() => updateStatus(pokemon.id,route.id,'failed')}>✕ Failed</button><button type="button" onClick={() => setMenuFor(null)}>Cancel</button></div>}
          </div>;
        })}</div>}
      </section>;
    })}
    <p className="rr-nuzlocke-footnote">Encounter options are generated from the uploaded randomized run. Marking an encounter never changes or writes to your save file.</p>
  </div>;
}
