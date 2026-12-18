import { useEffect, useMemo, useState } from 'react';
import { Info, Search, Package, MapPin, Clock3, BookOpen, FlaskConical, Radar, ShieldCheck, Shirt, Gem, Sparkles, X } from 'lucide-react';
import itemData from '@/data/radical-red-items.json';
import randomizerMetadataData from '@/data/randomizer-metadata.json';
import SpeciesSprite from '@/components/species-sprite';
import { isSupportedSave, useLoadedSave } from '@/contexts/save-context';
import { mapSpeciesFromRandomizerPool, selectRandomizerSpeciesPool, type RandomizerMetadata } from '@/lib/breeding-engine';
import { detectScaledSpeciesState, getScaledMilestonePool, SCALED_MILESTONES, type ScaledMilestoneValue } from '@/lib/scaled-species';
import { buildRunAvailability, formatLocation, getLocationsForSpecies, heldItemRecords, speciesById } from '@/lib/run-data';
import { getBestSearchMatchRank, getSearchMatchRank } from '@/lib/search-ranking';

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

const ITEM_SPRITE_BASE = 'https://cdn.jsdelivr.net/gh/idoggiebites-oss/radical-red-tracker@main/public/sprites';
const RRDEX_ITEM_BASE = 'https://cdn.jsdelivr.net/gh/JwowSquared/Radical-Red-Pokedex@master/graphics/items';
const POKEAPI_ITEM_BASE = 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/items';
const ITEM_ALIASES: Record<string, string> = {
  abomasnite: 'abomasite',
  blastoisinite: 'blastoisnite',
  kangaskhanite: 'kangaskanite',
  houndoominite: 'houndoomnite',
  heavydboots: 'heavydutyboots',
  leek: 'leekstick',
  cornermask: 'cornerstonemask',
  hearthmask: 'hearthflamemask',
  wellmask: 'wellspringmask',
  beedrilite: 'beedrillite',
  bugium: 'buginiumz',
  mewium: 'mewniumz',
  aloraichium: 'alorichiumz',
  ultranecrozium: 'necroziumz',
  pikashunium: 'pikaniumz',
};

function cleanItemName(name: string) {
  return name.replace(/\[.*?\]/g, '').replace(/\s+x\d+$/i, '');
}

function normalizeItemName(name: string) {
  return cleanItemName(name).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');
}

function itemSpriteUrls(entry: ItemRecord): string[] {
  const cleanName = cleanItemName(entry.name);
  const normalized = normalizeItemName(entry.name);
  const spriteIds = (data as typeof data & { spriteIds?: Record<string, number> }).spriteIds ?? {};
  const tmHm = entry.name.trim().match(/^(TM|HM)\s*0*(\d+)/i);
  let itemId: number | null = null;
  if (tmHm) {
    const key = tmHm[1].toLowerCase() + tmHm[2].padStart(2, '0');
    itemId = spriteIds[key] ?? null;
  } else {
    const key = ITEM_ALIASES[normalized] ?? normalized;
    itemId = spriteIds[key] ?? spriteIds[key + 'z'] ?? null;
    if (itemId === null && normalized.endsWith('z')) {
      const withoutZ = normalized.slice(0, -1);
      itemId = spriteIds[ITEM_ALIASES[withoutZ] ?? withoutZ] ?? null;
    }
  }

  const slug = cleanName.toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’'.]/g, '')
    .trim()
    .replace(/[ _]+/g, '-')
    .replace(/[^a-z0-9-]+/g, '');
  const urls: string[] = [];
  if (itemId !== null) urls.push(ITEM_SPRITE_BASE + '/items/' + itemId + '.png');
  if (slug) urls.push(ITEM_SPRITE_BASE + '/items-name/' + slug + '.png');
  if (slug) urls.push(POKEAPI_ITEM_BASE + '/' + slug + '.png');
  if (itemId !== null) urls.push(RRDEX_ITEM_BASE + '/' + itemId + '.png');
  // These Radical Red names have no separate dex ID; use the closest matching
  // inventory artwork rather than leaving their catalogue cards blank.
  const customFallbacks: Record<string, string> = {
    timechanger: 'max-repel',
    pokedex: 'pokedex',
    pokevial: 'potion',
    dexnav: 'poke-radar',
    infiniterepel: 'max-repel',
    helixfossildomefossil: 'helix-fossil',
    charizarditexy: 'charizardite-x',
    gardevoiritecameruptite: 'gardevoirite',
  };
  const customSlug = customFallbacks[normalized];
  if (customSlug) urls.push(POKEAPI_ITEM_BASE + '/' + customSlug + '.png');
  if (normalized === 'dexnav') urls.push('https://raw.githubusercontent.com/msikma/pokesprite/master/icons/key-item/poke-radar.png');
  if (normalized === 'infiniterepel') urls.push('https://raw.githubusercontent.com/msikma/pokesprite/master/icons/other-item/max-repel.png');
  if (normalized === 'pokevial') urls.push(POKEAPI_ITEM_BASE + '/potion.png');
  if (normalized === 'hiddencostume') urls.push('https://raw.githubusercontent.com/msikma/pokesprite/master/icons/storage/clothing-trunk.png');
  return [...new Set(urls)];
}

