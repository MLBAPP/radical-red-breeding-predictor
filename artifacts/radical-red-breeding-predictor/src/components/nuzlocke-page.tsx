import { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Check, ChevronDown, ChevronRight, Circle, Skull, X, Layers, ListCollapse } from 'lucide-react';
import { useLoadedSave } from '@/contexts/save-context';
import { buildRunAvailability, encounterSourceRecords, getBestWildExpForRoute, getBestDexNavExpForRoute, getDexNavEncounterLevelForSpecies, getWildEncounterLevelForSpecies, speciesById, type RunLocation } from '@/lib/run-data';
import { evaluateWildThreat, recommendBestChoice } from '@/lib/nuzlocke-threat-analysis';
import { mapSpeciesFromRandomizerPool, selectRandomizerSpeciesPool, type RandomizerMetadata, type SpeciesPool } from '@/lib/breeding-engine';
import randomizerMetadataData from '@/data/randomizer-metadata.json';
import SpeciesSprite from '@/components/species-sprite';
import { getAbilityPrediction } from '@/lib/ability-randomizer';
import { detectScaledSpeciesState } from '@/lib/scaled-species';
import evolutionData from '@/data/evolutions.json';
import abilityDescriptionsData from '@/data/ability-descriptions.json';
import { getMainStoryTrainerIndex, getTrainerTeamDataCoverage, getMissingPartnerTeamTrainerIds, resolveCampaignOpponentRecords } from '@/lib/team-check-data';

type EncounterStatus = 'caught' | 'failed';
type EvolutionEntry = { speciesId: number; evolutions: Array<{ speciesId: number; requirement: string }> };
type EvolutionData = { entries: EvolutionEntry[] };
type AbilityDescription = { shortEffect: string; effect: string; source?: string };
type AbilityDescriptions = { descriptions: Record<string, AbilityDescription> };

function buildEvolutionPath(selectedId: number) {
  const entries = (evolutionData as EvolutionData).entries;
  const adjacency = new Map<number, Array<{ speciesId: number; requirement: string }>>();

  // Build a bidirectional view of the evolution graph so the popup always
  // shows the complete connected family, including pre-evolutions and branches.
  for (const entry of entries) {
    const children = adjacency.get(entry.speciesId) ?? [];
    for (const edge of entry.evolutions) {
      children.push({ speciesId: edge.speciesId, requirement: edge.requirement });
      adjacency.set(entry.speciesId, children);
      const parents = adjacency.get(edge.speciesId) ?? [];
      parents.push({ speciesId: entry.speciesId, requirement: edge.requirement });
      adjacency.set(edge.speciesId, parents);
    }
  }

  const result: Array<{ speciesId: number; requirement: string; fromName: string; depth: number }> = [];
  const seen = new Set<number>([selectedId]);
  const queue: Array<{ id: number; depth: number }> = [{ id: selectedId, depth: 0 }];

  while (queue.length) {
    const current = queue.shift()!;
    const currentId = current.id;
    for (const edge of adjacency.get(currentId) ?? []) {
      if (seen.has(edge.speciesId)) continue;
      seen.add(edge.speciesId);
      result.push({ speciesId: edge.speciesId, requirement: edge.requirement, fromName: speciesById.get(currentId)?.name ?? 'N/A', depth: current.depth });
      queue.push({ id: edge.speciesId, depth: current.depth + 1 });
    }
  }

  return result
    .map((node) => ({ ...node, species: speciesById.get(node.speciesId) }))
    .filter((node): node is typeof node & { species: NonNullable<typeof node.species> } => Boolean(node.species));
}

function abilityDescriptionKey(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}
type LogEntry = { status: EncounterStatus; speciesId: number; dead?: boolean; routeId: number; updatedAt: number; recordedAt?: number };
type Log = Record<string, LogEntry>;
const STORAGE_KEY = 'rr-nuzlocke-log-v1';
const RESET_EVENT = 'rr-nuzlocke-reset';

function getDeviceEncounterTime(date = new Date()): 'Day' | 'Night' {
  const hour = date.getHours();
  // Radical Red's dusk encounter period uses the same encounter table as Night.
  // Day encounters run 7:00 AM–4:59 PM; Dusk/Night use Night from 5:00 PM–6:59 AM.
  return hour >= 7 && hour < 17 ? 'Day' : 'Night';
}


const STARTER_REGIONS = [
  { id: 'kanto', label: 'Kanto', speciesIds: [4, 7, 1] },
  { id: 'johto', label: 'Johto', speciesIds: [152, 158, 155] },
  { id: 'hoenn', label: 'Hoenn', speciesIds: [277, 283, 280] },
  { id: 'sinnoh', label: 'Sinnoh', speciesIds: [440, 446, 443] },
  { id: 'unova', label: 'Unova', speciesIds: [548, 554, 551] },
  { id: 'kalos', label: 'Kalos', speciesIds: [650, 656, 653] },
  { id: 'alola', label: 'Alola', speciesIds: [939, 945, 942] },
  { id: 'galar', label: 'Galar', speciesIds: [1102, 1108, 1105] },
  { id: 'paldea', label: 'Paldea', speciesIds: [921, 927, 924] },
] as const;
const STARTER_REGION_BY_VALUE: Record<number, string> = {
  0: 'kanto',
  1: 'kanto',
  2: 'johto',
  3: 'hoenn',
  4: 'sinnoh',
  5: 'unova',
  6: 'kalos',
  7: 'alola',
  8: 'galar',
  9: 'paldea',
};

