import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CircleAlert,
  Egg,
  X,
  MapPin,
  Search,
} from 'lucide-react';
import randomizerMetadataData from '@/data/randomizer-metadata.json';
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
  species,
  speciesById,
  type RunLocation,
} from '@/lib/run-data';
import { isSupportedSave, useLoadedSave } from '@/contexts/save-context';
import SpeciesSprite from '@/components/species-sprite';
import PokemonInfoCard from '@/components/pokemon-info-card';
import { detectScaledSpeciesState } from '@/lib/scaled-species';

function getSelectedPool() {
  const result = selectRandomizerSpeciesPool(
    randomizerMetadataData as RandomizerMetadata,
  );
  if (!result) {
    throw new Error('The bundled Radical Red species pool is invalid or missing.');
  }
  return result;
}

const selectedPool = getSelectedPool();
const pool = selectedPool.pool;
const poolKey = selectedPool.key;
const poolSpeciesIds = new Set(pool.speciesIds);
const catalogSpecies = [...poolSpeciesIds]
  .map((id) => speciesById.get(id))
  .filter((entry): entry is SpeciesRecord => Boolean(entry))
  .sort((a, b) => a.dexNumber - b.dexNumber || a.id - b.id);
const uniquePoolCount = poolSpeciesIds.size;

