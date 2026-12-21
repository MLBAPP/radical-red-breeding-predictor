import { useEffect, useMemo, useRef, useState } from 'react';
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
import learnsetData from '@/data/radical-red-learnsets.json';
import abilityData from '@/data/ability-randomization.json';
import { getAbilityPrediction } from '@/lib/ability-randomizer';
import { getMappedLearnset, type LearnsetRecord } from '@/lib/move-randomizer';
import { filterHardcoreLearnset } from '@/lib/hardcore-rules';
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
import { detectScaledSpeciesState, getScaledMilestonePool, SCALED_MILESTONES, type ScaledMilestoneValue } from '@/lib/scaled-species';

function EvolutionChoice({ entry, requirement, selected, onSelect }: { entry: SpeciesRecord; requirement: string; selected: boolean; onSelect: () => void }) {
  const [showStats, setShowStats] = useState(false);
  const stats = entry.baseStats;
  const statValues = stats ? [['HP', stats.hp], ['ATK', stats.attack], ['DEF', stats.defense], ['SP. ATK', stats.specialAttack], ['SP. DEF', stats.specialDefense], ['SPEED', stats.speed]] as const : [];
  return <button type="button" className={'rr-evolution-choice' + (selected ? ' is-selected' : '') + (showStats ? ' is-flipped' : '')}
    onClick={() => { if (selected) setShowStats((value) => !value); else { setShowStats(false); onSelect(); } }}
    aria-pressed={selected} aria-label={`${entry.name}, ${showStats ? 'show front' : 'select or show stats'}`}>
    {showStats ? <span className="rr-evolution-stats-face">
      {stats ? <><span className="rr-evolution-stat-grid">{statValues.map(([label, value]) => <span key={label}><small>{label}</small><b className={value < 60 ? 'is-low' : value < 100 ? 'is-mid' : 'is-high'}>{value}</b></span>)}</span><strong className="rr-evolution-bst">BST {entry.baseStatTotal ?? 0}</strong></> : <span>Stats unavailable</span>}
    </span> : <span className="rr-evolution-front-face">
      <SpeciesSprite speciesId={entry.id} name={entry.name} size="medium" />
      <span className="rr-evolution-copy"><strong>{entry.name}</strong><span>{requirement || 'Evolution requirement N/A'}</span></span>
    </span>}
  </button>;
}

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

type PcGridBounds = { top: number; right: number; bottom: number; left: number };