// Explicit Radical Red 4.1 story/travel order. Internal area IDs are data keys,
// not progression numbers, so they must never determine the displayed order.
const PROGRESSION_ORDER = [
  "Pallet Town Oak's Lab",
  'Pallet Town (Fishing / Surfing)',
  'Route 21 North',
  'Route 1',
  'Viridian City',
  'Route 22',
  'Route 2',
  'Route 2 House',
  'Viridian Forest',
  'Viridian Forest Heart',
  'Pewter City',
  'Route 3',
  'Mt. Moon 1F',
  'Mt. Moon B1F',
  'Mt. Moon B2F',
  'Route 4',
  'Route 4 Poke Center',
  'Cerulean City',
  'Cerulean City Central House',
  'Cerulean City Gym',
  'Route 24',
  'Route 25',
  'Route 5',
  'Route 5 Daycare',
  'Underground Path Route 5 Entrance',
  'Route 6',
  'Vermilion City',
  'Vermilion City Pokemon Fan Club',
  'Vermilion City Central House',
  'S.S. Anne Port',
  'Route 11',
  'Route 11 Gatehouse 2F',
  "Diglett's Cave 1F",
  "Diglett's Cave B1F",
  'Route 9',
  'Route 10',
  'Rock Tunnel 1F',
  'Rock Tunnel B1F',
  "Rock Tunnel Magearna's Chamber",
  'Pokemon Tower 3F',
  'Pokemon Tower 4F',
  'Pokemon Tower 5F',
  'Pokemon Tower 6F',
  'Pokemon Tower 7F',
  'Pokemon Tower 8F',
  'Pokemon Tower 9F',
  'Route 8',
  'Route 7',
  'Celadon City',
  'Celadon City Mansion 1F',
  'Celadon City Mansion Roof House',
  'Celadon City Restaurant',
  'Celadon City Gym',
  'Celadon City Game Corner Exchange',
  'Route 16',
  'Route 17',
  'Route 18',
  'Route 18 Gatehouse 2F',
  'Route 12',
  'Route 13',
  'Route 14',
  'Route 15',
  'Safari Zone Area 1',
  'Safari Zone Area 2',
  'Safari Zone Area 3',
  'Safari Zone Area 4',
  "Safari Zone Moltres' Den",
  'Silph Co. 7F',
  'Saffron City Fighting Dojo',
  "Saffron City Gian's House 1F",
  "Silph Co. Raging Bolt's Office",
  'Route 19',
  'Route 20',
  'Seafoam Islands B1F',
  'Seafoam Islands B2F',
  'Seafoam Islands B3F',
  'Seafoam Islands B4F',
  'Seafoam Islands B5F',
  "Seafoam Islands Kyogre's Chamber",
  'Route 21 South',
  'Cinnabar Island',
  'Cinnabar Island Lab Meeting Room',
  'Cinnabar Island Lab Testing Room',
  'Pokemon Mansion 1F',
  'Pokemon Mansion 2F',
  'Pokemon Mansion 3F',
  'Pokemon Mansion 4F',
  'Pokemon Mansion B1F',
  "Pokemon Mansion Gouging Fire's Room",
  'Power Plant',
  'Viridian City Gym',
  'Route 23',
  'Victory Road 1F',
  'Victory Road 2F',
  'Victory Road 3F',
  'Cerulean Cave 1F',
  'Cerulean Cave 2F',
  'Cerulean Cave B1F',
  'One Island Poke Center',
  'Treasure Beach',
  'Kindle Road',
  'Mt Ember Exterior',
  'Mt Ember Interior',
  'Mt Ember Summit',
  'Two Island House',
  'Cape Brink',
  'Three Isle Port',
  'Bond Bridge',
  'Berry Forest',
];

function readLog(saveId: string): Log {
  try {
    if (typeof window === 'undefined') return {};
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const envelope = parsed as { saveId?: unknown; entries?: unknown };
    if (envelope.saveId !== saveId || !envelope.entries || typeof envelope.entries !== 'object' || Array.isArray(envelope.entries)) return {};
    const valid: Log = {};
    for (const [key, value] of Object.entries(envelope.entries)) {
      if (!value || typeof value !== 'object') continue;
      const entry = value as Partial<LogEntry>;
      if ((entry.status === 'caught' || entry.status === 'failed') &&
          Number.isFinite(entry.routeId) && Number.isFinite(entry.updatedAt)) {
        valid[String(Number(entry.routeId))] = {
          status: entry.status,
          speciesId: Number.isFinite(entry.speciesId) ? Number(entry.speciesId) : Number(key),
          routeId: Number(entry.routeId),
          updatedAt: Number(entry.updatedAt),
          recordedAt: Number.isFinite(entry.recordedAt) ? Number(entry.recordedAt) : Number(entry.updatedAt),
          dead: entry.status === 'caught' && Boolean(entry.dead),
        };
      }
    }
    return valid;
  } catch {
    return {};
  }
}

function getPool() {
  const selected = selectRandomizerSpeciesPool(randomizerMetadataData as RandomizerMetadata);
  return selected?.pool ?? null;
}

function hardcoreCapAtRoute(routeName: string): number {
  const routeIndex = PROGRESSION_ORDER.indexOf(routeName);
  if (routeIndex < 0) return 16;

  // Radical Red 4.1 Hardcore cap progression from the supplied Nuzlocke
  // trainer reference. Each milestone is inclusive: the new cap applies
  // while evaluating encounters in that area and all later areas.
  const milestones: Array<[string, number]> = [
    ['Route 3', 23],
    ['Cerulean City', 28],
    ['Route 9', 36],
    ['Celadon City Game Corner Exchange', 44],
    ['Silph Co. 7F', 57],
    ["Silph Co. Raging Bolt's Office", 59],
    ['Route 19', 68],
    ['Route 20', 73],
    ['Route 21 South', 76],
    ['Power Plant', 79],
    ['Cerulean Cave 1F', 80],
    ['Cerulean Cave B1F', 81],
    ['Viridian City Gym', 82],
    ['Route 23', 85],
  ];

  let cap = 16;
  for (const [milestone, nextCap] of milestones) {
    const milestoneIndex = PROGRESSION_ORDER.indexOf(milestone);
    if (milestoneIndex >= 0 && routeIndex >= milestoneIndex) cap = Math.max(cap, nextCap);
  }
  return cap;
}