function ItemSprite({ entry }: { entry: ItemRecord }) {
  const sources = useMemo(() => itemSpriteUrls(entry), [entry.id]);
  const [sourceIndex, setSourceIndex] = useState(0);
  useEffect(() => setSourceIndex(0), [entry.id]);
  const normalized = normalizeItemName(entry.name);
  const FallbackIcon =
    normalized === 'timechanger' ? Clock3 :
    normalized === 'pokedex' ? BookOpen :
    normalized === 'pokevial' ? FlaskConical :
    normalized === 'dexnav' ? Radar :
    normalized === 'infiniterepel' ? ShieldCheck :
    normalized === 'hiddencostume' ? Shirt :
    entry.category === 'Mega Stone' ? Gem :
    entry.category === 'Z-Crystal' ? Sparkles : Package;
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
      ) : <FallbackIcon size={25} aria-label={entry.name + ' artwork fallback'} />}
    </div>
  );
}

const categoryOptions = ['All categories', 'Item', 'TM', 'HM', 'Mega Stone', 'Z-Crystal', 'Wild-held item'];

export default function HeldItemsPage() {
  const { save, catalogMode } = useLoadedSave();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All categories');
  const [visibleLimit, setVisibleLimit] = useState(60);
  const [availabilityView, setAvailabilityView] = useState<ScaledMilestoneValue>(() => {
    const saved = localStorage.getItem('rr-scaled-species-milestone');
    return saved === 'current' || SCALED_MILESTONES.some((item) => item.value === saved) ? saved as ScaledMilestoneValue : 'current';
  });
  const scaledState = detectScaledSpeciesState(Boolean(save?.analysis.flags.scaledSpeciesRandomizer), save?.analysis.scaledSpeciesEventFlags);
  const defaultPool = selectRandomizerSpeciesPool(randomizerMetadataData as RandomizerMetadata)?.pool ?? null;
  const activePool = scaledState.enabled ? getScaledMilestonePool(availabilityView, scaledState.pool) : defaultPool;
  const supported = Boolean(save?.versionConfirmed && activePool && (scaledState.enabled || isSupportedSave(save)));
  useEffect(() => { localStorage.setItem('rr-scaled-species-milestone', availabilityView); }, [availabilityView]);
  const heldRecords = useMemo(() => {
    if (!scaledState.enabled) return catalogMode === 'in-game' && activePool
      ? heldItemRecords.filter((record) => activePool.speciesIds.includes(record.speciesId))
      : heldItemRecords;
    if (!save || !activePool) return [];
    return heldItemRecords.flatMap((record) => {
      const mappedId = mapSpeciesFromRandomizerPool(record.speciesId, save.analysis.trainerId, activePool);
      const mappedSpecies = speciesById.get(mappedId);
      if (!mappedSpecies || (catalogMode === 'in-game' && !activePool.speciesIds.includes(mappedId))) return [];
      return [{ ...record, speciesId: mappedId, speciesName: mappedSpecies.name }];
    });
  }, [catalogMode, scaledState.enabled, activePool, save]);
  const allItems = useMemo(() => buildItemRecords(heldRecords), [heldRecords]);
  const locationsBySpecies = useMemo(() => {
    if (!supported || !save || !activePool) return null;
    return buildRunAvailability(save.analysis.trainerId, activePool);
  }, [save, supported, activePool]);
  const filteredItems = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const matchingItems = allItems
      .filter((entry) => category === 'All categories' || entry.category === category);
    if (!query) return matchingItems;
    return matchingItems
      .map((entry, index) => {
        const nameRank = getSearchMatchRank(entry.name, query);
        const detailRank = getBestSearchMatchRank(
          [entry.category, entry.area, entry.location, ...entry.notes],
          query,
        );
        return {
          entry,
          index,
          rank: Number.isFinite(nameRank) ? nameRank : Number.isFinite(detailRank) ? 4 + detailRank : Number.POSITIVE_INFINITY,
        };
      })
      .filter((result) => Number.isFinite(result.rank))
      .sort((a, b) => a.rank - b.rank || a.index - b.index)
      .map((result) => result.entry);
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

      {scaledState.enabled && <div className="rr-item-filter-row" aria-label="Scaled Species milestone preview"><label htmlFor="rr-held-milestone">Species milestone</label><select id="rr-held-milestone" value={availabilityView} onChange={(event) => setAvailabilityView(event.currentTarget.value as ScaledMilestoneValue)}><option value="current">Current save · {scaledState.checkpoint}</option>{SCALED_MILESTONES.map((milestone) => <option key={milestone.value} value={milestone.value}>{milestone.label} · {milestone.count.toLocaleString()} slots</option>)}</select></div>}

      <div className="rr-run-notice is-ready">
        <Info size={17} />
        <span>Item locations are fixed game data. Wild-held item IDs and slots stay attached to their source records; with Scaled Species enabled, the holder Pokémon shown here is mapped through the selected progression pool.</span>
      </div>

      <section className="rr-listing-section" aria-labelledby="item-catalogue-title">
        <div className="rr-section-heading">
          <div>
            <span className="rr-eyebrow">FULL SEARCH · LOCATION · REQUIREMENTS</span>
            <h2 id="item-catalogue-title">Find an item</h2>
          </div>
          <span className="rr-result-count">{filteredItems.length.toLocaleString()} results</span>
        </div>

        <div className="rr-search-field">
          <Search size={18} aria-hidden="true" />
          <label className="visually-hidden" htmlFor="rr-item-search">Search item names, locations, and requirements</label>
          <input id="rr-item-search" value={search} onChange={(event) => { setSearch(event.currentTarget.value); setVisibleLimit(60); }} placeholder="Search an item, Mega Stone, HM requirement, location..." autoComplete="off" />{search && <button type="button" className="rr-search-clear-inline" aria-label="Clear item search" onClick={() => { setSearch(""); setVisibleLimit(60); }}><X size={16}/></button>}
        </div>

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
                    !supported ? <p>Load and confirm a supported Radical Red save with a recognized species pool to show this Pokémon's run locations.</p>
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