function Availability({
  supported,
  locations,
  unverified = false,
}: {
  supported: boolean;
  locations: RunLocation[];
  unverified?: boolean;
}) {
  if (unverified) {
    return (
      <div className="rr-availability is-neutral">
        <CircleAlert size={14} />
        <span>NOT VERIFIED · Scaled Species mapping is unknown</span>
      </div>
    );
  }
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
  unverified,
  emptyMessage,
  className = '',
}: {
  entry: SpeciesRecord | null;
  label: string;
  role: 'target' | 'parent' | 'hatch';
  supported: boolean;
  locations: RunLocation[];
  unverified?: boolean;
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
          <Availability supported={supported} locations={locations} unverified={unverified} />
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
  const { save } = useLoadedSave();
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedParentId, setSelectedParentId] = useState<number | null>(null);
  const [popupOpen, setPopupOpen] = useState(false);

  const supported = isSupportedSave(save);
  const scaledState = detectScaledSpeciesState(Boolean(save?.analysis.flags.scaledSpeciesRandomizer), save?.analysis.scaledSpeciesEventFlags);
  const displayCatalogSpecies = useMemo(() => {
    const ids = scaledState.enabled ? (scaledState.pool?.speciesIds ?? []) : [...poolSpeciesIds];
    return [...new Set(ids)].map((id) => speciesById.get(id))
      .filter((entry): entry is SpeciesRecord => Boolean(entry))
      .sort((a, b) => a.dexNumber - b.dexNumber || a.id - b.id);
  }, [scaledState.pool]);

  const locationsBySpecies = useMemo(() => {
    if (!supported || !save || scaledState.enabled) return null;
    return buildRunAvailability(save.analysis.trainerId, pool);
  }, [save, supported, scaledState.enabled]);

  const selectedSpecies =
    selectedId === null ? null : speciesById.get(selectedId) ?? null;

  const filteredSpecies = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return displayCatalogSpecies;
    return displayCatalogSpecies.filter(
      (entry) =>
        entry.name.toLocaleLowerCase().includes(query) ||
        String(entry.id) === query,
    );
  }, [search, displayCatalogSpecies]);

  const visibleSpecies = filteredSpecies;

  useEffect(() => {
    if (!popupOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPopupOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [popupOpen]);

  const evolutionFamily = selectedSpecies
    ? species.filter((entry) => entry.id === selectedSpecies.ancestorId || entry.ancestorId === selectedSpecies.ancestorId)
        .sort((a, b) => a.dexNumber - b.dexNumber || a.id - b.id)
    : [];
  const previousStages = selectedSpecies
    ? evolutionFamily.filter((entry) => entry.dexNumber < selectedSpecies.dexNumber)
    : [];
  const previousEvolution = previousStages.length ? previousStages[previousStages.length - 1] : null;
  const nextEvolutions = selectedSpecies
    ? evolutionFamily.filter((entry) => entry.dexNumber > selectedSpecies.dexNumber)
    : [];

  const reverseRoutes = useMemo(() => {
    if (!supported || !save || !selectedSpecies || scaledState.enabled) return [];
    return findReverseBreedingRoutes(
      selectedSpecies.id,
      save.analysis.trainerId,
      pool,
      species,
    );
  }, [save, selectedSpecies, supported, scaledState.enabled]);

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
    if (!supported || !save || !selectedSpecies || scaledState.enabled) return null;
    return predictDayCareEgg(
      selectedSpecies.id,
      save.analysis.trainerId,
      pool,
      speciesById,
    );
  }, [save, selectedSpecies, supported, scaledState.enabled]);

  const runNote = !save
    ? 'Load your Radical Red 4.1 save to calculate outcomes for its Trainer ID.'
    : save.analysis.flags.scaledSpeciesRandomizer
      ? scaledState.pool ? `SCALED SPECIES · ${scaledState.checkpoint} · ${scaledState.pool.count.toLocaleString()} pool slots. Species mapping, breeding results, and randomized locations are NOT VERIFIED yet.` : `SCALED SPECIES · ${scaledState.checkpoint} · ${scaledState.note} Individual species predictions are NOT VERIFIED.`
      : !save.analysis.flags.speciesRandomizer
        ? 'This save does not have the standard species randomizer enabled.'
        : !save.versionConfirmed
          ? 'Confirm that this save is from Radical Red 4.1 before running calculations. The save structure does not identify the game version.'
          : `Default pool ${poolKey} selected · ${pool.count.toLocaleString()} ordered slots · ${uniquePoolCount.toLocaleString()} unique species. Moveset and ability randomizers do not change egg species.`;

  return (
    <div className="rr-page">
      <div className="rr-pc-workspace"><div className="rr-pc-main">
      {runNote !== '' && (scaledState.enabled || !supported || !save?.versionConfirmed) && <p className="rr-compatibility-note" role="status">{runNote}</p>}

      <section className="rr-species-picker rr-pc-storage" aria-labelledby="species-picker-title">
        <div className="rr-pc-toolbar">
          <div className="rr-pc-toolbar-title">
            <span className="rr-pc-computer-mark">PC</span>
            <div>
              <span className="rr-eyebrow">STORAGE SYSTEM</span>
              <h2 id="species-picker-title">Pokémon Storage</h2>
            </div>
          </div>
          <div className="rr-pc-box-indicator">
            <span className="rr-pc-led" />
            <strong>ALL BOXES</strong>
            <span>{visibleSpecies.length} Pokémon</span>
          </div>
        </div>
        <div className="rr-pc-search-row">
          <label className="rr-search-field">
            <Search size={18} aria-hidden="true" />
            <span className="visually-hidden">Search Pokémon by name or internal ID</span>
            <input
              value={search}
              onChange={(event) => {
                setSearch(event.currentTarget.value);
              }}
              placeholder="Find a Pokémon by name or ID…"
              autoComplete="off"
            />
            {search && (
              <button
                type="button"
                className="rr-clear-search"
                onClick={() => {
                  setSearch('');
                }}
                aria-label="Clear search"
              >
                Clear
              </button>
            )}
          </label>
          <span className="rr-pc-total-count">{filteredSpecies.length.toLocaleString()} matches</span>
        </div>
        {filteredSpecies.length > 0 ? (
          <>
            <div className="rr-species-grid rr-pc-grid" role="list" aria-label="Pokémon in the randomizer pool">
              {visibleSpecies.map((entry, index) => (
                <button
                  key={entry.id}
                  type="button"
                  className={`rr-species-tile rr-pc-slot${selectedId === entry.id ? ' is-selected' : ''}`}
                  onMouseEnter={() => setSelectedId(entry.id)}
                  onFocus={() => setSelectedId(entry.id)}
                  onClick={() => { setSelectedId(entry.id); setPopupOpen(true); }}
                  aria-pressed={selectedId === entry.id}
                  aria-label={`Select ${entry.name}, internal ID ${entry.id}`}
                  role="listitem"
                >
                  <SpeciesSprite speciesId={entry.id} name={entry.name} size="large" />
                </button>
              ))}
            </div>

          </>
        ) : (
          <div className="rr-empty-state">No Pokémon in this pool match “{search}”.</div>
        )}
      </section>

        </div>
        <aside className="rr-pc-detail" aria-label="Selected Pokémon details">
          {selectedSpecies ? (
            <>
              <header className="rr-pc-detail-heading">
                <div><h2>{selectedSpecies.name}</h2><span>#{selectedSpecies.dexNumber}</span></div>
                <span className={scaledState.enabled ? 'rr-detail-status' : supported ? (getLocationsForSpecies(locationsBySpecies, selectedSpecies.id).length ? 'rr-detail-status is-obtainable' : 'rr-detail-status is-unavailable') : 'rr-detail-status'}>{scaledState.enabled ? 'NOT VERIFIED' : !supported ? 'LOAD SAVE' : getLocationsForSpecies(locationsBySpecies, selectedSpecies.id).length ? 'OBTAINABLE' : 'NOT AVAILABLE'}</span>
              </header>
              <PokemonInfoCard species={selectedSpecies} />

            </>
          ) : (
            <div className="rr-detail-empty"><span className="rr-pc-computer-mark">PC</span><h2>Select a Pokémon</h2><p>Choose a species from storage to view types, randomized abilities, base stats, evolution family, and run availability.</p></div>
          )}
        </aside>
      </div>


      {popupOpen && selectedSpecies && (
        <div className="rr-info-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPopupOpen(false); }}>
          <section className="rr-info-modal rr-breeding-popup" role="dialog" aria-modal="true" aria-labelledby="rr-popup-title">
            <button type="button" className="rr-info-modal-close" onClick={() => setPopupOpen(false)} aria-label="Close Pokémon popup"><X size={20} /></button>
            <header className="rr-popup-heading"><div><span className="rr-eyebrow">POKÉMON DETAILS</span><h2 id="rr-popup-title">{selectedSpecies.name}</h2></div><span>#{selectedSpecies.dexNumber}</span></header>
            <PokemonInfoCard species={selectedSpecies} />
            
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
                              unverified={scaledState.enabled}
                              locations={
                                selectedParent
                                  ? getLocationsForSpecies(
                                      locationsBySpecies,
                                      selectedParent.entry.id,
                                    )
                                  : []
                              }
                              emptyMessage={
                                scaledState.enabled
                                  ? 'Scaled Species breeding mapping is not verified yet.'
                                  : supported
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
                              unverified={scaledState.enabled}
                              locations={
                                forwardPrediction
                                  ? getLocationsForSpecies(
                                      locationsBySpecies,
                                      forwardPrediction.hatchSpecies.id,
                                    )
                                  : []
                              }
                              emptyMessage={
                                scaledState.enabled
                                  ? 'Scaled Species hatch mapping is not verified yet.'
                                  : supported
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
            
                      {supported && !scaledState.enabled && reverseRoutes.length === 0 && (
                        <div className="rr-inline-warning">
                          No compatible parent route for this target was found in the
                          bundled pool.
                        </div>
                      )}
                    </section>
            <section className="rr-detail-evolution">
              <h3>Evolution</h3>
              <div className="rr-evolution-navigation">
                {previousEvolution ? <button type="button" onClick={() => setSelectedId(previousEvolution.id)}><span>← Previous</span><SpeciesSprite speciesId={previousEvolution.id} name={previousEvolution.name} size="medium" /><strong>{previousEvolution.name}</strong></button> : <span className="rr-evolution-placeholder">No previous stage</span>}
                <div className="rr-evolution-current"><SpeciesSprite speciesId={selectedSpecies.id} name={selectedSpecies.name} size="medium" /><strong>{selectedSpecies.name}</strong></div>
                <div className="rr-evolution-next">{nextEvolutions.length ? nextEvolutions.map((entry) => <button type="button" key={entry.id} onClick={() => setSelectedId(entry.id)}><span>Next →</span><SpeciesSprite speciesId={entry.id} name={entry.name} size="medium" /><strong>{entry.name}</strong></button>) : <span className="rr-evolution-placeholder">No next stage listed</span>}</div>
              </div>
              <p className="rr-detail-muted">Evolution requirements are not present in the bundled Radical Red 4.1 data. No level, item, friendship, move, or time requirement is assumed.</p>
            </section>
            <section className="rr-detail-locations">
              <h3>Locations</h3>
              {(() => { const locations = getLocationsForSpecies(locationsBySpecies, selectedSpecies.id); return scaledState.enabled ? <Availability supported locations={[]} unverified /> : !supported ? <Availability supported={false} locations={[]} /> : locations.length ? <><div className="rr-location-primary">{formatLocation(locations[0])}</div>{locations.length > 1 && <details className="rr-all-locations"><summary>Show {locations.length - 1} more locations</summary><ul className="rr-location-list">{locations.slice(1).map((location) => <li key={`${location.areaId}-${location.bucket}-${location.displayName ?? ''}`}>{formatLocation(location)}</li>)}</ul></details>}</> : <Availability supported locations={[]} />; })()}
            </section>

            
          </section>
        </div>
      )}
    </div>
  );
}