function groupLocations(locations: Map<number, RunLocation[]>, selectedStarterRegion: string, trainerId: number, pool: SpeciesPool) {
  type RouteGroup = { id: number; name: string; dayIds: number[]; nightIds: number[]; otherIds: number[]; methodIds: Record<string, number[]> };
  const groups = new Map<number, RouteGroup>();
  const starterRegion = STARTER_REGIONS.find((candidate) => candidate.id === selectedStarterRegion);
  // Build the Oak's Lab table directly from its source slots. The general
  // availability index groups records by randomized result, which can merge
  // multiple original starter slots when they map to the same species. Reading
  // each original slot independently preserves the exact left/middle/right
  // relationship and always displays the randomized Pokémon for that slot.
  const oakStarterSlots = new Map<number, number>();
  if (starterRegion) {
    for (const originalSlotId of starterRegion.speciesIds) {
      const sourceRecord = encounterSourceRecords.find((record) =>
        record.areaName === "Pallet Town Oak's Lab" &&
        record.originalSpeciesId === originalSlotId
      );
      if (sourceRecord) {
        oakStarterSlots.set(
          originalSlotId,
          mapSpeciesFromRandomizerPool(originalSlotId, trainerId, pool),
        );
      }
    }
  }
  for (const records of locations.values()) {
    for (const record of records) {
      if (record.kind === 'breeding') continue;
      const isOakLab = record.areaName === "Pallet Town Oak's Lab";
      if (isOakLab) continue;
      let group = groups.get(record.areaId);
      if (!group) {
        group = { id: record.areaId, name: record.areaName === 'Pallet Town' ? 'Pallet Town (Fishing / Surfing)' : record.areaName, dayIds: [], nightIds: [], otherIds: [], methodIds: {} };        groups.set(record.areaId, group);
      }
      if (record.kind === 'wild' && !record.timeOfDay) {
        const methodIds = group.methodIds[record.method] ?? [];
        if (!methodIds.includes(record.actualSpeciesId)) methodIds.push(record.actualSpeciesId);
        group.methodIds[record.method] = methodIds;
      } else {
        const target = record.timeOfDay === 'Day' ? group.dayIds : record.timeOfDay === 'Night' ? group.nightIds : group.otherIds;
        if (!target.includes(record.actualSpeciesId)) target.push(record.actualSpeciesId);
      }
    }
  }
  const oakGroup = groups.get(3) ?? {
    id: 3,
    name: "Pallet Town Oak's Lab",
    dayIds: [],
    nightIds: [],
    otherIds: [],
    methodIds: {},
  };
  // Galar, for example, stays Grookey slot → Scorbunny slot → Sobble slot,
  // regardless of the randomized names or duplicate mapped results.
  oakGroup.otherIds = starterRegion
    ? starterRegion.speciesIds
        .map((originalSlotId: number) => oakStarterSlots.get(originalSlotId))
        .filter((actualSpeciesId): actualSpeciesId is number => actualSpeciesId !== undefined)
    : [];
  groups.set(3, oakGroup);
  const order = new Map(PROGRESSION_ORDER.map((name, index) => [name, index]));
  // Oak's Lab is a physical three-slot starter table. Keep its source-slot
  // order (left, middle, right) and duplicates instead of alphabetizing the
  // randomized Pokémon; other encounter locations remain alphabetized.
  const toSpecies = (ids: number[], preserveSlotOrder = false) => {
    const entries = ids.map((id) => speciesById.get(id)).filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
    return preserveSlotOrder ? entries : entries.sort((a, b) => a.name.localeCompare(b.name));
  };
  return [...groups.values()]
    .map((group) => {
      const isOakLab = group.name === "Pallet Town Oak's Lab";
      return {
        ...group,
        daySpecies: toSpecies(group.dayIds, isOakLab),
        nightSpecies: toSpecies(group.nightIds, isOakLab),
        otherSpecies: toSpecies(group.otherIds, isOakLab),
        methodGroups: Object.entries(group.methodIds).map(([method, ids]) => ({
          id: 'method:' + method,
          method,
          label: method.replace('Fishing · ', ''),
          species: toSpecies(ids),
        })).sort((a, b) => a.label.localeCompare(b.label)),
      };
    })
    .sort((a, b) => (order.get(a.name) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.name) ?? Number.MAX_SAFE_INTEGER) || a.id - b.id)
    .map((route, index) => ({ ...route, order: index + 1 }));
}

