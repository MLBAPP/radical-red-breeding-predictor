import { useMemo, useState } from 'react';
import { CircleAlert, Info, MapPin, Search } from 'lucide-react';
import randomizerMetadataData from '@/data/randomizer-metadata.json';
import {
  selectRandomizerSpeciesPool,
  type RandomizerMetadata,
  type SpeciesRecord,
} from '@/lib/breeding-engine';
import {
  buildRunAvailability,
  formatLocation,
  getLocationsForSpecies,
  heldItemRecords,
  speciesById,
  type RunLocation,
} from '@/lib/run-data';
import { isSupportedSave, useLoadedSave } from '@/contexts/save-context';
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
const poolSpeciesIds = new Set(selectedPool.pool.speciesIds);
const poolHeldItemRecords = heldItemRecords.filter((record) =>
  poolSpeciesIds.has(record.speciesId),
);

type HolderGroup = {
  species: SpeciesRecord;
  records: typeof poolHeldItemRecords;
};

function HolderAvailability({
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
        <span>No verified encounter location</span>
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
          <li key={`${location.areaId}-${location.bucket}`}>
            {formatLocation(location)}
          </li>
        ))}
      </ul>
      {locations.length > 3 && (
        <details className="rr-all-locations">
          <summary>Show all {locations.length} locations</summary>
          <ul className="rr-location-list">
            {locations.slice(3).map((location) => (
              <li key={`${location.areaId}-${location.bucket}`}>
                {formatLocation(location)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export default function HeldItemsPage() {
  const { save, catalogMode } = useLoadedSave();
  const [search, setSearch] = useState('');
  const supported = isSupportedSave(save);

  const locationsBySpecies = useMemo(() => {
    if (!supported || !save) return null;
    return buildRunAvailability(save.analysis.trainerId, selectedPool.pool);
  }, [save, supported]);

  const filteredRecords = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const sourceRecords = catalogMode === 'in-game' ? poolHeldItemRecords : heldItemRecords;
    if (!query) return sourceRecords;
    return sourceRecords.filter((record) => {
      const name = speciesById.get(record.speciesId)?.name ?? record.speciesName;
      return (
        name.toLocaleLowerCase().includes(query) ||
        record.itemName.toLocaleLowerCase().includes(query) ||
        String(record.itemId) === query ||
        String(record.speciesId) === query
      );
    });
  }, [search, catalogMode]);

  const holders = useMemo(() => {
    const grouped = new Map<number, HolderGroup>();
    for (const record of filteredRecords) {
      const entry = speciesById.get(record.speciesId);
      if (!entry) continue;
      const group = grouped.get(entry.id);
      if (group) {
        group.records.push(record);
      } else {
        grouped.set(entry.id, { species: entry, records: [record] });
      }
    }
    return [...grouped.values()].sort((a, b) =>
      a.species.name.localeCompare(b.species.name),
    );
  }, [filteredRecords]);

  const holderSpeciesCount = new Set(
    (catalogMode === 'in-game' ? poolHeldItemRecords : heldItemRecords).map((record) => record.speciesId),
  ).size;

  return (
    <div className="rr-page">
      <section className="rr-page-intro">
        <div>
          <div className="rr-eyebrow">RUN DATA · SPECIES HELD ITEMS</div>
          <h1>Held items, with run locations.</h1>
          <p>
            Search a Pokémon or an item to see the bundled item slots and where
            that randomized species appears in your save.
          </p>
        </div>
        <div className="rr-pool-summary">
          <span>Pool species with items</span>
          <strong>{holderSpeciesCount}</strong>
          <small>{poolHeldItemRecords.length} item slots</small>
          <small>no odds invented</small>
        </div>
      </section>

      <div className="rr-run-notice">
        <Info size={17} />
        <span>
          The source lists item slots but does not provide held-item odds. Slot
          1 and slot 2 are shown without assigning probabilities.
        </span>
      </div>

      <section className="rr-listing-section" aria-labelledby="held-items-title">
        <div className="rr-section-heading">
          <div>
            <span className="rr-eyebrow">SEARCHABLE SPECIES AND ITEMS</span>
            <h2 id="held-items-title">Held item lookup</h2>
          </div>
          <span className="rr-result-count">
            {holders.length} Pokémon
          </span>
        </div>

        <label className="rr-search-field">
          <Search size={18} aria-hidden="true" />
          <span className="visually-hidden">
            Search by Pokémon name, item name, or internal ID
          </span>
          <input
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
            placeholder="Search Pokémon, item, or internal ID"
            autoComplete="off"
          />
        </label>

        {holders.length ? (
          <div className="rr-held-list">
            {holders.map(({ species: entry, records }) => {
              const locations = getLocationsForSpecies(
                locationsBySpecies,
                entry.id,
              );
              return (
                <article className="rr-held-row" key={entry.id}>
                  <div className="rr-held-species">
                    <SpeciesSprite
                      speciesId={entry.id}
                      name={entry.name}
                      size="medium"
                    />
                    <div>
                      <h3>{entry.name}</h3>
                      <span>Internal ID {entry.id}</span>
                    </div>
                  </div>
                  <div className="rr-held-slots" aria-label={`${entry.name} held items`}>
                    {records
                      .sort((a, b) => a.slot - b.slot)
                      .map((record) => (
                        <div
                          className="rr-held-slot"
                          key={`${record.slot}-${record.itemId}`}
                        >
                          <span>Slot {record.slot}</span>
                          <strong>{record.itemName}</strong>
                          <small>Item ID {record.itemId}</small>
                        </div>
                      ))}
                  </div>
                  <HolderAvailability
                    supported={supported}
                    locations={locations}
                  />
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rr-empty-state">
            No pool Pokémon or held items match “{search}”.
          </div>
        )}
      </section>

      <p className="rr-data-note">
        Only species in the selected randomizer pool are listed. A red location
        status means this source data has no matching encounter or gift record;
        it is not proof that every other acquisition route is impossible.
      </p>
    </div>
  );
}
