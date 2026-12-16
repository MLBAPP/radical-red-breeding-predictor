import { useMemo, useState } from 'react';
import { Info, Search, Package, MapPin } from 'lucide-react';
import itemData from '@/data/radical-red-items.json';
import { heldItemRecords } from '@/lib/run-data';

type ItemCategory = 'Item' | 'TM' | 'HM' | 'Mega Stone' | 'Z-Crystal' | 'Wild-held item';
type ItemRecord = { id: string; name: string; category: ItemCategory; area: string; location: string; notes: string[] };

const data = itemData as {
  overworld: { area: string; items: { name: string; location: string }[] }[];
  tms: { num: string; move: string; location: string; notes: string[] }[];
  hms: { num: string; move: string; location: string; notes: string[] }[];
  megaStones: { name: string; location: string }[];
  zCrystals: { name: string; location: string }[];
};

function buildItemRecords(): ItemRecord[] {
  const entries: ItemRecord[] = [];
  const dedicatedNames = new Set([...data.megaStones, ...data.zCrystals].map((entry) => entry.name.toLocaleLowerCase()));
  for (const area of data.overworld) {
    for (const item of area.items) {
      if (/^(TM|HM)\s/i.test(item.name) || dedicatedNames.has(item.name.toLocaleLowerCase())) continue;
      const category: ItemCategory = /^TM\s/i.test(item.name) ? 'TM' : /^HM\s/i.test(item.name) ? 'HM' : 'Item';
      entries.push({ id: 'world:' + area.area + ':' + item.name + ':' + item.location, name: item.name, category, area: area.area, location: item.location, notes: [] });
    }
  }
  for (const tm of data.tms) entries.push({ id: 'tm:' + tm.num, name: 'TM ' + tm.num + ' - ' + tm.move, category: 'TM', area: '', location: tm.location, notes: tm.notes ?? [] });
  for (const hm of data.hms) entries.push({ id: 'hm:' + hm.num, name: 'HM ' + hm.num + ' - ' + hm.move, category: 'HM', area: '', location: hm.location, notes: hm.notes ?? [] });
  for (const stone of data.megaStones) entries.push({ id: 'mega:' + stone.name, name: stone.name, category: 'Mega Stone', area: '', location: stone.location, notes: [] });
  for (const crystal of data.zCrystals) entries.push({ id: 'z:' + crystal.name, name: crystal.name, category: 'Z-Crystal', area: '', location: crystal.location, notes: [] });
  for (const held of heldItemRecords) entries.push({
    id: 'held:' + held.speciesId + ':' + held.slot + ':' + held.itemId,
    name: held.itemName,
    category: 'Wild-held item',
    area: held.speciesName,
    location: 'Held by ' + held.speciesName + ' · slot ' + held.slot,
    notes: ['Configured held-item data. The source does not specify a theft/capture probability.'],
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

const allItems = buildItemRecords();
const categoryOptions = ['All categories', 'Item', 'TM', 'HM', 'Mega Stone', 'Z-Crystal', 'Wild-held item'];

export default function HeldItemsPage() {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All categories');
  const [visibleLimit, setVisibleLimit] = useState(60);
  const filteredItems = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return allItems.filter((entry) => {
      if (category !== 'All categories' && entry.category !== category) return false;
      if (!query) return true;
      return [entry.name, entry.category, entry.area, entry.location, ...entry.notes].some((value) => value.toLocaleLowerCase().includes(query));
    });
  }, [search, category]);

  const visibleItems = filteredItems.slice(0, visibleLimit);

  const counts = {
    overworld: data.overworld.reduce((sum, area) => sum + area.items.length, 0),
    tms: data.tms.length,
    hms: data.hms.length,
    mega: data.megaStones.length,
    z: data.zCrystals.length,
  };

  return (
    <div className="rr-page">
      <section className="rr-page-intro">
        <div>
          <div className="rr-eyebrow">RADICAL RED 4.1 · ITEM LOCATIONS</div>
          <h1>Item catalogue.</h1>
          <p>Search items, key items, TMs, HMs, Mega Stones, Z-Crystals, and Pokémon held-item data. Search also checks locations and requirements.</p>
        </div>
        <div className="rr-pool-summary rr-item-catalogue-summary">
          <span>Source guide entries · 65 areas</span>
          <strong>{(counts.overworld + counts.tms + counts.hms + counts.mega + counts.z).toLocaleString()}</strong>
          <small>{counts.overworld} overworld · {counts.tms} TMs · {counts.hms} HMs</small>
          <small>{counts.mega} Mega Stones · {counts.z} Z-Crystals</small>
          <small>+ {heldItemRecords.length.toLocaleString()} wild-held item slots</small>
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
            {visibleItems.map((entry) => (
              <article className="rr-item-catalogue-card" key={entry.id}>
                <div className="rr-item-catalogue-card-heading">
                  <span className={'rr-item-category rr-item-category-' + entry.category.toLowerCase().replace(/[^a-z]+/g, '-')}>{entry.category}</span>
                  {entry.area && <span className="rr-item-area">{entry.area}</span>}
                </div>
                <h3>{entry.name}</h3>
                <div className="rr-item-location-label"><MapPin size={14} /> Location &amp; requirements</div>
                <p>{entry.location}</p>
                {entry.notes.length > 0 && <ul className="rr-item-notes">{entry.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>}
              </article>
            ))}
          </div>
        ) : (
          <div className="rr-empty-state">No items match “{search}”. Try another item name, location, or requirement.</div>
        )}
        {filteredItems.length > visibleLimit && <div className="rr-item-load-more"><span>Showing {visibleItems.length.toLocaleString()} of {filteredItems.length.toLocaleString()} results</span><button type="button" onClick={() => setVisibleLimit((limit) => limit + 60)}>Show 60 more</button></div>}
      </section>

      <div className="rr-data-note rr-item-source-note">
        <Package size={15} />
        <span>Location guide: <a href="https://radicalredtracker.com/items-tms" target="_blank" rel="noreferrer">Radical Red Tracker · Items &amp; TMs</a>. Held-item entries come from the bundled Radical Red Pokédex data. A missing requirement means none was stated in the source; it does not guarantee that no condition exists.</span>
      </div>
    </div>
  );
}
