import { useEffect, useMemo, useState } from 'react';
import { Info, Search, Package, MapPin } from 'lucide-react';
import itemData from '@/data/radical-red-items.json';
import randomizerMetadataData from '@/data/randomizer-metadata.json';
import SpeciesSprite from '@/components/species-sprite';
import { isSupportedSave, useLoadedSave } from '@/contexts/save-context';
import { selectRandomizerSpeciesPool, type RandomizerMetadata } from '@/lib/breeding-engine';
import { buildRunAvailability, formatLocation, getLocationsForSpecies, heldItemRecords } from '@/lib/run-data';

type ItemCategory = 'Item' | 'TM' | 'HM' | 'Mega Stone' | 'Z-Crystal' | 'Wild-held item';
type ItemRecord = {
  id: string;
  name: string;
  category: ItemCategory;
  area: string;
  location: string;
  notes: string[];
  speciesId?: number;
  slot?: number;
};

const data = itemData as {
  overworld: { area: string; items: { name: string; location: string }[] }[];
  tms: { num: string; move: string; location: string; notes: string[] }[];
  hms: { num: string; move: string; location: string; notes: string[] }[];
  megaStones: { name: string; location: string }[];
  zCrystals: { name: string; location: string }[];
};
const selectedPool = selectRandomizerSpeciesPool(randomizerMetadataData as RandomizerMetadata);
const inGameSpeciesIds = new Set(selectedPool?.pool.speciesIds ?? []);

function buildItemRecords(heldRecords: typeof heldItemRecords): ItemRecord[] {
  const entries: ItemRecord[] = [];
  const dedicatedNames = new Set([...data.megaStones, ...data.zCrystals].map((entry) => entry.name.toLocaleLowerCase()));
  for (const area of data.overworld) {
    for (const item of area.items) {
      if (/^(TM|HM)\s/i.test(item.name) || dedicatedNames.has(item.name.toLocaleLowerCase())) continue;
      entries.push({ id: 'world:' + area.area + ':' + item.name + ':' + item.location, name: item.name, category: 'Item', area: area.area, location: item.location, notes: [] });
    }
  }
  for (const tm of data.tms) entries.push({ id: 'tm:' + tm.num, name: 'TM ' + tm.num + ' - ' + tm.move, category: 'TM', area: '', location: tm.location, notes: tm.notes ?? [] });
  for (const hm of data.hms) entries.push({ id: 'hm:' + hm.num, name: 'HM ' + hm.num + ' - ' + hm.move, category: 'HM', area: '', location: hm.location, notes: hm.notes ?? [] });
  for (const stone of data.megaStones) entries.push({ id: 'mega:' + stone.name, name: stone.name, category: 'Mega Stone', area: '', location: stone.location, notes: [] });
  for (const crystal of data.zCrystals) entries.push({ id: 'z:' + crystal.name, name: crystal.name, category: 'Z-Crystal', area: '', location: crystal.location, notes: [] });
  for (const held of heldRecords) entries.push({
    id: 'held:' + held.speciesId + ':' + held.slot + ':' + held.itemId,
    name: held.itemName,
    category: 'Wild-held item',
    area: held.speciesName,
    location: 'Held by ' + held.speciesName + ' · slot ' + held.slot,
    notes: [],
    speciesId: held.speciesId,
    slot: held.slot,
  });
  const deduped = new Map<string, ItemRecord>();
  const priority: Record<ItemCategory, number> = { Item: 0, TM: 1, HM: 1, 'Mega Stone': 2, 'Z-Crystal': 2, 'Wild-held item': 0 };
  for (const entry of entries) {
    const key = (entry.name + '|' + entry.location).toLocaleLowerCase();
    const existing = deduped.get(key);
    if (!existing || priority[entry.category] > priority[existing.category]) deduped.set(key, entry);
  }
  return [...deduped.values()].sort((a, b) => a.name.localeCompare(b.name) || a.area.localeCompare(b.area));
}