export default function NuzlockePage() {
  const { save } = useLoadedSave();
  const saveId = save?.uploadId ?? (save ? `legacy-${save.fileName}-${save.size}-${save.analysis.trainerId}` : 'no-active-save');
  const [log, setLog] = useState<Log>(() => readLog(saveId));
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [collapsing, setCollapsing] = useState<number[]>([]);
  const [selectedSpeciesId, setSelectedSpeciesId] = useState<number | null>(null);
  const [statsFlipped, setStatsFlipped] = useState(false);
  const [evolutionStatsSpeciesId, setEvolutionStatsSpeciesId] = useState<number | null>(null);
  const [abilitySpeciesId, setAbilitySpeciesId] = useState<number | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<number | null>(null);
  const [openAbilityName, setOpenAbilityName] = useState<string | null>(null);
  const [selectedStarterPosition, setSelectedStarterPosition] = useState<string>('');
  const [trackerFabOpen, setTrackerFabOpen] = useState(false);
  const [trackerFabPoint, setTrackerFabPoint] = useState<{ x: number; y: number } | null>(null);
  const trackerFabDrag = useRef({ active: false, moved: false, offsetX: 0, offsetY: 0 });
  const detectedStarterRegion = save && typeof save.analysis.starterRegionValue === 'number'
    ? STARTER_REGION_BY_VALUE[save.analysis.starterRegionValue] ?? ''
    : '';
  const selectedStarterRegion = detectedStarterRegion;
  const [routeTimeTabs, setRouteTimeTabs] = useState<Record<number, string>>({});
  const [deviceEncounterTime, setDeviceEncounterTime] = useState<'Day' | 'Night'>(() => getDeviceEncounterTime());
  const [dexNavEnabled, setDexNavEnabled] = useState<Record<number, boolean>>({});
  const scaledState = useMemo(
    () => detectScaledSpeciesState(
      Boolean(save?.analysis.flags.scaledSpeciesRandomizer),
      save?.analysis.scaledSpeciesEventFlags,
    ),
    [save],
  );
  const activePool = useMemo(() => {
    if (!save) return null;
    return save.analysis.flags.scaledSpeciesRandomizer
      ? scaledState.status === 'deterministic-pool' ? scaledState.pool : null
      : getPool();
  }, [save, scaledState]);
  const supported = Boolean(
    save?.versionConfirmed &&
    activePool &&
    (save.analysis.flags.scaledSpeciesRandomizer ||
      save.analysis.flags.speciesRandomizer),
  );
  const locations = useMemo(() => {
    if (!supported || !save || !activePool) return null;
    return buildRunAvailability(save.analysis.trainerId, activePool);
  }, [save, supported, activePool]);
  const routes = useMemo(() => locations && save && activePool ? groupLocations(locations, selectedStarterRegion, save.analysis.trainerId, activePool) : [], [locations, selectedStarterRegion, save, activePool]);

  // Recover the starter slot from an already-recorded Oak's Lab capture too,
  // so existing runs gain the correct Rival branch without re-marking it.
  useEffect(() => {
    if (selectedStarterPosition) return;
    const oakRoute = routes.find((route) => route.name === "Pallet Town Oak's Lab");
    const oakEntry = oakRoute ? log[String(oakRoute.id)] : undefined;
    if (!oakEntry || oakEntry.status !== 'caught' || !oakRoute) return;
    const starterIndex = oakRoute.otherSpecies.findIndex((species) => species.id === oakEntry.speciesId);
    if (starterIndex < 0 || starterIndex > 2) return;
    const nextPosition = String(starterIndex);
    setSelectedStarterPosition(nextPosition);
    try { window.localStorage.setItem(`rr-team-check-starter-${saveId}`, nextPosition); window.dispatchEvent(new Event('rr-nuzlocke-starter-updated')); } catch { /* session state remains active */ }
  }, [routes, log, saveId, selectedStarterPosition]);

  // Never trust a cached starter position: derive it from the captured
  // randomized species and the current save's exact Oak's Lab slot mapping.
  // This prevents a stale position from a previous mapping from selecting the
  // wrong starter branch after a new save or region is loaded.
  useEffect(() => {
    setSelectedStarterPosition('');
  }, [saveId]);


  const rivalStarterBranch = selectedStarterPosition === '0'
    ? 'rival-has-squirtle'
    : selectedStarterPosition === '1'
      ? 'rival-has-bulbasaur'
      : selectedStarterPosition === '2'
        ? 'rival-has-charmander'
        : null;

  // Follow the device's local clock. Manual tab selections remain usable until the
  // next Day/Night boundary, when the tracker returns to the automatic tab.
  useEffect(() => {
    const syncDeviceTime = () => {
      const nextTime = getDeviceEncounterTime();
      setDeviceEncounterTime((current) => {
        if (current !== nextTime) {
          setRouteTimeTabs({});
          return nextTime;
        }
        return current;
      });
    };
    syncDeviceTime();
    const interval = window.setInterval(syncDeviceTime, 30_000);
    window.addEventListener('focus', syncDeviceTime);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', syncDeviceTime);
    };
  }, []);

  useEffect(() => {
    setLog(readLog(saveId));
    setExpanded({});
    setCollapsing([]);
    setSelectedSpeciesId(null);
    setSelectedRouteId(null);
    setDexNavEnabled({});
  }, [saveId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ saveId, entries: log }));
    } catch {
      // Keep the tracker usable in the current session if browser storage is unavailable.
    }
  }, [log, saveId]);

  useEffect(() => {
    const reset = () => {
      setLog({});
      setExpanded({});
      setCollapsing([]);
      setSelectedSpeciesId(null);
      setAbilitySpeciesId(null);
      setSelectedRouteId(null);
    };
    window.addEventListener(RESET_EVENT, reset);
    return () => window.removeEventListener(RESET_EVENT, reset);
  }, []);

  const caught = Object.values(log).filter((entry) => entry.status === 'caught').length;
  const failed = Object.values(log).filter((entry) => entry.status === 'failed').length;
  const dead = Object.values(log).filter((entry) => entry.status === 'caught' && entry.dead).length;
  const teamCheckRoster = Object.values(log)
    .filter((entry) => entry.status === 'caught')
    .map((entry) => ({ ...entry, species: speciesById.get(entry.speciesId) }))
    .filter((entry): entry is typeof entry & { species: NonNullable<typeof entry.species> } => Boolean(entry.species))
    .sort((a, b) => a.species.name.localeCompare(b.species.name));
  const livingTeamCheckRoster = teamCheckRoster.filter((entry) => !entry.dead);
  const deadTeamCheckRoster = teamCheckRoster.filter((entry) => entry.dead);
  const sharedCampaignCount = getMainStoryTrainerIndex().length;
  const westCampaignCount = getMainStoryTrainerIndex('west').length - sharedCampaignCount;
  const eastCampaignCount = getMainStoryTrainerIndex('east').length - sharedCampaignCount;
  const campaignCoverage = getTrainerTeamDataCoverage();
  const campaignPartnerGaps = getMissingPartnerTeamTrainerIds();
  const campaignResolution = resolveCampaignOpponentRecords(rivalStarterBranch ?? undefined);


  const updateStatus = (speciesId: number, routeId: number, status: EncounterStatus) => {
    const key = String(routeId);
    const oakRoute = routes.find((route) => route.id === routeId && route.name === "Pallet Town Oak's Lab");
    if (status === 'caught' && oakRoute) {
      const starterIndex = oakRoute.otherSpecies.findIndex((species) => species.id === speciesId);
      if (starterIndex >= 0 && starterIndex <= 2) {
        const nextPosition = String(starterIndex);
        setSelectedStarterPosition(nextPosition);
        try { window.localStorage.setItem(`rr-team-check-starter-${saveId}`, nextPosition); } catch { /* session state remains active */ }
      }
    }
    setLog((current) => {
      // Standard Nuzlocke rules allow duplicate species; each named location is used once.
      if (current[key]) return current;
      const recordedAt = Date.now();
      return { ...current, [key]: { status, speciesId, routeId, updatedAt: recordedAt, recordedAt } };
    });
    setExpanded((current) => ({ ...current, [routeId]: true }));
    // Close only the encounter detail popup. Keep the location expanded so
    // the user can continue recording nearby encounters without reopening it.
    setSelectedSpeciesId(null);
    setSelectedRouteId(null);
    window.dispatchEvent(new Event('rr-nuzlocke-log-updated'));
  };
  const clearEntry = (routeId: number) => {
    setLog((current) => {
      const next = { ...current };
      delete next[String(routeId)];
      return next;
    });
    window.dispatchEvent(new Event('rr-nuzlocke-log-updated'));
  };
  const toggleDead = (routeId: number) => {
    setLog((current) => {
      const key = String(routeId), entry = current[key];
      if (!entry || entry.status !== 'caught') return current;
      return { ...current, [key]: { ...entry, dead: !entry.dead, updatedAt: Date.now() } };
    });
    setSelectedSpeciesId(null);
    setSelectedRouteId(null);
    window.dispatchEvent(new Event('rr-nuzlocke-log-updated'));
  };

  const allExpanded = routes.length > 0 && routes.every((route) => expanded[route.id] !== false);
  const toggleAll = () => {
    setExpanded(Object.fromEntries(routes.map((route) => [route.id, !allExpanded])));
    setCollapsing([]);
  };
  const routeStatus = (id: number) =>
    Object.entries(log).filter(([, entry]) => entry.routeId === id);
  const startTrackerFabDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    trackerFabDrag.current = { active: true, moved: false, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveTrackerFab = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!trackerFabDrag.current.active) return;
    const left = Math.max(-27, Math.min(window.innerWidth - 29, event.clientX - trackerFabDrag.current.offsetX));
    const top = Math.max(8, Math.min(window.innerHeight - 64, event.clientY - trackerFabDrag.current.offsetY));
    if (Math.abs(event.movementX) + Math.abs(event.movementY) > 1) trackerFabDrag.current.moved = true;
    setTrackerFabPoint({ x: left, y: top });
  };
  const finishTrackerFabDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!trackerFabDrag.current.active) return;
    trackerFabDrag.current.active = false;
    if (trackerFabDrag.current.moved) {
      const current = trackerFabPoint ?? { x: window.innerWidth - 56, y: Math.round(window.innerHeight * 0.55) };
      setTrackerFabPoint({ x: current.x + 28 < window.innerWidth / 2 ? -28 : window.innerWidth - 28, y: Math.max(8, Math.min(window.innerHeight - 64, current.y)) });
    }
  };

  return <div className="rr-page rr-nuzlocke-page">
    <header className="rr-nuzlocke-heading">
      <div>
        <span className="rr-eyebrow">RUN TRACKER</span>
        <h1>Nuzlocke Tracker</h1>
      </div>
    </header>
    <div className="rr-nuzlocke-toolbar">
      <span>{routes.length} route / encounter areas</span>
      {save?.analysis.flags.scaledSpeciesRandomizer && scaledState.status === 'deterministic-pool' && (
        <span className="rr-scaled-status" title={scaledState.note}>Scaled Species · {scaledState.checkpoint} · {scaledState.pool?.count.toLocaleString()} slots</span>
      )}
