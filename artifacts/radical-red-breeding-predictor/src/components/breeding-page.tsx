import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  CircleAlert,
  Egg,
  Info,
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
  getGameCornerMappings,
  getLocationsForSpecies,
  runDataCounts,
  species,
  speciesById,
  type RunLocation,
} from '@/lib/run-data';
import { useLoadedSave } from '@/contexts/save-context';
import SpeciesSprite from '@/components/species-sprite';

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
  .sort((a, b) => a.name.localeCompare(b.name));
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
        {locations.length > 3 && (
          <li className="rr-more-locations">+{locations.length - 3} more locations</li>
        )}
      </ul>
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
          {role === 'parent' ? (
            <div className="rr-parent-pair">
              <div className="rr-parent-pair-member">
                <SpeciesSprite
                  speciesId={entry.id}
                  name={entry.name}
                  size="large"
                />
                <h3>{entry.name}</h3>
                <span className="rr-internal-id">Internal ID {entry.id}</span>
              </div>
              <span className="rr-parent-plus" aria-hidden="true">
                +
              </span>
              <div className="rr-parent-pair-member">
                <SpeciesSprite speciesId={132} name="Ditto" size="large" />
                <h3>Ditto</h3>
                <span className="rr-internal-id">Fixed parent</span>
              </div>
            </div>
          ) : (
            <>
              <SpeciesSprite
                speciesId={entry.id}
                name={entry.name}
                size="large"
              />
              <h3>{entry.name}</h3>
              <span className="rr-internal-id">Internal ID {entry.id}</span>
            </>
          )}
          <Availability
            supported={supported}
            locations={locations}
          />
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
  const [visibleCount, setVisibleCount] = useState(60);

  const supported = Boolean(
    save?.analysis.flags.speciesRandomizer &&
      !save.analysis.flags.scaledSpeciesRandomizer,
  );

  const locationsBySpecies = useMemo(() => {
    if (!supported || !save) return null;
    return buildRunAvailability(save.analysis.trainerId, pool);
  }, [save, supported]);

  const selectedSpecies =
    selectedId === null ? null : speciesById.get(selectedId) ?? null;

  const filteredSpecies = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return catalogSpecies;
    return catalogSpecies.filter(
      (entry) =>
        entry.name.toLocaleLowerCase().includes(query) ||
        String(entry.id) === query,
    );
  }, [search]);

  const visibleSpecies = filteredSpecies.slice(0, visibleCount);

  const reverseRoutes = useMemo(() => {
    if (!supported || !save || !selectedSpecies) return [];
    return findReverseBreedingRoutes(
      selectedSpecies.id,
      save.analysis.trainerId,
      pool,
      species,
    );
  }, [save, selectedSpecies, supported]);

  const parentChoices = useMemo(() => {
    const byId = new Map<
      number,
      { entry: SpeciesRecord; baseSpeciesId: number }
    >();
    for (const route of reverseRoutes) {
      for (const entry of route.parentSpecies) {
        if (!byId.has(entry.id)) {
          byId.set(entry.id, { entry, baseSpeciesId: route.baseSpecies.id });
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
    if (!supported || !save || !selectedSpecies) return null;
    return predictDayCareEgg(
      selectedSpecies.id,
      save.analysis.trainerId,
      pool,
      speciesById,
    );
  }, [save, selectedSpecies, supported]);

  const gameCornerMappings = useMemo(() => {
    if (!supported || !save) return [];
    return getGameCornerMappings(save.analysis.trainerId, pool);
  }, [save, supported]);

  const runNote = !save
    ? 'Load your Radical Red 4.1 save to calculate outcomes for its Trainer ID.'
    : save.analysis.flags.scaledSpeciesRandomizer
      ? 'This save uses scaled species randomization. The bundled direct species pool does not apply.'
      : !save.analysis.flags.speciesRandomizer
        ? 'This save does not have the standard species randomizer enabled.'
        : `Default pool ${poolKey} selected · ${pool.count.toLocaleString()} ordered slots · ${uniquePoolCount.toLocaleString()} unique species. Moveset and ability randomizers do not change egg species.`;

  return (
    <div className="rr-page">
      <section className="rr-page-intro">
        <div>
          <div className="rr-eyebrow">DAY CARE · RADICAL RED 4.1</div>
          <h1>Know the egg before you breed.</h1>
          <p>
            Choose a Pokémon from the run pool. The lookup shows a compatible
            parent for Ditto and the hatch result if you breed the selected
            Pokémon with Ditto.
          </p>
        </div>
        <div className="rr-pool-summary">
          <span>Randomizer pool</span>
          <strong>{pool.count.toLocaleString()}</strong>
          <small>ordered mapping slots</small>
          <small>{uniquePoolCount.toLocaleString()} unique species</small>
        </div>
      </section>

      <div
        className={`rr-run-notice${supported ? ' is-ready' : ''}`}
        role="status"
      >
        <Info size={17} />
        <span>{runNote}</span>
      </div>

      <section className="rr-species-picker" aria-labelledby="species-picker-title">
        <div className="rr-section-heading">
          <div>
            <span className="rr-eyebrow">01 · PICK A POKÉMON</span>
            <h2 id="species-picker-title">Search the run pool</h2>
          </div>
          <span className="rr-result-count">
            {filteredSpecies.length.toLocaleString()} Pokémon
          </span>
        </div>
        <label className="rr-search-field">
          <Search size={18} aria-hidden="true" />
          <span className="visually-hidden">Search Pokémon by name or internal ID</span>
          <input
            value={search}
            onChange={(event) => {
              setSearch(event.currentTarget.value);
              setVisibleCount(60);
            }}
            placeholder="Search by Pokémon name or internal ID"
            autoComplete="off"
          />
          {search && (
            <button
              type="button"
              className="rr-clear-search"
              onClick={() => setSearch('')}
              aria-label="Clear search"
            >
              Clear
            </button>
          )}
        </label>
        {filteredSpecies.length > 0 ? (
          <>
            <div className="rr-species-grid" role="list" aria-label="Pokémon in the randomizer pool">
              {visibleSpecies.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={`rr-species-tile${selectedId === entry.id ? ' is-selected' : ''}`}
                  onClick={() => setSelectedId(entry.id)}
                  aria-pressed={selectedId === entry.id}
                  aria-label={`Select ${entry.name}, internal ID ${entry.id}`}
                  role="listitem"
                >
                  <SpeciesSprite speciesId={entry.id} name={entry.name} size="medium" />
                  <span className="rr-species-tile-name">{entry.name}</span>
                  <span className="rr-species-tile-id">ID {entry.id}</span>
                </button>
              ))}
            </div>
            {visibleSpecies.length < filteredSpecies.length && (
              <button
                className="rr-load-more"
                type="button"
                onClick={() => setVisibleCount((count) => count + 60)}
              >
                Show more Pokémon
                <ArrowDown size={15} />
              </button>
            )}
          </>
        ) : (
          <div className="rr-empty-state">
            No Pokémon in this pool match “{search}”.
          </div>
        )}
      </section>

      {selectedSpecies && (
        <section className="rr-breeding-section" aria-labelledby="breeding-title">
          <div className="rr-section-heading">
            <div>
              <span className="rr-eyebrow">02 · DAY CARE OUTCOME</span>
              <h2 id="breeding-title">Breeding map</h2>
            </div>
            <span className="rr-formula-note">Egg mapping is applied twice</span>
          </div>

          <div className="rr-breeding-board">
            <SpeciesNode
              entry={selectedSpecies}
              label="Selected target"
              role="target"
              supported={supported}
              locations={getLocationsForSpecies(
                locationsBySpecies,
                selectedSpecies.id,
              )}
              className="rr-target-node"
            />

            <div className="rr-target-connector" aria-hidden="true">
              <span>Find a parent and check this Pokémon’s own egg</span>
              <ArrowDown size={18} />
            </div>

            <div className="rr-pair-grid">
              <div className="rr-pair-column">
                <SpeciesNode
                  entry={selectedParent?.entry ?? null}
                  label="Compatible parent + Ditto"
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
                    Breed <strong>{selectedParent.entry.name}</strong> with
                    Ditto to hatch the selected target.
                  </div>
                )}
              </div>

              <div className="rr-between-arrow" aria-hidden="true">
                <ArrowRight size={21} />
              </div>

              <div className="rr-pair-column">
                <SpeciesNode
                  entry={forwardPrediction?.hatchSpecies ?? null}
                  label={`${selectedSpecies.name} + Ditto`}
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
                        : 'This Pokémon cannot breed with Ditto.'
                      : 'Load a supported randomized save.'
                  }
                />
                {forwardPrediction && (
                  <p className="rr-hatch-caption">
                    Hatch result from breeding {selectedSpecies.name} with Ditto.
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
      )}

      <section className="rr-game-corner" aria-labelledby="game-corner-title">
        <div className="rr-section-heading">
          <div>
            <span className="rr-eyebrow">RUN-SPECIFIC STATIC REWARDS</span>
            <h2 id="game-corner-title">Celadon Game Corner</h2>
          </div>
          <span className="rr-result-count">
            {runDataCounts.gameCornerOffers} listed species
          </span>
        </div>
        <p className="rr-section-copy">
          Original exchange species mapped to the actual species in this save.
          The source data lists the Game Corner exchange separately from the
          Mansion shard vendor.
        </p>
        {!supported ? (
          <div className="rr-empty-state">
            Load a save with the standard species randomizer to calculate the
            Game Corner results.
          </div>
        ) : (
          <div className="rr-game-corner-grid">
            {gameCornerMappings.map((mapping, index) => (
              <div
                className="rr-game-corner-row"
                key={`${mapping.originalSpeciesId}-${index}`}
              >
                <div className="rr-game-corner-mon">
                  {mapping.originalSpecies && (
                    <SpeciesSprite
                      speciesId={mapping.originalSpecies.id}
                      name={mapping.originalSpecies.name}
                      size="small"
                    />
                  )}
                  <span>{mapping.originalSpecies?.name ?? 'Unknown source species'}</span>
                </div>
                <ArrowRight size={15} aria-hidden="true" />
                <div className="rr-game-corner-mon">
                  {mapping.actualSpecies && (
                    <SpeciesSprite
                      speciesId={mapping.actualSpecies.id}
                      name={mapping.actualSpecies.name}
                      size="small"
                    />
                  )}
                  <strong>{mapping.actualSpecies?.name ?? 'Unknown result'}</strong>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <p className="rr-data-note">
        Encounter locations are mapped once from the pinned Radical Red
        Pokédex source data. Red availability means no matching source location
        was found; it does not rule out other unlisted ways to obtain a species.
      </p>
    </div>
  );
}