// Measured from the supplied landscape screenshots. Values are percentages of
// the PC-box shell, not the full device viewport.
const DEFAULT_PC_GRID_BOUNDS: PcGridBounds = { top: 18, right: 4, bottom: 6, left: 4 };
const PC_GRID_BOUNDS_BY_WALLPAPER: Record<number, PcGridBounds> = {
  0: { top: 27, right: 3, bottom: 10, left: 3 }, // Simple / Box 1: yellow inner panel
  1: { top: 21, right: 3, bottom: 6, left: 3 },  // Forest / Box 2: green inner panel
  // Box 12 uses the safe fallback until its wallpaper is measured directly.
};
type SearchFilter = { id: string; kind: 'pokemon' | 'ability' | 'move' | 'type'; value: string; speciesId?: number };
type LearnsetData = { moves: Record<string, string>; species: Record<string, LearnsetRecord> };
const learnsets = learnsetData as unknown as LearnsetData;
const moveNamesById = learnsets.moves;
const normalizeSearchValue = (value: string) => value.toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
function getSuggestionRank(value: string, query: string) {
  const directRank = getSearchMatchRank(value, query);
  if (Number.isFinite(directRank)) return directRank;
  const target = normalizeSearchValue(value);
  const input = normalizeSearchValue(query);
  if (input.length < 3 || target.length < 3) return Number.POSITIVE_INFINITY;
  const previous = Array.from({ length: target.length + 1 }, (_, index) => index);
  let current = new Array<number>(target.length + 1);
  for (let row = 1; row <= input.length; row++) {
    current[0] = row;
    for (let column = 1; column <= target.length; column++) {
      current[column] = Math.min(
        current[column - 1] + 1,
        previous[column] + 1,
        previous[column - 1] + (input[row - 1] === target[column - 1] ? 0 : 1),
      );
    }
    for (let column = 0; column <= target.length; column++) previous[column] = current[column];
  }
  const distance = previous[target.length];
  return distance <= Math.max(1, Math.floor(input.length * 0.22)) ? 4 + distance : Number.POSITIVE_INFINITY;
}
const selectedPool = getSelectedPool();
const pool = selectedPool.pool;
const poolKey = selectedPool.key;
const poolSpeciesIds = new Set(pool.speciesIds);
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
  const [activeFilters, setActiveFilters] = useState<SearchFilter[]>([]);
  const [suggestionsOpen, setSuggestionsOpen] = useState(true);
  const [boxPage, setBoxPage] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedParentId, setSelectedParentId] = useState<number | null>(null);
  const [popupOpen, setPopupOpen] = useState(false);
  const [popupTab, setPopupTab] = useState<'info' | 'stats'>('info');
  const [popupRootId, setPopupRootId] = useState<number | null>(null);
  const [selectedEvolutionId, setSelectedEvolutionId] = useState<number | null>(null);
  const [hoveredId, setHoveredId] = useState<number | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const [availabilityView, setAvailabilityView] = useState<ScaledMilestoneValue>(() => {
    const saved = localStorage.getItem('rr-scaled-species-milestone');
    return saved === 'current' || SCALED_MILESTONES.some((item) => item.value === saved) ? saved as ScaledMilestoneValue : 'current';
  });

  const scaledState = detectScaledSpeciesState(Boolean(save?.analysis.flags.scaledSpeciesRandomizer), save?.analysis.scaledSpeciesEventFlags);
  const previewingMilestone = scaledState.enabled && availabilityView !== 'current';
  const activePool = scaledState.enabled ? getScaledMilestonePool(availabilityView, scaledState.pool) : pool;
  const supported = Boolean(save?.versionConfirmed && (scaledState.enabled ? activePool !== null : isSupportedSave(save)));
  const locationsBySpecies = useMemo(() => {
    if (!supported || !save || !activePool) return null;
    return buildRunAvailability(save.analysis.trainerId, activePool);
  }, [save, supported, activePool]);
  const displayCatalogSpecies = useMemo(() => {
    const ids = scaledState.enabled ? (activePool?.speciesIds ?? []) : [...poolSpeciesIds];
    const obtainableIds = catalogMode === 'in-game' && supported
      ? new Set(locationsBySpecies?.keys() ?? [])
      : null;
    return [...new Set(ids)]
      .filter((id) => !obtainableIds || obtainableIds.has(id))
      .map((id) => speciesById.get(id))
      .filter((entry): entry is SpeciesRecord => Boolean(entry))
      .sort((a, b) => a.dexNumber - b.dexNumber || a.id - b.id);
  }, [scaledState.enabled, activePool, catalogMode, supported, locationsBySpecies]);

  const selectedSpecies =
    selectedId === null ? null : speciesById.get(selectedId) ?? null;
  const popupRootSpecies = popupRootId === null ? selectedSpecies : speciesById.get(popupRootId) ?? selectedSpecies;
  const hoveredSpecies =
    hoveredId === null ? null : speciesById.get(hoveredId) ?? null;
  const panelSpecies = hoveredSpecies ?? (popupOpen ? selectedSpecies : null);

  const abilityProbeSpecies = displayCatalogSpecies[0] ?? allCatalogSpecies[0];
  const abilitySearchUnavailable = Boolean(save?.analysis.flags.abilityRandomizer && (!abilityProbeSpecies || !getAbilityPrediction(abilityProbeSpecies, save).isVerifiedForSave));
  const moveSearchUnavailable = Boolean(save?.analysis.flags.learnsetRandomizer && !save.versionConfirmed);
  const randomizedLearnsets = Boolean(save?.analysis.flags.learnsetRandomizer && save.versionConfirmed);
  const sourceSpecies = useMemo(
    () => catalogMode === 'in-game' ? displayCatalogSpecies : allCatalogSpecies,
    [displayCatalogSpecies, catalogMode],
  );
  const speciesMoveNamesById = useMemo(() => {
    const result = new Map<number, Set<string>>();
    for (const entry of sourceSpecies) {
      const record = filterHardcoreLearnset(
        getMappedLearnset(
          learnsets.species[entry.name],
          entry.id,
          save?.analysis.trainerId ?? 0,
          randomizedLearnsets,
          save?.analysis.flags.restricted === true,
        ),
        moveNamesById,
        save?.analysis.flags.hardcore === true,
      );
      const ids = [
        ...(record?.l ?? []).map(([id]) => id),
        ...(record?.t ?? []),
        ...(record?.u ?? []),
        ...(record?.e ?? []),
      ];
      const names = new Set(ids.flatMap((id) => {
        const moveName = moveNamesById[String(id)];
        return moveName ? [normalizeSearchValue(moveName)] : [];
      }));
      result.set(entry.id, names);
    }
    return result;
  }, [sourceSpecies, save, randomizedLearnsets]);
  const searchableMoveNames = useMemo(() => {
    const names = new Set<string>();
    for (const entry of sourceSpecies) {
      const record = filterHardcoreLearnset(
        getMappedLearnset(
          learnsets.species[entry.name],
          entry.id,
          save?.analysis.trainerId ?? 0,
          randomizedLearnsets,
          save?.analysis.flags.restricted === true,
        ),
        moveNamesById,
        save?.analysis.flags.hardcore === true,
      );
      const ids = [
        ...(record?.l ?? []).map(([id]) => id),
        ...(record?.t ?? []),
        ...(record?.u ?? []),
        ...(record?.e ?? []),
      ];
      for (const id of ids) {
        const name = moveNamesById[String(id)];
        if (name) names.add(name);
      }
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [sourceSpecies, save, randomizedLearnsets]);
  const searchSuggestions = useMemo(() => {
    const query = search.trim();
    if (query.length < 1) return [];
    const candidates: SearchFilter[] = [];
    for (const entry of sourceSpecies) candidates.push({ id: 'pokemon:' + entry.id, kind: 'pokemon', value: entry.name, speciesId: entry.id });
    const availableTypes = new Set(sourceSpecies.flatMap((entry) => entry.types ?? []));
    for (const name of availableTypes) candidates.push({ id: 'type:' + normalizeSearchValue(name), kind: 'type', value: name });
    const availableAbilities = new Set<string>();
    if (!abilitySearchUnavailable) {
      for (const entry of sourceSpecies) {
        const prediction = getAbilityPrediction(entry, save);
        for (const slot of prediction.slots) {
          const name = slot.randomizedName ?? slot.originalName;
          if (name) availableAbilities.add(name);
        }
      }
    }
    for (const name of availableAbilities) candidates.push({ id: 'ability:' + normalizeSearchValue(name), kind: 'ability', value: name });
    if (!moveSearchUnavailable) for (const name of searchableMoveNames) candidates.push({ id: 'move:' + normalizeSearchValue(name), kind: 'move', value: name });
    return candidates
      .map((candidate) => ({ candidate, rank: getSuggestionRank(candidate.value, query) }))
      .filter((item) => Number.isFinite(item.rank))
      .sort((a, b) => a.rank - b.rank || a.candidate.kind.localeCompare(b.candidate.kind) || a.candidate.value.localeCompare(b.candidate.value))
      .filter((item, index, list) => list.findIndex((other) => other.candidate.id === item.candidate.id) === index)
      .slice(0, 10)
      .map((item) => item.candidate);
  }, [search, sourceSpecies, save, abilitySearchUnavailable, moveSearchUnavailable, searchableMoveNames]);

  const filteredSpecies = useMemo(() => {
    const query = normalizeSearchValue(search.trim());
    return sourceSpecies.filter((entry) => {
      const pokemonFilters = activeFilters.filter((filter) => filter.kind === 'pokemon');
      const otherFilters = activeFilters.filter((filter) => filter.kind !== 'pokemon');
      if (pokemonFilters.length && !pokemonFilters.some((filter) => entry.id === filter.speciesId)) return false;
      if (query) {
        const nameMatch = normalizeSearchValue(entry.name).includes(query);
        const typeMatch = (entry.types ?? []).some((type) => normalizeSearchValue(type).includes(query));
        const prediction = getAbilityPrediction(entry, save);
        const abilityMatch = prediction.slots.some((slot) => normalizeSearchValue(slot.randomizedName ?? slot.originalName).includes(query));
        const moveMatch = !moveSearchUnavailable && Array.from(speciesMoveNamesById.get(entry.id) ?? []).some((move) => move.includes(query));
        if (!nameMatch && !typeMatch && !abilityMatch && !moveMatch) return false;
      }
      return otherFilters.every((filter) => {
      if (filter.kind === 'pokemon') return entry.id === filter.speciesId;
      if (filter.kind === 'type') return (entry.types ?? []).some((type) => normalizeSearchValue(type) === normalizeSearchValue(filter.value));
      if (filter.kind === 'ability') {
        const prediction = getAbilityPrediction(entry, save);
        if (prediction.randomizationEnabled && !prediction.isVerifiedForSave) return false;
        return prediction.slots.some((slot) => normalizeSearchValue(slot.randomizedName ?? slot.originalName) === normalizeSearchValue(filter.value));
      }
      if (moveSearchUnavailable) return false;
      const availableMoves = speciesMoveNamesById.get(entry.id);
      return Boolean(availableMoves?.has(normalizeSearchValue(filter.value)));
      });
    });
  }, [activeFilters, sourceSpecies, save, moveSearchUnavailable, speciesMoveNamesById, search]);

  const addSearchFilter = (filter: SearchFilter) => { setActiveFilters((current) => current.some((item) => item.id === filter.id) ? current : [...current, filter]); setSearch(''); setSuggestionsOpen(true); setBoxPage(0); };
  const removeSearchFilter = (id: string) => setActiveFilters((current) => current.filter((item) => item.id !== id));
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
      {scaledState.enabled && <div className="rr-availability-mode"><select id="rr-availability-view" aria-label="Species availability milestone" value={availabilityView} onChange={(event) => { const value = event.currentTarget.value as ScaledMilestoneValue; setAvailabilityView(value); localStorage.setItem('rr-scaled-species-milestone', value); setBoxPage(0); setSelectedId(null); setPopupOpen(false); }}><option value="current">Current progress</option>{SCALED_MILESTONES.map((milestone) => <option key={milestone.value} value={milestone.value}>{milestone.label}</option>)}</select></div>}
      {runNote !== '' && !scaledState.enabled && (!supported || !save?.versionConfirmed) && <p className="rr-compatibility-note" role="status">{runNote}</p>}
      <section className="rr-species-picker rr-pc-storage" aria-label="Pokémon storage box">
        <div className="rr-pc-box-shell" style={{ "--rr-box-wallpaper": `url("${BOX_WALLPAPERS[boxPage % BOX_WALLPAPERS.length]}")`, touchAction: 'pan-y' } as React.CSSProperties}
          onTouchStart={(event) => { const touch = event.touches[0]; if (touch) touchStart.current = { x: touch.clientX, y: touch.clientY }; }}
          onTouchEnd={(event) => { const start = touchStart.current; const touch = event.changedTouches[0]; touchStart.current = null; if (!start || !touch) return; const dx = touch.clientX - start.x; const dy = touch.clientY - start.y; if (Math.abs(dx) < 55 || Math.abs(dx) < Math.abs(dy) * 1.25 || pageCount < 2) return; setHoveredId(null); setBoxPage((page) => dx < 0 ? (page + 1) % pageCount : (page - 1 + pageCount) % pageCount); }}>
          <div className="rr-pc-toolbar rr-pc-wallpaper-controls">
            <div className="rr-pc-toolbar-title">
              <div className="rr-box-navigation">
                <button type="button" aria-label="Previous box" onClick={() => setBoxPage((page) => (page - 1 + pageCount) % pageCount)}><ChevronLeft size={17}/></button>
                <input id="species-picker-title" className="rr-box-search-input" aria-label="Search Pokémon, abilities or moves" value={search} onChange={(event) => { setSearch(event.currentTarget.value); setSuggestionsOpen(true); setBoxPage(0); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); setSuggestionsOpen(false); setBoxPage(0); } }} placeholder={"Box " + (boxPage + 1)} autoComplete="off" />
                {search && <button type="button" className="rr-search-clear-inline" aria-label="Clear search text" onClick={() => { setSearch(''); setSuggestionsOpen(true); }}><X size={16}/></button>}
                <button type="button" aria-label="Next box" onClick={() => setBoxPage((page) => (page + 1) % pageCount)}><ChevronRight size={17}/></button>
              </div>
              {search.trim() && suggestionsOpen && <div className="rr-universal-search-suggestions" role="listbox" aria-label="Search suggestions">
                {searchSuggestions.length ? searchSuggestions.map((suggestion) => <button type="button" role="option" aria-selected="false" key={suggestion.id} onClick={() => addSearchFilter(suggestion)}>
                  <span className={"rr-search-kind is-" + suggestion.kind}>{suggestion.kind === 'pokemon' ? 'Pokémon' : suggestion.kind === 'ability' ? 'Ability' : suggestion.kind === 'move' ? 'Move' : 'Type'}</span><span>{suggestion.value}</span><span className="rr-search-add">+</span>
                </button>) : <p>No matching suggestions. Try another spelling.</p>}
              </div>}
            </div>
          </div>
          {filteredSpecies.length > 0 ? (
            <div
              className="rr-species-grid rr-pc-grid"
              role="list"
              aria-label="Pokémon matching the active search filters"
              style={{
                "--rr-pc-grid-top": `${(PC_GRID_BOUNDS_BY_WALLPAPER[boxPage] ?? DEFAULT_PC_GRID_BOUNDS).top}%`,
                "--rr-pc-grid-right": `${(PC_GRID_BOUNDS_BY_WALLPAPER[boxPage] ?? DEFAULT_PC_GRID_BOUNDS).right}%`,
                "--rr-pc-grid-bottom": `${(PC_GRID_BOUNDS_BY_WALLPAPER[boxPage] ?? DEFAULT_PC_GRID_BOUNDS).bottom}%`,
                "--rr-pc-grid-left": `${(PC_GRID_BOUNDS_BY_WALLPAPER[boxPage] ?? DEFAULT_PC_GRID_BOUNDS).left}%`,
              } as React.CSSProperties}
            >
              {Array.from({ length: pageSize }, (_, index) => visibleSpecies[index] ?? null).map((entry, index) => entry ? (
                <button
                  key={entry.id}
                  type="button"
                  className={`rr-species-tile rr-pc-slot${selectedId === entry.id ? ' is-selected' : ''}`}
                  onMouseEnter={() => setHoveredId(entry.id)}
                  onFocus={() => setHoveredId(entry.id)}
                  onClick={() => { setSelectedId(entry.id); setPopupRootId(entry.id); setSelectedEvolutionId(null); setPopupTab('info'); setPopupOpen(true); }}
                  aria-pressed={selectedId === entry.id}
                  aria-label={`Select ${entry.name}, internal ID ${entry.id}`}
                  role="listitem"
                >
                  <SpeciesSprite speciesId={entry.id} name={entry.name} size="small" variant="box" />
                </button>
              ) : (
                <div key={`empty-${index}`} className="rr-pc-slot rr-pc-empty-cell" aria-hidden="true" />
              ))}
            </div>
          ) : (
            <div className="rr-empty-state">No Pokémon match all selected filters.</div>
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
      {activeFilters.length > 0 && <section className="rr-active-search-filters" aria-label="Active search filters">
        <div className="rr-active-search-heading"><span>{filteredSpecies.length.toLocaleString()} matching Pokémon</span><button type="button" onClick={() => { setActiveFilters([]); setSearch(''); setSuggestionsOpen(true); setBoxPage(0); }}>Clear all</button></div>
        <div className="rr-active-search-chips">{activeFilters.map((filter) => <button type="button" className={"rr-search-chip is-" + filter.kind} key={filter.id} onClick={() => removeSearchFilter(filter.id)} aria-label={"Remove " + filter.value + " filter"}><span>{filter.value}</span><X size={13}/></button>)}</div>
      </section>}
      {(abilitySearchUnavailable || moveSearchUnavailable) && <p className="rr-search-data-note" role="status">{abilitySearchUnavailable ? 'Randomized ability search is unavailable because this save’s ability mapping is not verified. ' : ''}{moveSearchUnavailable ? 'Confirm this uploaded save is Radical Red 4.1 to enable its Trainer ID-specific randomized move search.' : ''}</p>}


      {popupOpen && selectedSpecies && (
        <div className="rr-info-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPopupOpen(false); }}>
          <section className="rr-info-modal rr-breeding-popup" role="dialog" aria-modal="true" aria-label={`${selectedSpecies.name} details`}>
            <button type="button" className="rr-info-modal-close" onClick={() => setPopupOpen(false)} aria-label="Close Pokémon popup"><X size={20} /></button>
            <div className="rr-evolution-detail-layout">
              <PokemonInfoCard species={selectedSpecies} mode="popup" activeTab={popupTab} onTabChange={setPopupTab}
                onSelectMega={(speciesId) => { setSelectedId(speciesId); setPopupRootId(speciesId); setSelectedEvolutionId(null); setPopupTab("info"); setPopupOpen(true); }}
              />
              {popupTab === "info" && <div className="rr-evolution-list-panel">
                <div className="rr-evolution-list-heading">EVOLUTIONS <span>Tap once to select · tap again for stats</span></div>
                <div className="rr-evolution-list">
                  {(() => {
                    const root = popupRootSpecies;
                    if (!root) return null;
                    const rows: Array<{ entry: SpeciesRecord; requirement: string; depth: number }> = [];
                    const visited = new Set<number>([root.id]);
                    const walk = (parent: SpeciesRecord, depth: number) => {
                      for (const option of getEvolutionsForSpecies(parent.id)) {
                        const entry = speciesById.get(option.speciesId);
                        if (!entry || visited.has(entry.id)) continue;
                        visited.add(entry.id);
                        const requirement = depth === 0 ? option.requirement : `from ${parent.name} · ${option.requirement}`;
                        rows.push({ entry, requirement, depth });
                        walk(entry, depth + 1);
                      }
                    };
                    walk(root, 0);
                    return rows.map(({ entry, requirement }) => (
                      <EvolutionChoice key={entry.id} entry={entry} requirement={requirement}
                        selected={selectedEvolutionId === entry.id}
                        onSelect={() => { setSelectedId(entry.id); setSelectedEvolutionId(entry.id); setPopupTab('info'); }}
                      />
                    ));
                  })()}
                </div>
              </div>}
            </div>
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
