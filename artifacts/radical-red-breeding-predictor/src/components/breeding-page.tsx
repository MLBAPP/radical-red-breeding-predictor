import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CircleAlert,
  Egg,
  X,
  MapPin,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import randomizerMetadataData from '@/data/randomizer-metadata.json';
import { getSearchMatchRank } from '@/lib/search-ranking';
import {
  canBreedWithDitto,
  findReverseBreedingRoutes,
  predictDayCareEgg,
  selectRandomizerSpeciesPool,
  type RandomizerMetadata,
  type SpeciesRecord,
} from '@/lib/breeding-engine';
import {
  buildRunAvailability,
  formatLocation,
  getLocationsForSpecies,
  getEvolutionsForSpecies,
  getPreviousEvolutionsForSpecies,
  species,
  speciesById,
  type RunLocation,
} from '@/lib/run-data';
import { isSupportedSave, useLoadedSave } from '@/contexts/save-context';
import SpeciesSprite from '@/components/species-sprite';
import PokemonInfoCard from '@/components/pokemon-info-card';
import { detectScaledSpeciesState, getAllMilestonesSpeciesPool } from '@/lib/scaled-species';

function getSelectedPool() {
  const result = selectRandomizerSpeciesPool(
    randomizerMetadataData as RandomizerMetadata,
  );
  if (!result) {
    throw new Error('The bundled Radical Red species pool is invalid or missing.');
  }
  return result;
}

const BOX_WALLPAPERS = [
  "https://archives.bulbagarden.net/media/upload/c/c4/Box_Simple_FRLG.png",
  "https://archives.bulbagarden.net/media/upload/a/a7/Box_Forest_FRLG.png",
  "https://archives.bulbagarden.net/media/upload/c/ce/Box_City_FRLG.png",
  "https://archives.bulbagarden.net/media/upload/b/ba/Box_Desert_FRLG.png",
  "https://archives.bulbagarden.net/media/upload/e/ed/Box_Savanna_FRLG.png",
  "https://archives.bulbagarden.net/media/upload/5/55/Box_Crag_FRLG.png",
  "https://archives.bulbagarden.net/media/upload/8/84/Box_Volcano_FRLG.png",
  "https://archives.bulbagarden.net/media/upload/5/54/Box_Snow_FRLG.png",
  "https://archives.bulbagarden.net/media/upload/9/90/Box_Cave_FRLG.png",
  "https://archives.bulbagarden.net/media/upload/b/b0/Box_Beach_FRLG.png",
  "https://archives.bulbagarden.net/media/upload/5/59/Box_Seafloor_FRLG.png",
  "https://archives.bulbagarden.net/media/upload/5/54/Box_River_FRLG.png",
  "https://archives.bulbagarden.net/media/upload/7/7e/Box_Sky_FRLG.png",
  "https://archives.bulbagarden.net/media/upload/3/3e/Box_Stars_FRLG.png",
  "https://archives.bulbagarden.net/media/upload/e/e7/Box_Pok%C3%A9Center_FRLG.png",
  "https://archives.bulbagarden.net/media/upload/0/0a/Box_Tiles_FRLG.png"
];

const selectedPool = getSelectedPool();
const pool = selectedPool.pool;
const poolKey = selectedPool.key;
const poolSpeciesIds = new Set(pool.speciesIds);
const inGameSpecies = [...poolSpeciesIds]
  .map((id) => speciesById.get(id))
  .filter((entry): entry is SpeciesRecord => Boolean(entry))
  .sort((a, b) => a.dexNumber - b.dexNumber || a.id - b.id);
const allCatalogSpecies = [...speciesById.values()].sort((a, b) => a.dexNumber - b.dexNumber || a.id - b.id);
const uniquePoolCount = poolSpeciesIds.size;