function itemSpriteSlug(entry: ItemRecord) {
  if (entry.category === 'TM' || entry.category === 'HM') {
    const number = entry.name.match(/^(?:TM|HM)\\s*(\\d+)/i)?.[1];
    if (number) return entry.category.toLowerCase() + String(Number(number)).padStart(2, '0');
  }
  return entry.name
    .replace(/^TM\\s*\\d+\\s*[-–:]\\s*/i, '')
    .replace(/^HM\\s*\\d+\\s*[-–:]\\s*/i, '')
    .replace(/\\s*\\[x\\d+\\]/i, '')
    .normalize('NFD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const ITEM_ICON_BASE = 'https://raw.githubusercontent.com/msikma/pokesprite/master/icons';
const ITEM_ICON_FOLDERS = [
  'medicine', 'ball', 'battle-item', 'berry', 'ev-item', 'evo-item',
  'fossil', 'gem', 'hold-item', 'incense', 'key-item', 'mail', 'mega-stone',
  'memory', 'mint', 'mulch', 'other-item', 'plate', 'shard', 'valuable-item',
  'flute', 'storage', 'apricorn', 'exp-candy', 'petal', 'scarf',
];

function itemSpriteCandidates(entry: ItemRecord) {
  const slug = itemSpriteSlug(entry);
  const candidates: string[] = [];
  if (entry.category === 'Mega Stone') {
    candidates.push(ITEM_ICON_BASE + '/mega-stone/' + slug + '.png');
  } else if (entry.category === 'Z-Crystal') {
    candidates.push(ITEM_ICON_BASE + '/z-crystals/' + slug + '--bag.png');
    candidates.push(ITEM_ICON_BASE + '/z-crystals/' + slug + '--held.png');
  } else if (entry.category === 'TM') {
    candidates.push(ITEM_ICON_BASE + '/tm/normal.png');
  } else if (entry.category === 'HM') {
    candidates.push(ITEM_ICON_BASE + '/hm/water.png');
  } else {
    for (const folder of ITEM_ICON_FOLDERS) {
      candidates.push(ITEM_ICON_BASE + '/' + folder + '/' + slug + '.png');
    }
  }
  candidates.push('https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/' + slug + '.png');
  candidates.push(ITEM_ICON_BASE + '/etc/unknown-item.png');
  return [...new Set(candidates)];
}

function ItemSprite({ entry }: { entry: ItemRecord }) {
  const sources = useMemo(() => itemSpriteCandidates(entry), [entry.id]);
  const [sourceIndex, setSourceIndex] = useState(0);
  useEffect(() => setSourceIndex(0), [entry.id]);
  return (
    <div className="rr-item-image-wrap">
      {sourceIndex < sources.length ? (
        <img
          className="rr-item-image"
          src={sources[sourceIndex]}
          alt={entry.name}
          title={entry.name}
          loading="lazy"
          decoding="async"
          onError={() => setSourceIndex((index) => Math.min(index + 1, sources.length))}
        />
      ) : <Package size={25} aria-label="Item image unavailable" />}
    </div>
  );
}

const categoryOptions = ['All categories', 'Item', 'TM', 'HM', 'Mega Stone', 'Z-Crystal', 'Wild-held item'];

export default function HeldItemsPage() {
  const { save, catalogMode } = useLoadedSave();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All categories');
  const [visibleLimit, setVisibleLimit] = useState(60);
  const supported = isSupportedSave(save);
  const heldRecords = useMemo(
    () => catalogMode === 'in-game' ? heldItemRecords.filter((record) => inGameSpeciesIds.has(record.speciesId)) : heldItemRecords,
    [catalogMode],
  );
  const allItems = useMemo(() => buildItemRecords(heldRecords), [heldRecords]);
  const locationsBySpecies = useMemo(() => {
    if (!supported || !save || !selectedPool) return null;
    return buildRunAvailability(save.analysis.trainerId, selectedPool.pool);
  }, [save, supported]);
  const filteredItems = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return allItems.filter((entry) => {
      if (category !== 'All categories' && entry.category !== category) return false;
      if (!query) return true;
      return [entry.name, entry.category, entry.area, entry.location, ...entry.notes].some((value) => value.toLocaleLowerCase().includes(query));
    });
  }, [allItems, search, category]);
  const visibleItems = filteredItems.slice(0, visibleLimit);

  const counts = {
    overworld: data.overworld.reduce((sum, area) => sum + area.items.length, 0),
    tms: data.tms.length,
    hms: data.hms.length,
    mega: data.megaStones.length,
    z: data.zCrystals.length,
  };
  const locationRecordCount = counts.overworld + counts.tms + counts.hms + counts.mega + counts.z;

  return (
    <div className="rr-page">
      <section className="rr-page-intro">
        <div>
          <div className="rr-eyebrow">RADICAL RED 4.1 · ITEM LOCATIONS</div>
          <h1>Item catalogue.</h1>
          <p>Search items, key items, TMs, HMs, Mega Stones, Z-Crystals, and Pokémon held-item data. Search also checks locations and requirements.</p>
        </div>
      </section>

      <div className="rr-run-notice is-ready">
        <Info size={17} />
        <span>Item locations are fixed game data and are not changed by the Pokémon species, ability, or moveset randomizers. Mode restrictions and prerequisites are shown in each entry when documented.</span>
      </div>

      <section className="rr-listing-section" aria-labelledby="item-catalogue-title">
        <div className="rr-section-heading">
          <div>
            <span className="rr-eyebrow">FULL SEARCH · LOCATION · REQUIREMENTS</span>
            <h2 id="item-catalogue-title">Find an item</h2>
          </div>
          <span className="rr-result-count">{filteredItems.length.toLocaleString()} results</span>
        </div>

        <label className="rr-search-field">
          <Search size={18} aria-hidden="true" />
          <span className="visually-hidden">Search item names, locations, and requirements</span>
          <input value={search} onChange={(event) => { setSearch(event.currentTarget.value); setVisibleLimit(60); }} placeholder="Search an item, Mega Stone, HM requirement, location..." autoComplete="off" />
        </label>

        <div className="rr-item-filter-row">
          <label htmlFor="rr-item-category">Category</label>
          <select id="rr-item-category" value={category} onChange={(event) => { setCategory(event.currentTarget.value); setVisibleLimit(60); }}>
            {categoryOptions.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
          {(search || category !== 'All categories') && <button type="button" onClick={() => { setSearch(''); setCategory('All categories'); setVisibleLimit(60); }}>Clear filters</button>}
        </div>

        {filteredItems.length ? (
          <div className="rr-item-catalogue-grid">
            {visibleItems.map((entry) => {
              const heldLocations = entry.speciesId ? getLocationsForSpecies(locationsBySpecies, entry.speciesId) : [];
              return (
                <article className={'rr-item-catalogue-card' + (entry.speciesId ? ' is-held-item' : '')} key={entry.id}>
                  <div className="rr-item-card-main">
                    <ItemSprite entry={entry} />
                    <div className="rr-item-card-title">
                      <div className="rr-item-catalogue-card-heading">
                        <span className={'rr-item-category rr-item-category-' + entry.category.toLowerCase().replace(/[^a-z]+/g, '-')}>{entry.category}</span>
                        {entry.area && !entry.speciesId && <span className="rr-item-area">{entry.area}</span>}
                      </div>
                      <h3>{entry.name}</h3>
                    </div>
                  </div>
                  {entry.speciesId && (
                    <div className="rr-held-item-holder">
                      <SpeciesSprite speciesId={entry.speciesId} name={entry.area} size="small" />
                      <div><strong>{entry.area}</strong><span>Held item · Slot {entry.slot}</span></div>
                    </div>
                  )}
                  <div className="rr-item-location-label"><MapPin size={14} /> {entry.speciesId ? 'Pokémon location in this run' : 'Location & requirements'}</div>
                  {entry.speciesId ? (
                    !supported ? <p>Load and confirm a supported randomized save to show this Pokémon's run locations.</p>
                    : heldLocations.length ? (
                      <ul className="rr-held-run-locations">
                        {heldLocations.slice(0, 3).map((location) => <li key={location.areaId + ':' + location.bucket}>{formatLocation(location)}</li>)}
                      </ul>
                    ) : <p>No verified encounter location for this Pokémon in the loaded run.</p>
                  ) : <p>{entry.location}</p>}
                  {entry.notes.length > 0 && <ul className="rr-item-notes">{entry.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>}
                  {entry.speciesId && heldLocations.length > 3 && (
                    <details className="rr-item-all-locations"><summary>Show all {heldLocations.length} locations</summary><ul className="rr-held-run-locations">{heldLocations.slice(3).map((location) => <li key={location.areaId + ':' + location.bucket}>{formatLocation(location)}</li>)}</ul></details>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rr-empty-state">No items match “{search}”. Try another item name, location, or requirement.</div>
        )}
        {filteredItems.length > visibleLimit && <div className="rr-item-load-more"><span>Showing {visibleItems.length.toLocaleString()} of {filteredItems.length.toLocaleString()} results</span><button type="button" onClick={() => setVisibleLimit((limit) => limit + 60)}>Show 60 more</button></div>}
      </section>

      <div className="rr-data-note rr-item-source-note">
        <Package size={15} />
        <span>{locationRecordCount.toLocaleString()} fixed item-location records across 65 areas. Location guide: <a href="https://radicalredtracker.com/items-tms" target="_blank" rel="noreferrer">Radical Red Tracker · Items &amp; TMs</a>. Held-item entries come from the bundled Radical Red Pokédex data. A missing requirement means none was stated in the source; it does not guarantee that no condition exists.</span>
      </div>
    </div>
  );
}