undefined      <button type="button" className="rr-nuzlocke-clear" onClick={() => {
        if (window.confirm('Clear every caught, failed, and dead entry for this uploaded save?')) {
          setLog({});
          setExpanded({});
          setCollapsing([]);
        }
      }} disabled={caught === 0 && failed === 0}>
        Clear run
      </button>
      <button type="button" onClick={toggleAll}>
        {allExpanded ? <ListCollapse size={16}/> : <Layers size={16}/>}
        {allExpanded ? 'Collapse all' : 'Expand all'}
      </button>
    </div>
    <section className="rr-team-check-roster" aria-labelledby="rr-team-check-title" style={{margin:"14px 0",padding:"14px",border:"1px solid var(--rr-border, #444)",borderRadius:"14px",background:"var(--rr-panel, rgba(127,127,127,.06))"}}>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:"12px",flexWrap:"wrap"}}>
        <div><span className="rr-eyebrow">BATTLE PLANNER</span><h2 id="rr-team-check-title" style={{margin:"3px 0"}}>Team Check</h2><p style={{margin:"3px 0",fontSize:"12px",opacity:.75}}>Campaign scope: required main-story battles through the Champion.</p></div>
        <div style={{textAlign:"right",fontSize:"12px"}}><strong>{livingTeamCheckRoster.length} eligible</strong><div>{deadTeamCheckRoster.length} dead · {sharedCampaignCount} shared fights + {westCampaignCount} west / {eastCampaignCount} east route fights</div></div>
      </div>
      <div style={{display:"flex",gap:"7px",flexWrap:"wrap",marginTop:"12px"}}>
        {livingTeamCheckRoster.map((entry) => <div key={entry.routeId} title={entry.species.name} style={{display:"flex",alignItems:"center",gap:"5px",padding:"5px 8px",border:"1px solid var(--rr-border, #555)",borderRadius:"10px",fontSize:"11px"}}><SpeciesSprite speciesId={entry.species.id} name={entry.species.name} size="small"/><strong>{entry.species.name}</strong></div>)}
        {livingTeamCheckRoster.length === 0 && <span style={{fontSize:"12px",opacity:.7}}>No living captured Pokémon recorded yet.</span>}
      </div>
      {deadTeamCheckRoster.length > 0 && <details style={{marginTop:"10px"}}><summary style={{cursor:"pointer",fontSize:"12px"}}>Dead Pokémon ({deadTeamCheckRoster.length}) — excluded from battle planning</summary><div style={{display:"flex",gap:"7px",flexWrap:"wrap",marginTop:"8px"}}>{deadTeamCheckRoster.map((entry) => <span key={entry.routeId} style={{display:"inline-flex",alignItems:"center",gap:"4px",fontSize:"11px",opacity:.65,textDecoration:"line-through"}}><SpeciesSprite speciesId={entry.species.id} name={entry.species.name} size="small"/>{entry.species.name}</span>)}</div></details>}
      <p style={{fontSize:"11px",margin:"10px 0 0",opacity:.72}}>Roster is read directly from this save's caught entries. Failed encounters and duplicate manual entries are not added; dead Pokémon remain visible but are excluded.</p>
      <p style={{fontSize:"11px",margin:"5px 0 0",opacity:.72}}>Trainer data audit: {campaignCoverage.encoded}/{campaignCoverage.required} required index entries have encoded team data. {campaignPartnerGaps.length ? campaignPartnerGaps.length + " doubles partner record still needs source resolution." : "Partner data check passed."}</p>
      <p style={{fontSize:"11px",margin:"5px 0 0",opacity:.72}}>Shared campaign records: {campaignResolution.records.length} resolved · {campaignResolution.missingTrainerIds.length} missing · {campaignResolution.ambiguousTrainerIds.length} need a branch or source clarification. {campaignResolution.partnerSourceLimitations.length ? `Partner-team source limitation: ${campaignResolution.partnerSourceLimitations.join(', ')}.` : ''}</p>
      {campaignResolution.missingTrainerIds.length > 0 && <p style={{fontSize:"11px",margin:"5px 0 0",color:"var(--rr-warning, #d69b35)"}}>First missing shared campaign battle: {getMainStoryTrainerIndex().find((trainer) => trainer.id === campaignResolution.missingTrainerIds[0])?.name ?? campaignResolution.missingTrainerIds[0]}.</p>}
    </section>
    {!supported ? (
      <section className="rr-nuzlocke-notice">
        <strong>Load a supported randomized save</strong>
        <p>{save?.analysis.flags.scaledSpeciesRandomizer
          ? scaledState.note
          : 'Upload and confirm your Radical Red 4.1 save with Species Randomizer enabled to calculate the Pokémon available at each route.'}</p>
      </section>
    ) : !routes.length ? (
      <section className="rr-nuzlocke-notice">
        <strong>Encounter data unavailable</strong>
        <p>The save profile is supported, but the encounter pool could not be loaded. Your saved Nuzlocke log has been preserved.</p>
      </section>
    ) : routes.map((route) => {      const isExpanded = expanded[route.id] !== false;
      const statuses = routeStatus(route.id);
      return <section className={'rr-route-card' + (collapsing.includes(route.id) ? ' is-collapsing' : '')} key={route.id}>
        <button className="rr-route-header" type="button" onClick={() => setExpanded((current) => ({ ...current, [route.id]: !isExpanded }))}>
          <span className="rr-route-title">
            <span className="rr-route-id">{route.order}</span>
            <strong>{route.name}</strong>
          </span>
          <span className="rr-route-summary">
            {statuses.length ? statuses.map(([key, entry]) => {
              const name = speciesById.get(entry.speciesId)?.name ?? 'Pokémon';
              return <span className={'rr-route-status rr-route-status-' + (entry.dead ? 'dead' : entry.status)} key={key}>
                {entry.dead ? <Skull size={12}/> : entry.status === 'caught' ? <Check size={12}/> : <X size={12}/>}
                {name}
              </span>;
            }) : <span className="rr-route-untouched"><Circle size={12}/> Untouched</span>}
            {isExpanded ? <ChevronDown size={18}/> : <ChevronRight size={18}/>}
          </span>
        </button>
        {isExpanded && (route.name === "Pallet Town Oak's Lab" && !selectedStarterRegion
          ? <p className="rr-starter-region-prompt">Select the region you chose in-game to show its three randomized starter Pokémon here.</p>
          : (() => {
            const availableTabs = [
              ...(route.daySpecies.length ? [{ id: 'Day', label: 'Day', species: route.daySpecies }] : []),
              ...(route.nightSpecies.length ? [{ id: 'Night', label: 'Night', species: route.nightSpecies }] : []),
              ...(route.methodGroups ?? []).map((group) => ({ id: group.id, label: group.label, species: group.species, method: group.method })),
              ...(route.otherSpecies.length ? [{ id: 'Other', label: 'Other encounters', species: route.otherSpecies }] : []),
            ];
            const automaticTab = availableTabs.some((tab) => tab.id === deviceEncounterTime) ? deviceEncounterTime : availableTabs[0]?.id;
            const activeTab = availableTabs.some((tab) => tab.id === routeTimeTabs[route.id]) ? routeTimeTabs[route.id]! : automaticTab;
            const activeTabData = availableTabs.find((tab) => tab.id === activeTab);
            const visibleSpecies = activeTabData?.species ?? [];
            const methodFilter = activeTabData && 'method' in activeTabData ? activeTabData.method : undefined;
            const isWildTab = activeTab === 'Day' || activeTab === 'Night' || Boolean(methodFilter);
            const teamBeforeRoute = save ? Object.entries(log).flatMap(([speciesKey, entry]) => {
              if (entry.status !== 'caught' || entry.dead) return [];
              const captureRoute = routes.find((candidate) => candidate.id === entry.routeId);
              const species = speciesById.get(entry.speciesId);
              if (!captureRoute || captureRoute.order >= route.order || !species) return [];
              // Evaluate every living, previously caught Pokémon at the cap
              // available before this encounter, not the cap at capture time.
              return [{ species, level: hardcoreCapAtRoute(route.name) }];
            }) : [];
            const canDexNav = Boolean(isWildTab && save && activePool && (activeTab === 'Day' || activeTab === 'Night' || methodFilter === 'Surfing'));
            const dexNavActive = canDexNav && Boolean(dexNavEnabled[route.id]);
            const threatResults = isWildTab && save && activePool ? visibleSpecies.map((wild) => {
              const encounterTime = activeTab === 'Day' || activeTab === 'Night' ? activeTab : 'Other';
              const baseLevel = dexNavActive
                ? getDexNavEncounterLevelForSpecies(route.name, encounterTime, save.analysis.trainerId, activePool, wild.id, methodFilter, route.id)
                : getWildEncounterLevelForSpecies(route.name, encounterTime, save.analysis.trainerId, activePool, wild.id, methodFilter, route.id);
              const wildLevel = baseLevel
                ? dexNavActive ? Math.min(100, baseLevel + 10) : baseLevel
                : null;
              return wildLevel ? evaluateWildThreat(wild, wildLevel, teamBeforeRoute, save, dexNavActive) : null;
            }).filter((result): result is NonNullable<typeof result> => result !== null) : [];
            const threatBySpecies = new Map(threatResults.map((result) => [result.speciesId, result]));
            const redSpeciesIds = new Set(threatResults.filter((result) => result.rating === 'red').map((result) => result.speciesId));
            const starterOptions = route.name === 'Route 1'
              ? (routes.find((candidate) => candidate.name === "Pallet Town Oak's Lab")?.otherSpecies ?? []).map((species) => ({ species, level: 16 }))
              : [];
            const starterChoiceResults = starterOptions.length && save && activePool && isWildTab
              ? visibleSpecies.map((wild) => {
                  const encounterTime = activeTab === 'Day' || activeTab === 'Night' ? activeTab : 'Other';
                  const baseLevel = dexNavActive
                    ? getDexNavEncounterLevelForSpecies(route.name, encounterTime, save.analysis.trainerId, activePool, wild.id, methodFilter, route.id)
                    : getWildEncounterLevelForSpecies(route.name, encounterTime, save.analysis.trainerId, activePool, wild.id, methodFilter, route.id);
                  const wildLevel = baseLevel ? dexNavActive ? Math.min(100, baseLevel + 10) : baseLevel : null;
                  return wildLevel ? evaluateWildThreat(wild, wildLevel, starterOptions, save, dexNavActive) : null;
                }).filter((result): result is NonNullable<typeof result> => result !== null)
              : [];
            const bestChoice = route.name === 'Route 1' && starterOptions.length && starterChoiceResults.some((result) => result.bestMemberId !== null)
              ? recommendBestChoice(starterChoiceResults, starterOptions)
              : teamBeforeRoute.length && threatResults.some((result) => result.bestMemberId !== null)
                ? recommendBestChoice(threatResults, teamBeforeRoute)
                : null;
            const bestWildExp = isWildTab && save && activePool && route.name !== "Pallet Town Oak's Lab"
              ? dexNavActive
                ? getBestDexNavExpForRoute(route.name, activeTab === 'Day' || activeTab === 'Night' ? activeTab : 'Other', save.analysis.trainerId, activePool, visibleSpecies.map((pokemon) => pokemon.id), methodFilter, 0, redSpeciesIds, route.id)
                : getBestWildExpForRoute(route.name, activeTab === 'Day' || activeTab === 'Night' ? activeTab : 'Other', save.analysis.trainerId, activePool, methodFilter, redSpeciesIds, route.id)
              : new Map();
            const dexNavTeam = route.name === 'Route 1' && bestChoice ? [bestChoice] : teamBeforeRoute;
            let dexNavMaxSafeChain: number | null = null;
            let dexNavChainDataComplete = false;
            if (dexNavActive && save && activePool && dexNavTeam.length && visibleSpecies.length) {
              dexNavChainDataComplete = true;
              for (let chain = 0; chain <= 100; chain += 5) {
                let chainIsSafe = true;
                for (const wild of visibleSpecies) {
                  const baseLevel = getDexNavEncounterLevelForSpecies(
                    route.name,
                    activeTab === 'Day' || activeTab === 'Night' ? activeTab : 'Other',
                    save.analysis.trainerId,
                    activePool,
                    wild.id,
                    methodFilter,
                    route.id,
                  );
                  if (!baseLevel) {
                    dexNavChainDataComplete = false;
                    chainIsSafe = false;
                    break;
                  }
                  const possibleLevel = Math.min(100, baseLevel + Math.floor(chain / 5) + 10);
                  const result = evaluateWildThreat(wild, possibleLevel, dexNavTeam, save, true);
                  if (result.rating === 'unknown') {
                    dexNavChainDataComplete = false;
                    chainIsSafe = false;
                    break;
                  }
                  if (result.rating === 'red') chainIsSafe = false;
                }
                if (!dexNavChainDataComplete) break;
                if (chainIsSafe) dexNavMaxSafeChain = chain;
              }
            }
            const dexNavSafeChainLabel = !dexNavTeam.length || !dexNavChainDataComplete
              ? 'N/A'
              : dexNavMaxSafeChain === null ? 'No safe chain' : String(dexNavMaxSafeChain);
            return <div className="rr-route-encounters">
              {availableTabs.length > 1 && <div className="rr-route-time-tabs" role="tablist" aria-label={route.name + ' encounter times'}>
                {availableTabs.map((tab) => <button type="button" role="tab" aria-selected={activeTab === tab.id} className={activeTab === tab.id ? 'is-active' : ''} key={tab.id} onClick={() => setRouteTimeTabs((current) => ({ ...current, [route.id]: tab.id }))}>{tab.label}<span>{tab.species.length}</span></button>)}
              </div>}
              {(bestChoice || canDexNav) && <div className="rr-best-choice-row" style={{display:"flex",alignItems:"center",gap:"9px",padding:"8px 11px",marginBottom:"10px",borderRadius:"10px",background:"rgba(139,108,246,0.10)",border:"1px solid rgba(139,108,246,0.28)",flexWrap:"wrap"}}>
                {bestChoice && <><strong style={{fontSize:"11px",letterSpacing:"0.06em"}}>BEST CHOICE</strong><SpeciesSprite speciesId={bestChoice.species.id} name={bestChoice.species.name} size="small"/><span style={{fontWeight:700,fontSize:"13px"}}>{bestChoice.species.name}</span></>}
                {canDexNav && <button type="button" aria-pressed={dexNavActive} onClick={() => setDexNavEnabled((current) => ({ ...current, [route.id]: !current[route.id] }))} style={{marginLeft:"auto",padding:"5px 10px",borderRadius:"8px",border:dexNavActive?"1px solid rgba(139,108,246,0.7)":"1px solid var(--rr-border, #777)",background:dexNavActive?"rgba(139,108,246,0.22)":"transparent",color:"inherit",fontSize:"11px",fontWeight:700,cursor:"pointer"}}>DexNav {dexNavActive ? "ON" : "OFF"}</button>}
                {dexNavActive && <span style={{width:"100%",fontSize:"11px",fontWeight:700,color:"var(--rr-accent, #8b6cf6)"}}>★ Best EXP · Max Safe Chain: {dexNavSafeChainLabel}</span>}
              </div>}
              <div className="rr-route-grid">{visibleSpecies.map((pokemon, optionIndex) => {
                const threat = threatBySpecies.get(pokemon.id);
                const threatColor = threat?.rating === "green" ? "#22a06b" : threat?.rating === "yellow" ? "#d49a22" : threat?.rating === "red" ? "#d94b4b" : undefined;
                const threatMark = threat?.rating === "green" ? "✓" : threat?.rating === "yellow" ? "!" : threat?.rating === "red" ? "✕" : "";
                return <div className="rr-encounter-tile" key={pokemon.id + '-' + optionIndex} style={threatColor ? {border:"2px solid " + threatColor,borderRadius:"12px"} : undefined}>
                  <button type="button" className="rr-encounter-main" onClick={() => { setSelectedSpeciesId(pokemon.id); setStatsFlipped(false); setEvolutionStatsSpeciesId(null); setAbilitySpeciesId(null); setSelectedRouteId(route.id); }} aria-label={'View ' + pokemon.name + ' details and abilities'}>
                    <span style={{position:"relative",display:"inline-flex",borderRadius:"10px",...(threatColor ? {boxShadow:"0 0 0 2px " + threatColor} : {})}}><SpeciesSprite speciesId={pokemon.id} name={pokemon.name} size="medium"/>{threatMark && <span aria-hidden="true" style={{position:"absolute",right:"-5px",top:"-5px",width:"19px",height:"19px",display:"grid",placeItems:"center",borderRadius:"50%",background:threatColor,color:"#fff",fontSize:"12px",fontWeight:900,border:"2px solid var(--rr-panel, #fff)"}}>{threatMark}</span>}</span>
                    <strong>{pokemon.name}</strong>
                    {bestWildExp.has(pokemon.id) && (() => {
                      const best = bestWildExp.get(pokemon.id)!;
                      return <span className="rr-best-base-exp" title="Highest single-species EXP score in this group. Route colors use weighted expected EXP across all slots." style={{ display: 'inline-flex', alignItems: 'center', marginTop: '3px', padding: '3px 6px', borderRadius: '8px', fontSize: '10px', fontWeight: 700, letterSpacing: '0.02em', color: 'var(--rr-accent, #8b6cf6)', background: 'rgba(139, 108, 246, 0.12)' }}>
                        ★ Best EXP
                      </span>;
                    })()}
                  </button>
                </div>;
              })}</div>
            </div>;
          })())}
      </section>;
    })}
    {selectedSpeciesId !== null && (() => {
      const selectedSpecies = speciesById.get(selectedSpeciesId);
      if (!selectedSpecies) return null;
      const abilitySpecies = speciesById.get(abilitySpeciesId ?? selectedSpecies.id) ?? selectedSpecies;
      const prediction = getAbilityPrediction(abilitySpecies, save);
      const activeRouteId = selectedRouteId ?? 0;
      const entry = log[String(activeRouteId)];
      const evolutionPath = buildEvolutionPath(selectedSpecies.id);
      return <div className="rr-encounter-modal-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget) { event.currentTarget.dataset.downX = String(event.clientX); event.currentTarget.dataset.downY = String(event.clientY); } }} onPointerUp={(event) => { const node = event.currentTarget; const x = Number(node.dataset.downX); const y = Number(node.dataset.downY); delete node.dataset.downX; delete node.dataset.downY; if (event.target === node && Number.isFinite(x) && Number.isFinite(y) && Math.hypot(event.clientX - x, event.clientY - y) < 8) { setSelectedSpeciesId(null); setSelectedRouteId(null); } }}>
        <section className="rr-encounter-modal" role="dialog" aria-modal="true" aria-labelledby="rr-encounter-modal-title" onClick={(event) => event.stopPropagation()}>
          <div className="rr-encounter-modal-content">
            <div className="rr-encounter-modal-main">
              <div className="rr-encounter-modal-top">
                <button type="button" className={'rr-encounter-modal-heading rr-nuzlocke-flip-card' + ((abilitySpeciesId === null || abilitySpeciesId === selectedSpecies.id) ? ' is-current' : '') + (statsFlipped ? ' is-stats-side' : '')} onClick={() => { setStatsFlipped((current) => !current); setAbilitySpeciesId(null); setEvolutionStatsSpeciesId(null); setOpenAbilityName(null); }} aria-label={statsFlipped ? 'Show ' + selectedSpecies.name + ' front' : 'Show ' + (abilitySpecies.name) + ' base stats'}>{statsFlipped ? <span className="rr-nuzlocke-stat-back"><span className="rr-nuzlocke-stat-grid">{[{ label: 'HP', value: (abilitySpecies.baseStats?.hp ?? 0) }, { label: 'Attack', value: (abilitySpecies.baseStats?.attack ?? 0) }, { label: 'Defense', value: (abilitySpecies.baseStats?.defense ?? 0) }, { label: 'Special Attack', value: (abilitySpecies.baseStats?.specialAttack ?? 0) }, { label: 'Special Defense', value: (abilitySpecies.baseStats?.specialDefense ?? 0) }, { label: 'Speed', value: (abilitySpecies.baseStats?.speed ?? 0) }].map((stat) => <span className="rr-nuzlocke-stat" key={stat.label}><small>{stat.label}</small><b className={(stat.value < 60 ? 'is-poor' : stat.value < 100 ? 'is-average' : 'is-good')}>{stat.value}</b></span>)}</span><span className="rr-nuzlocke-bst"><small>BST</small><b>{(abilitySpecies.baseStats?.hp ?? 0) + (abilitySpecies.baseStats?.attack ?? 0) + (abilitySpecies.baseStats?.defense ?? 0) + (abilitySpecies.baseStats?.specialAttack ?? 0) + (abilitySpecies.baseStats?.specialDefense ?? 0) + (abilitySpecies.baseStats?.speed ?? 0)}</b></span></span> : <><SpeciesSprite speciesId={selectedSpecies.id} name={selectedSpecies.name} size="large"/><span><h2 id="rr-encounter-modal-title">{selectedSpecies.name}</h2><p>{(selectedSpecies.types ?? []).join(' / ')}</p></span></>}</button>
                {evolutionPath.length > 0 && <div className={'rr-encounter-evolution-path' + (evolutionPath.length > 1 ? ' has-many' : '')} aria-label="Further evolutions">
                  {evolutionPath.map((node, index) => <div className={'rr-encounter-evolution-node node-' + index} key={node.speciesId}>
                    <span className="rr-encounter-evolution-connector" aria-hidden="true">{index === 0 ? <ChevronRight size={16}/> : <ChevronDown size={15}/>}</span>
                    <button type="button" className={'rr-encounter-evolution-option' + ((abilitySpeciesId ?? selectedSpecies.id) === node.speciesId ? ' is-current' : '') + (evolutionStatsSpeciesId === node.speciesId ? ' is-stats-side' : '')} onClick={() => { if (abilitySpeciesId === node.speciesId && evolutionStatsSpeciesId === node.speciesId) { setEvolutionStatsSpeciesId(null); } else if (abilitySpeciesId === node.speciesId) { setEvolutionStatsSpeciesId(node.speciesId); } else { setAbilitySpeciesId(node.speciesId); setEvolutionStatsSpeciesId(null); } setOpenAbilityName(null); }} aria-label={'Select ' + node.species.name + ' or show its base stats'}>
                      {evolutionStatsSpeciesId === node.speciesId ? <span className="rr-evolution-stat-back">{[{ label: 'HP', value: node.species.baseStats?.hp ?? 0 }, { label: 'ATK', value: node.species.baseStats?.attack ?? 0 }, { label: 'DEF', value: node.species.baseStats?.defense ?? 0 }, { label: 'SP. ATK', value: node.species.baseStats?.specialAttack ?? 0 }, { label: 'SP. DEF', value: node.species.baseStats?.specialDefense ?? 0 }, { label: 'SPEED', value: node.species.baseStats?.speed ?? 0 }].map((stat) => <span key={stat.label}><small>{stat.label}</small><b className={(stat.value < 60 ? 'is-poor' : stat.value < 100 ? 'is-average' : 'is-good')}>{stat.value}</b></span>)}<strong>BST {Object.values(node.species.baseStats ?? {}).reduce((sum, value) => sum + (typeof value === 'number' ? value : 0), 0)}</strong></span> : <><SpeciesSprite speciesId={node.species.id} name={node.species.name} size="small"/><strong>{node.species.name}</strong>{node.requirement && <span>{node.depth > 0 ? 'from ' + node.fromName + ' · ' : ''}{node.requirement}</span>}</>}
                    </button>
                  </div>)}
                </div>}
              </div>
              <div className="rr-encounter-abilities"><h3>Abilities <span className="rr-encounter-tap-hint">Tap an ability to read its effect</span></h3>
                {prediction.slots.filter((slot) => slot.originalName).map((slot) => {
                  const abilityName = prediction.isVerifiedForSave ? (slot.randomizedName ?? 'N/A') : slot.originalName;
                  const description = (abilityDescriptionsData as AbilityDescriptions).descriptions[abilityDescriptionKey(abilityName)];
                  return <div className="rr-encounter-ability-row" key={slot.slot}><span>{slot.slot === 'Hidden' ? 'Hidden Ability' : slot.slot}</span><button type="button" className="rr-encounter-ability-name" onClick={() => setOpenAbilityName((current) => current === abilityName ? null : abilityName)} aria-expanded={openAbilityName === abilityName}>{abilityName}</button>{openAbilityName === abilityName && <div className="rr-encounter-ability-description"><strong>{abilityName}</strong><p>{description?.effect ?? description?.shortEffect ?? 'Description unavailable for this ability.'}</p>{description?.source && <small>Source: {description.source}</small>}</div>}</div>;
                })}
                {prediction.randomizationEnabled && !prediction.isVerifiedForSave ? <p className="rr-encounter-ability-note">Ability randomization is enabled, but the randomized result is not verified for this save and pool. The names above are original abilities for reference only.</p> : prediction.isVerifiedForSave ? <p className="rr-encounter-ability-note">Randomized abilities · verified for this save.</p> : <p className="rr-encounter-ability-note">Standard abilities.</p>}
              </div>
            </div>

          </div>
          <div className="rr-encounter-modal-actions">
            {entry ? <><span className={'rr-encounter-current-status' + (entry.dead ? ' is-dead' : '')}>{entry.dead ? 'Dead' : entry.status === 'caught' ? 'Caught' : 'Failed'}</span>{entry.status === 'caught' && <button type="button" onClick={() => toggleDead(activeRouteId)}>{entry.dead ? 'Undo death' : 'Mark dead'}</button>}<button type="button" className="is-secondary" onClick={() => { clearEntry(activeRouteId); setSelectedSpeciesId(null); setSelectedRouteId(null); }}>Undo encounter status</button></> : <><button type="button" onClick={() => updateStatus(selectedSpeciesId, activeRouteId, 'caught')}>✓ Caught</button><button type="button" className="is-secondary" onClick={() => updateStatus(selectedSpeciesId, activeRouteId, 'failed')}>✕ Failed</button></>}
          </div>
        </section>
      </div>;
    })()}
    <p className="rr-nuzlocke-footnote">Encounter options are generated from the uploaded randomized run. Marking an encounter never changes or writes to your save file.</p>
    <div className="rr-tracker-fab-wrap">
      {trackerFabOpen && <div className="rr-tracker-fab-panel" style={trackerFabPoint ? { left: trackerFabPoint.x < window.innerWidth / 2 ? 12 : 'auto', right: trackerFabPoint.x >= window.innerWidth / 2 ? 12 : 'auto', top: Math.max(8, Math.min(window.innerHeight - 150, trackerFabPoint.y - 118)) } : { right: 14, bottom: 82 }} aria-label="Run status counts">
        <span><Check size={15}/> <strong>{caught}</strong> caught</span>
        <span><Skull size={15}/> <strong>{dead}</strong> dead</span>
        <span><X size={15}/> <strong>{failed}</strong> failed</span>
      </div>}
      <button type="button" className={'rr-tracker-fab' + (trackerFabOpen ? ' is-open' : '')} style={trackerFabPoint ? { left: trackerFabPoint.x, top: trackerFabPoint.y, right: 'auto', bottom: 'auto' } : undefined} onPointerDown={startTrackerFabDrag} onPointerMove={moveTrackerFab} onPointerUp={finishTrackerFabDrag} onPointerCancel={finishTrackerFabDrag} onClick={() => { if (!trackerFabDrag.current.moved) setTrackerFabOpen((open) => !open); trackerFabDrag.current.moved = false; }} aria-expanded={trackerFabOpen} aria-label="Open run status counts" title="Drag to move · Tap to show counts">
        <Bot size={27} strokeWidth={2.2} />
      </button>
    </div>
  </div>;
}