function Availability({
  supported,
  locations,
}: {
  supported: boolean;
  locations: RunLocation[];
}) {
  if (!supported) {
    return (
      <div className="rr-availability is-neutral">
        <CircleAlert size={14} />
        <span>Load a supported randomized save</span>
      </div>
    );
  }

  if (locations.length === 0) {
    return (
      <div className="rr-availability is-missing">
        <CircleAlert size={14} />
        <span>No verified location in bundled encounter data</span>
      </div>
    );
  }

  return (
    <div className="rr-availability-wrap">
      <div className="rr-availability is-available">
        <MapPin size={14} />
        <span>Found in this run</span>
      </div>
      <ul className="rr-location-list">
        {locations.slice(0, 3).map((location) => (
          <li key={`${location.areaId}-${location.bucket}-${location.displayName ?? ''}`}>
            {formatLocation(location)}
          </li>
        ))}
      </ul>
      {locations.length > 3 && (
        <details className="rr-all-locations">
          <summary>Show all {locations.length} locations</summary>
          <ul className="rr-location-list">
            {locations.slice(3).map((location) => (
              <li
                key={`${location.areaId}-${location.bucket}-${location.displayName ?? ''}`}
              >
                {formatLocation(location)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function SpeciesNode({
  entry,
  label,
  role,
  supported,
  locations,
  emptyMessage,
  className = '',
}: {
  entry: SpeciesRecord | null;
  label: string;
  role: 'target' | 'parent' | 'hatch';
  supported: boolean;
  locations: RunLocation[];
  emptyMessage?: string;
  className?: string;
}) {
  return (
    <section className={`rr-breed-node rr-breed-node-${role} ${className}`}>
      <span className="rr-node-label">{label}</span>
      {entry ? (
        <>
          <SpeciesSprite
            speciesId={entry.id}
            name={entry.name}
            size="large"
          />
          <h3>{entry.name}</h3>
          <span className="rr-internal-id">Internal ID {entry.id}</span>
          <Availability supported={supported} locations={locations} />
        </>
      ) : (
        <div className="rr-node-empty">
          <Egg size={28} />
          <p>{emptyMessage}</p>
        </div>
      )}
    </section>
  );
}

export default function BreedingPage() {
  const { save, catalogMode } = useLoadedSave();
  const [search, setSearch] = useState('');
  const [boxPage, setBoxPage] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedParentId, setSelectedParentId] = useState<number | null>(null);
  const [popupOpen, setPopupOpen] = useState(false);
  const [popupTab, setPopupTab] = useState<'info' | 'stats'>('info');
  const [hoveredId, setHoveredId] = useState<number | null>(null);
  const [availabilityView, setAvailabilityView] = useState<'current' | 'all-milestones'>('current');

  const scaledState = detectScaledSpeciesState(Boolean(save?.analysis.flags.scaledSpeciesRandomizer), save?.analysis.scaledSpeciesEventFlags);
  const allMilestonesPool = useMemo(() => getAllMilestonesSpeciesPool(), []);
  const previewingAllMilestones = scaledState.enabled && availabilityView === 'all-milestones';
  const activePool = scaledState.enabled ? (previewingAllMilestones ? allMilestonesPool : scaledState.pool) : pool;
  const supported = Boolean(save?.versionConfirmed && (scaledState.enabled ? activePool !== null : isSupportedSave(save)));
  const displayCatalogSpecies = useMemo(() => {
    const ids = scaledState.enabled ? (activePool?.speciesIds ?? []) : [...poolSpeciesIds];
    return [...new Set(ids)].map((id) => speciesById.get(id)).filter((entry): entry is SpeciesRecord => Boolean(entry)).sort((a,b)=>a.dexNumber-b.dexNumber||a.id-b.id);
  }, [scaledState.enabled, activePool]);
  const locationsBySpecies = useMemo(() => {
    if (!supported || !save || !activePool) return null;
    return buildRunAvailability(save.analysis.trainerId, activePool);
  }, [save, supported, activePool]);

  const selectedSpecies =
    selectedId === null ? null : speciesById.get(selectedId) ?? null;
  const hoveredSpecies =
    hoveredId === null ? null : speciesById.get(hoveredId) ?? null;
  const panelSpecies = hoveredSpecies ?? (popupOpen ? selectedSpecies : null);

  const filteredSpecies = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const sourceSpecies = scaledState.enabled ? displayCatalogSpecies : catalogMode === 'in-game' ? inGameSpecies : allCatalogSpecies;
    if (!query) return sourceSpecies;
    return sourceSpecies
      .map((entry, index) => ({
        entry,
        index,
        rank: String(entry.id) === query ? 0 : getSearchMatchRank(entry.name, query),
      }))
      .filter((result) => Number.isFinite(result.rank))
      .sort((a, b) => a.rank - b.rank || a.index - b.index)
      .map((result) => result.entry);
  }, [search, catalogMode, scaledState.enabled, displayCatalogSpecies]);

  const pageSize = 30;
  const pageCount = Math.max(1, Math.ceil(filteredSpecies.length / pageSize));
  const visibleSpecies = filteredSpecies.slice(boxPage * pageSize, (boxPage + 1) * pageSize);

  useEffect(() => {
    if (!popupOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPopupOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [popupOpen]);

  const previousEvolutions = selectedSpecies
    ? getPreviousEvolutionsForSpecies(selectedSpecies.id)
        .flatMap((option) => {
          const source = speciesById.get(option.speciesId);
          return source ? [{ ...source, evolutionRequirement: option.requirement }] : [];
        })
        .filter((entry, index, entries) =>
          entries.findIndex((candidate) => candidate.id === entry.id) === index,
        )
    : [];
  const nextEvolutions = selectedSpecies
    ? getEvolutionsForSpecies(selectedSpecies.id).flatMap((option) => {
        const target = speciesById.get(option.speciesId);
        return target ? [{ ...target, evolutionRequirement: option.requirement }] : [];
      })
    : [];

  const reverseRoutes = useMemo(() => {
    if (!supported || !save || !selectedSpecies || !activePool) return [];
    return findReverseBreedingRoutes(
      selectedSpecies.id,
      save.analysis.trainerId,
      activePool,
      species,
    );
  }, [save, selectedSpecies, supported, activePool]);

  const parentChoices = useMemo(() => {
    const byId = new Map<
      number,
      {
        entry: SpeciesRecord;
        baseSpeciesId: number;
        intermediateSpecies: SpeciesRecord;
      }
    >();
    for (const route of reverseRoutes) {
      for (const entry of route.parentSpecies) {
        // Ditto is an internal compatibility shortcut, not a Pokémon the player needs to obtain.
        if (
          entry.name.toLocaleLowerCase() !== 'ditto' &&
          entry.id !== selectedSpecies?.id &&
          !byId.has(entry.id)
        ) {
          byId.set(entry.id, {
            entry,
            baseSpeciesId: route.baseSpecies.id,
            intermediateSpecies: route.intermediateSpecies,
          });
        }
      }
    }
    return [...byId.values()].sort((a, b) => {
      const aAvailable = getLocationsForSpecies(
        locationsBySpecies,
        a.entry.id,
      ).length > 0;
      const bAvailable = getLocationsForSpecies(
        locationsBySpecies,
        b.entry.id,
      ).length > 0;
      if (aAvailable !== bAvailable) return aAvailable ? -1 : 1;
      const aBase = a.entry.id === a.baseSpeciesId;
      const bBase = b.entry.id === b.baseSpeciesId;
      if (aBase !== bBase) return aBase ? -1 : 1;
      return a.entry.name.localeCompare(b.entry.name);
    });
  }, [locationsBySpecies, reverseRoutes]);

  useEffect(() => {
    setSelectedParentId(null);
  }, [selectedId, save?.analysis.trainerId]);

  const selectedParent =
    parentChoices.find((choice) => choice.entry.id === selectedParentId) ??
    parentChoices[0] ??
    null;

  const forwardPrediction = useMemo(() => {
    if (!supported || !save || !selectedSpecies || !activePool) return null;
    return predictDayCareEgg(
      selectedSpecies.id,
      save.analysis.trainerId,
      activePool,
      speciesById,
    );
  }, [save, selectedSpecies, supported, activePool]);

  const runNote = !save
    ? 'Load your Radical Red 4.1 save to calculate outcomes for its Trainer ID.'
    : scaledState.enabled
      ? scaledState.pool ? `SCALED SPECIES · ${scaledState.checkpoint} · ${scaledState.pool.count.toLocaleString()} ordered pool slots. Species and Day Care mapping are empirically verified for the tested checkpoints.` : `SCALED SPECIES · ${scaledState.checkpoint} · ${scaledState.note} Predictions are unavailable for this branch.`
      : !save.analysis.flags.speciesRandomizer
        ? 'This save does not have the standard species randomizer enabled.'
        : !save.versionConfirmed
          ? 'Confirm that this save is from Radical Red 4.1 before running calculations. The save structure does not identify the game version.'
          : `Default pool ${poolKey} selected · ${pool.count.toLocaleString()} ordered slots · ${uniquePoolCount.toLocaleString()} unique species. Moveset and ability randomizers do not change egg species.`;

  return (
    <div className="rr-page">
      <div className="rr-pc-workspace" onMouseLeave={() => setHoveredId(null)}><div className="rr-pc-main">
      {scaledState.enabled && <div className="rr-availability-mode"><label htmlFor="rr-availability-view">Species availability</label><select id="rr-availability-view" value={availabilityView} onChange={(event) => { setAvailabilityView(event.currentTarget.value as 'current' | 'all-milestones'); setBoxPage(0); setSelectedId(null); setPopupOpen(false); }}><option value="current">Current progress · {scaledState.pool?.count ?? 'N/A'} slots</option><option value="all-milestones" disabled={!allMilestonesPool}>All milestones · {allMilestonesPool?.count ?? 'N/A'} slots</option></select>{previewingAllMilestones && <p>Preview only — this does not change your save or current in-game progress.</p>}</div>}
      {runNote !== '' && (scaledState.enabled || !supported || !save?.versionConfirmed) && <p className="rr-compatibility-note" role="status">{previewingAllMilestones ? `ALL MILESTONES PREVIEW · ${activePool?.count.toLocaleString()} ordered pool slots. Breeding calculations use the final progression pool.` : runNote}</p>}

      {catalogMode === "in-game" && <div className="rr-pool-count-row" aria-label="In-game Pokémon pool count"><strong>{inGameSpecies.length.toLocaleString()} / {allCatalogSpecies.length.toLocaleString()}</strong><span>in-game pool</span></div>}
      <section className="rr-species-picker rr-pc-storage" aria-label="Pokémon storage box">
        <div className="rr-pc-box-shell" style={{ "--rr-box-wallpaper": `url("${BOX_WALLPAPERS[boxPage % BOX_WALLPAPERS.length]}")` } as React.CSSProperties}>
          <div className="rr-pc-toolbar rr-pc-wallpaper-controls">
            <div className="rr-pc-toolbar-title">
              <div className="rr-box-navigation">
                <button type="button" aria-label="Previous box" onClick={() => setBoxPage((page) => (page - 1 + pageCount) % pageCount)}><ChevronLeft size={17}/></button>
                <input id="species-picker-title" className="rr-box-search-input" aria-label="Search Pokémon or select a box" value={search} onChange={(event) => { setSearch(event.currentTarget.value); setBoxPage(0); }} placeholder={"Box " + (boxPage + 1)} autoComplete="off" />
                <button type="button" aria-label="Next box" onClick={() => setBoxPage((page) => (page + 1) % pageCount)}><ChevronRight size={17}/></button>
              </div>
            </div>
          </div>
          {filteredSpecies.length > 0 ? (
            <div className="rr-species-grid rr-pc-grid" role="list" aria-label="Pokémon in the randomizer pool">
              {visibleSpecies.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={`rr-species-tile rr-pc-slot${selectedId === entry.id ? ' is-selected' : ''}`}
                  onMouseEnter={() => setHoveredId(entry.id)}
                  onFocus={() => setHoveredId(entry.id)}
                  onClick={() => { setSelectedId(entry.id); setPopupTab('info'); setPopupOpen(true); }}
                  aria-pressed={selectedId === entry.id}
                  aria-label={`Select ${entry.name}, internal ID ${entry.id}`}
                  role="listitem"
                >
                  <SpeciesSprite speciesId={entry.id} name={entry.name} size="small" variant="box" />
                </button>
              ))}
            </div>
          ) : (
            <div className="rr-empty-state">No Pokémon in this pool match “{search}”.</div>
          )}
        </div>
      </section>

        </div>
        {panelSpecies && (
          <aside className="rr-pc-detail rr-hover-panel" aria-label={panelSpecies.name + " quick information"}>
            <header className="rr-pc-detail-heading">
              <div><h2>{panelSpecies.name}</h2><span>#{panelSpecies.dexNumber}</span></div>
              <span className={supported ? (getLocationsForSpecies(locationsBySpecies, panelSpecies.id).length ? 'rr-detail-status is-obtainable' : 'rr-detail-status is-unavailable') : 'rr-detail-status'}>{!supported ? 'LOAD SAVE' : getLocationsForSpecies(locationsBySpecies, panelSpecies.id).length ? 'OBTAINABLE' : 'NOT AVAILABLE'}</span>
            </header>
            <PokemonInfoCard species={panelSpecies} mode="hover" />
          </aside>
        )}
      </div>


      {popupOpen && selectedSpecies && (
        <div className="rr-info-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPopupOpen(false); }}>
          <section className="rr-info-modal rr-breeding-popup" role="dialog" aria-modal="true" aria-label={`${selectedSpecies.name} details`}>
            <button type="button" className="rr-info-modal-close" onClick={() => setPopupOpen(false)} aria-label="Close Pokémon popup"><X size={20} /></button>
            <PokemonInfoCard species={selectedSpecies} mode="popup" activeTab={popupTab} onTabChange={setPopupTab}
              onSelectMega={(speciesId) => { setSelectedId(speciesId); setPopupTab("info"); setPopupOpen(true); }}
              previousEvolution={previousEvolutions[0]?.name}
              nextEvolution={nextEvolutions[0]?.name}
              onPreviousEvolution={() => previousEvolutions[0] && setSelectedId(previousEvolutions[0].id)}
              onNextEvolution={() => nextEvolutions[0] && setSelectedId(nextEvolutions[0].id)}
            />
            {popupTab === "info" && <>


            
                    <section className="rr-breeding-section" aria-labelledby="breeding-title">
                      <div className="rr-section-heading">
                        <div>
                          <span className="rr-eyebrow">02 · DAY CARE OUTCOME</span>
                          <h2 id="breeding-title">Breeding map</h2>
                        </div>
                        <span className="rr-formula-note">Egg mapping is applied twice</span>
                      </div>
            
                          <div className="rr-breeding-board">
                        <div className="rr-pair-grid">
                          <div className="rr-pair-column">
                            <SpeciesNode
                              entry={selectedParent?.entry ?? null}
                              label="Required parent"
                              role="parent"
                              supported={supported}
                              locations={
                                selectedParent
                                  ? getLocationsForSpecies(
                                      locationsBySpecies,
                                      selectedParent.entry.id,
                                    )
                                  : []
                              }
                              emptyMessage={
                                supported
                                  ? 'No compatible parent was found in the verified pool.'
                                  : 'Load a supported randomized save.'
                              }
                            />
                            {parentChoices.length > 1 && (
                              <label className="rr-parent-select">
                                <span>Other compatible parents</span>
                                <select
                                  value={selectedParent?.entry.id ?? ''}
                                  onChange={(event) =>
                                    setSelectedParentId(Number(event.currentTarget.value))
                                  }
                                >
                                  {parentChoices.map(({ entry }) => (
                                    <option key={entry.id} value={entry.id}>
                                      {entry.name}
                                      {getLocationsForSpecies(locationsBySpecies, entry.id)
                                        .length === 0
                                        ? ' · no verified location'
                                        : ''}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}
                            {selectedParent && (
                              <div className="rr-parent-instruction">
                                Breed <strong>{selectedParent.entry.name}</strong> to hatch
                                the selected target. Route:{' '}
                                <strong>
                                  Original/base{' '}
                                  {speciesById.get(selectedParent.baseSpeciesId)?.name ??
                                    selectedParent.entry.name}
                                  {' → First replacement '}
                                  {selectedParent.intermediateSpecies.name}
                                  {' → Final hatch '}
                                  {selectedSpecies.name}
                                </strong>
                              </div>
                            )}
                          </div>
            
                          <div className="rr-between-arrow" aria-hidden="true">
                            <ArrowRight size={21} />
                          </div>
            
                          <div className="rr-pair-column">
                            <SpeciesNode
                              entry={forwardPrediction?.hatchSpecies ?? null}
                              label={`${selectedSpecies.name} hatch result`}
                              role="hatch"
                              supported={supported}
                              locations={
                                forwardPrediction
                                  ? getLocationsForSpecies(
                                      locationsBySpecies,
                                      forwardPrediction.hatchSpecies.id,
                                    )
                                  : []
                              }
                              emptyMessage={
                                supported
                                  ? canBreedWithDitto(selectedSpecies)
                                    ? 'No hatch result was found for this species.'
                                    : 'This Pokémon cannot produce an egg through the supported Day Care route.'
                                  : 'Load a supported randomized save.'
                              }
                            />
                            {forwardPrediction && (
                              <p className="rr-hatch-caption">
                                Original/base {forwardPrediction.baseSpecies.name}
                                {' → First replacement '}
                                {forwardPrediction.intermediateSpecies.name}
                                {' → Final hatch '}
                                {forwardPrediction.hatchSpecies.name}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
            
                      {supported && reverseRoutes.length === 0 && (
                        <div className="rr-inline-warning">
                          No compatible parent route for this target was found in the
                          bundled pool.
                        </div>
                      )}
                    </section>
            <section className="rr-detail-locations">
              <h3>Locations</h3>
              {(() => { const locations = getLocationsForSpecies(locationsBySpecies, selectedSpecies.id); return !supported ? <Availability supported={false} locations={[]} /> : locations.length ? <><div className="rr-location-primary">{formatLocation(locations[0])}</div>{locations.length > 1 && <details className="rr-all-locations"><summary>Show {locations.length - 1} more locations</summary><ul className="rr-location-list">{locations.slice(1).map((location) => <li key={`${location.areaId}-${location.bucket}-${location.displayName ?? ''}`}>{formatLocation(location)}</li>)}</ul></details>}</> : <Availability supported locations={[]} />; })()}
            </section>
            </>}

            
          </section>
        </div>
      )}
    </div>
  );
}
