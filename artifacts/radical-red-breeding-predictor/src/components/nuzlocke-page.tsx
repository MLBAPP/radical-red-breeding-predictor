import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Circle, Skull, X, Layers, ListCollapse } from 'lucide-react';
import { useLoadedSave } from '@/contexts/save-context';
import { buildRunAvailability, getBestWildExpForRoute, getBestDexNavExpForRoute, getDexNavEncounterLevelForSpecies, getWildEncounterLevelForSpecies, getExpectedWildExpForArea, hasWildEncounterMethodForArea, speciesById, type RunLocation } from '@/lib/run-data';
import { DEFAULT_TRAVEL_ACCESS, TRAVEL_NODES, getNextAccessibleEncounterDirections, getTravelNodeIdForAreaName, type TravelAccess } from '@/lib/nuzlocke-travel';
import { evaluateWildThreat, recommendBestChoice } from '@/lib/nuzlocke-threat-analysis';
import { selectRandomizerSpeciesPool, type RandomizerMetadata } from '@/lib/breeding-engine';
import randomizerMetadataData from '@/data/randomizer-metadata.json';
import SpeciesSprite from '@/components/species-sprite';
import { getAbilityPrediction } from '@/lib/ability-randomizer';
import { detectScaledSpeciesState } from '@/lib/scaled-species';
import evolutionData from '@/data/evolutions.json';
import abilityDescriptionsData from '@/data/ability-descriptions.json';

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

  const result: Array<{ speciesId: number; requirement: string }> = [];
  const seen = new Set<number>([selectedId]);
  const queue = [selectedId];

  while (queue.length) {
    const currentId = queue.shift()!;
    for (const edge of adjacency.get(currentId) ?? []) {
      if (seen.has(edge.speciesId)) continue;
      seen.add(edge.speciesId);
      result.push({ speciesId: edge.speciesId, requirement: edge.requirement });
      queue.push(edge.speciesId);
    }
  }

  return result
    .map((node) => ({ ...node, species: speciesById.get(node.speciesId) }))
    .filter((node): node is typeof node & { species: NonNullable<typeof node.species> } => Boolean(node.species));
}

function abilityDescriptionKey(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}
type LogEntry = { status: EncounterStatus; dead?: boolean; routeId: number; updatedAt: number; recordedAt?: number };
type Log = Record<string, LogEntry>;
const STORAGE_KEY = 'rr-nuzlocke-log-v1';
const EXP_SETTINGS_KEY = 'rr-nuzlocke-exp-settings-v1';
type ExpSettings = { manualCurrentLocation: string | null; access: TravelAccess; time: 'Day' | 'Night' };

function defaultExpSettings(): ExpSettings {
  return { manualCurrentLocation: null, access: { ...DEFAULT_TRAVEL_ACCESS }, time: 'Day' };
}

function readExpSettings(saveId: string): ExpSettings {
  try {
    if (typeof window === 'undefined') return defaultExpSettings();
    const raw = window.localStorage.getItem(EXP_SETTINGS_KEY);
    if (!raw) return defaultExpSettings();
    const parsed = JSON.parse(raw) as { saveId?: string; manualCurrentLocation?: unknown; access?: Partial<TravelAccess>; time?: string };
    if (parsed.saveId !== saveId) return defaultExpSettings();
    const manualCurrentLocation = typeof parsed.manualCurrentLocation === 'string' && TRAVEL_NODES.some((node) => node.id === parsed.manualCurrentLocation)
      ? parsed.manualCurrentLocation
      : null;
    return {
      manualCurrentLocation,
      access: { ...DEFAULT_TRAVEL_ACCESS, ...(parsed.access ?? {}) },
      time: parsed.time === 'Night' ? 'Night' : 'Day',
    };
  } catch {
    return defaultExpSettings();
  }
}

const RESET_EVENT = 'rr-nuzlocke-reset';

const STARTER_REGIONS = [
  { id: 'kanto', label: 'Kanto', speciesIds: [1, 7, 4] },
  { id: 'johto', label: 'Johto', speciesIds: [152, 158, 155] },
  { id: 'hoenn', label: 'Hoenn', speciesIds: [277, 283, 280] },
  { id: 'sinnoh', label: 'Sinnoh', speciesIds: [440, 446, 443] },
  { id: 'unova', label: 'Unova', speciesIds: [548, 554, 551] },
  { id: 'kalos', label: 'Kalos', speciesIds: [758, 764, 761] },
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
  'Route 21 North',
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
        valid[key] = {
          status: entry.status,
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

function groupLocations(locations: Map<number, RunLocation[]>, selectedStarterRegion: string) {
  type RouteGroup = { id: number; name: string; dayIds: number[]; nightIds: number[]; otherIds: number[]; methodIds: Record<string, number[]> };
  const groups = new Map<number, RouteGroup>();
  const starterRegion = STARTER_REGIONS.find((candidate) => candidate.id === selectedStarterRegion);
  // Keep the original starter-slot-to-randomized-species relationship. The
  // availability index groups by randomized species, which can reorder slots
  // when two or more starter choices map to the same Pokémon.
  const oakStarterSlots = new Map<number, number>();
  for (const records of locations.values()) {
    for (const record of records) {
      if (record.kind === 'breeding') continue;
      const isOakLab = record.areaName === "Pallet Town Oak's Lab";
      if (isOakLab) {
        if (!starterRegion) continue;
        const matchingStarterSlots = (record.originalSpeciesIds?.length
          ? record.originalSpeciesIds
          : [record.originalSpeciesId]
        ).filter((id) => starterRegion.speciesIds.some((starterId: number) => starterId === id));
        for (const originalSlotId of matchingStarterSlots) {
          oakStarterSlots.set(originalSlotId, record.actualSpeciesId);
        }
        continue;
      }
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
  const [expSettings, setExpSettings] = useState<ExpSettings>(() => readExpSettings(saveId));
  const [expSettingsSaveId, setExpSettingsSaveId] = useState(saveId);
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [collapsing, setCollapsing] = useState<number[]>([]);
  const [selectedSpeciesId, setSelectedSpeciesId] = useState<number | null>(null);
  const [statsFlipped, setStatsFlipped] = useState(false);
  const [evolutionStatsSpeciesId, setEvolutionStatsSpeciesId] = useState<number | null>(null);
  const [abilitySpeciesId, setAbilitySpeciesId] = useState<number | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<number | null>(null);
  const [openAbilityName, setOpenAbilityName] = useState<string | null>(null);
  const [manualStarterRegion, setManualStarterRegion] = useState<string>('');
  const detectedStarterRegion = save && typeof save.analysis.starterRegionValue === 'number'
    ? STARTER_REGION_BY_VALUE[save.analysis.starterRegionValue] ?? ''
    : '';
  const selectedStarterRegion = detectedStarterRegion || manualStarterRegion;
  const [routeTimeTabs, setRouteTimeTabs] = useState<Record<number, string>>({});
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
  const routes = useMemo(() => locations ? groupLocations(locations, selectedStarterRegion) : [], [locations, selectedStarterRegion]);

  useEffect(() => {
    setExpSettings(readExpSettings(saveId));
    setExpSettingsSaveId(saveId);
  }, [saveId]);

  useEffect(() => {
    if (expSettingsSaveId !== saveId) return;
    try {
      window.localStorage.setItem(EXP_SETTINGS_KEY, JSON.stringify({ saveId, ...expSettings }));
    } catch {
      // Keep location and access controls available for this session if storage is unavailable.
    }
  }, [saveId, expSettingsSaveId, expSettings]);

  // A newly uploaded save always starts from its own detected region.
  // Manual selection is only a fallback when detection is unavailable.
  useEffect(() => {
    setManualStarterRegion('');
  }, [saveId]);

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
    const markedRouteIds = [...new Set(Object.values(log).map((entry) => entry.routeId))];
    if (!markedRouteIds.length) return;
    setCollapsing(markedRouteIds);
    const timer = window.setTimeout(() => {
      setExpanded((current) => {
        const next = { ...current };
        markedRouteIds.forEach((id) => { next[id] = false; });
        return next;
      });
      setCollapsing([]);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [log]);

  useEffect(() => {
    const reset = () => {
      setLog({});
      setExpanded({});
      setCollapsing([]);
      setSelectedSpeciesId(null);
      setAbilitySpeciesId(null);
      setSelectedRouteId(null);
      setExpSettings(defaultExpSettings());
    };
    window.addEventListener(RESET_EVENT, reset);
    return () => window.removeEventListener(RESET_EVENT, reset);
  }, []);

  const caught = Object.values(log).filter((entry) => entry.status === 'caught').length;
  const failed = Object.values(log).filter((entry) => entry.status === 'failed').length;
  const dead = Object.values(log).filter((entry) => entry.status === 'caught' && entry.dead).length;

  const updateStatus = (speciesId: number, routeId: number, status: EncounterStatus) => {
    const key = String(speciesId);
    setLog((current) => {
      // A species can only be recorded once across the entire run (Dupes Clause).
      if (current[key]) return current;
      const recordedAt = Date.now();
      return { ...current, [key]: { status, routeId, updatedAt: recordedAt, recordedAt } };
    });
    setSelectedSpeciesId(null);
    setSelectedRouteId(null);
  };
  const clearEntry = (speciesId: number) => setLog((current) => {
    const next = { ...current };
    delete next[String(speciesId)];
    return next;
  });
  const toggleDead = (speciesId: number) => setLog((current) => {
    const key = String(speciesId), entry = current[key];
    if (!entry || entry.status !== 'caught') return current;
    return { ...current, [key]: { ...entry, dead: !entry.dead, updatedAt: Date.now() } };
  });

  const allExpanded = routes.length > 0 && routes.every((route) => expanded[route.id] !== false);
  const toggleAll = () => {
    setExpanded(Object.fromEntries(routes.map((route) => [route.id, !allExpanded])));
    setCollapsing([]);
  };
  const routeStatus = (id: number) =>
    Object.entries(log).filter(([, entry]) => entry.routeId === id);

  const latestLogEntry = Object.values(log).sort((a, b) => (b.recordedAt ?? b.updatedAt) - (a.recordedAt ?? a.updatedAt))[0];
  const latestRouteName = latestLogEntry ? routes.find((route) => route.id === latestLogEntry.routeId)?.name : undefined;
  const currentTravelNodeId = expSettings.manualCurrentLocation ?? (latestRouteName ? getTravelNodeIdForAreaName(latestRouteName) : null);
  const currentTravelNode = TRAVEL_NODES.find((node) => node.id === currentTravelNodeId);

  const areaOpportunities = useMemo(() => {
    if (!save || !activePool) return [];
    return routes.flatMap((route) => {
      const choices: Array<{ time: 'Day' | 'Night' | 'Other'; method: string; allowed: boolean; label: string }> = [
        { time: expSettings.time, method: 'Grass', allowed: true, label: expSettings.time + ' Grass' },
        { time: 'Other', method: 'Fishing · Old Rod', allowed: expSettings.access.oldRod, label: 'Old Rod' },
        { time: 'Other', method: 'Fishing · Good Rod', allowed: expSettings.access.goodRod, label: 'Good Rod' },
        { time: 'Other', method: 'Fishing · Super Rod', allowed: expSettings.access.superRod, label: 'Super Rod' },
        { time: 'Other', method: 'Surfing', allowed: expSettings.access.surf, label: 'Surfing' },
        { time: 'Other', method: 'Rock Smash', allowed: expSettings.access.rockSmash, label: 'Rock Smash' },
      ];
      let best: { score: number | null; method: string } | null = null;
      for (const choice of choices) {
        if (!choice.allowed || !hasWildEncounterMethodForArea(route.id, choice.time, choice.method)) continue;
        const useDexNav = Boolean(dexNavEnabled[route.id]) && (choice.method === 'Grass' || choice.method === 'Surfing');
        const score = getExpectedWildExpForArea(
          route.id,
          choice.time,
          save.analysis.trainerId,
          activePool,
          choice.method,
          useDexNav,
          0,
        );
        if (!best || (score ?? -1) > (best.score ?? -1)) best = { score, method: choice.label };
      }
      return best ? [{ areaId: route.id, areaName: route.name, score: best.score, method: best.method }] : [];
    });
  }, [routes, save, activePool, expSettings.time, expSettings.access, dexNavEnabled]);

  const areaOpportunityById = useMemo(
    () => new Map(areaOpportunities.map((opportunity) => [opportunity.areaId, opportunity] as const)),
    [areaOpportunities],
  );

  const directionOpportunities = useMemo(() => {
    if (!currentTravelNodeId) return [];
    const reachable = getNextAccessibleEncounterDirections(
      currentTravelNodeId,
      expSettings.access,
      areaOpportunities.map((opportunity) => ({ id: opportunity.areaId, name: opportunity.areaName })),
    );
    const bestByDirection = new Map<string, typeof areaOpportunities[number] & { direction: string; nodeId: string }>();
    for (const candidate of reachable) {
      const opportunity = areaOpportunityById.get(candidate.areaId);
      if (!opportunity) continue;
      const current = bestByDirection.get(candidate.direction);
      if (!current || (opportunity.score ?? -1) > (current.score ?? -1)) {
        bestByDirection.set(candidate.direction, { ...opportunity, direction: candidate.direction, nodeId: candidate.nodeId });
      }
    }
    const values = [...bestByDirection.values()];
    const validScores = values.map((value) => value.score).filter((value): value is number => value !== null);
    const bestScore = Math.max(0, ...validScores);
    return values.map((value) => ({
      ...value,
      rating: value.score === null
        ? 'na' as const
        : bestScore <= 0 || value.score >= bestScore * 0.9
          ? 'green' as const
          : value.score >= bestScore * 0.7
            ? 'yellow' as const
            : 'red' as const,
    }));
  }, [currentTravelNodeId, expSettings.access, areaOpportunities, areaOpportunityById]);

  const opportunityByRouteId = useMemo(
    () => new Map(directionOpportunities.map((opportunity) => [opportunity.areaId, opportunity] as const)),
    [directionOpportunities],
  );

  const travelAccessOptions: Array<{ key: keyof TravelAccess; label: string }> = [
    { key: 'cut', label: 'Cut usable (HM + badge)' },
    { key: 'surf', label: 'Surf usable (HM + badge)' },
    { key: 'strength', label: 'Strength usable (HM + badge)' },
    { key: 'rockSmash', label: 'Rock Smash usable' },
    { key: 'silphScope', label: 'Silph Scope obtained' },
    { key: 'pokeFlute', label: 'Poké Flute obtained' },
    { key: 'saffronGate', label: 'Saffron gates open' },
    { key: 'allBadges', label: 'All 8 badges' },
    { key: 'championDefeated', label: 'Champion defeated' },
    { key: 'postgame', label: 'Postgame islands unlocked' },
    { key: 'oldRod', label: 'Old Rod obtained' },
    { key: 'goodRod', label: 'Good Rod obtained' },
    { key: 'superRod', label: 'Super Rod obtained' },
  ];

  const opportunityColor = (rating: 'green' | 'yellow' | 'red' | 'na') =>
    rating === 'green' ? '#168a5a' : rating === 'yellow' ? '#b88712' : rating === 'red' ? '#c44747' : '#737b86';

  return <div className="rr-page rr-nuzlocke-page">
    <header className="rr-nuzlocke-heading">
      <div>
        <span className="rr-eyebrow">RUN TRACKER</span>
        <h1>Nuzlocke Tracker</h1>
        <p>Track one encounter per Pokémon across the run. Your log is stored in this browser and is separate from the uploaded save.</p>
      </div>
      <div className="rr-nuzlocke-counts">
        <strong>{caught} caught</strong><span>·</span><strong>{failed} failed</strong><span>·</span><strong>{dead} dead</strong>
      </div>
    </header>
    <div className="rr-nuzlocke-toolbar">
      <span>{routes.length} route / encounter areas</span>
      {save?.analysis.flags.scaledSpeciesRandomizer && scaledState.status === 'deterministic-pool' && (
        <span className="rr-scaled-status" title={scaledState.note}>Scaled Species · {scaledState.checkpoint} · {scaledState.pool?.count.toLocaleString()} slots</span>
      )}
      <label className="rr-starter-region-control">
        <span>Starter region</span>
        <select value={selectedStarterRegion} onChange={(event) => setManualStarterRegion(event.currentTarget.value)}>
          <option value="">Use detected region</option>
          {STARTER_REGIONS.map((region) => <option key={region.id} value={region.id}>{region.label}</option>)}
        </select>
        <small>{!save
            ? 'Upload a save to detect automatically'
            : typeof save.analysis.starterRegionValue !== 'number'
              ? 'Region not present in this saved configuration — re-upload the save or choose manually'
              : detectedStarterRegion
                ? save.analysis.starterRegionValue === 0
                  ? 'Automatically detected: Kanto (default or declined)'
                  : `Automatically detected: ${STARTER_REGIONS.find((region) => region.id === detectedStarterRegion)?.label ?? detectedStarterRegion}`
                : `Unknown save value (${save.analysis.starterRegionValue}) — choose a region manually`}</small>
      </label>
      <button type="button" className="rr-nuzlocke-clear" onClick={() => {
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
    {supported && <section className="rr-exp-opportunity-panel" style={{ margin: '12px 0 16px', padding: '12px', border: '1px solid var(--rr-border, #555)', borderRadius: '12px', background: 'var(--rr-panel, rgba(120,120,120,0.06))' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <strong style={{ fontSize: '13px' }}>EXP opportunities from your current position</strong>
          <p style={{ margin: '4px 0 0', fontSize: '11px', opacity: 0.75 }}>Colors compare the next encounter area along each accessible path. EXP is weighted by slot chance and shown per participating Pokémon.</p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <label style={{ display: 'grid', gap: '3px', fontSize: '11px' }}>
            <span>Current location</span>
            <select value={expSettings.manualCurrentLocation ?? ''} onChange={(event) => setExpSettings((current) => ({ ...current, manualCurrentLocation: event.currentTarget.value || null }))} style={{ maxWidth: '220px', minWidth: '170px' }}>
              <option value="">Use most recent encounter</option>
              {TRAVEL_NODES.map((node) => <option key={node.id} value={node.id}>{node.label}</option>)}
            </select>
          </label>
          <label style={{ display: 'grid', gap: '3px', fontSize: '11px' }}>
            <span>Time of day</span>
            <select value={expSettings.time} onChange={(event) => setExpSettings((current) => ({ ...current, time: event.currentTarget.value === 'Night' ? 'Night' : 'Day' }))} style={{ minWidth: '90px' }}>
              <option value="Day">Day</option>
              <option value="Night">Night</option>
            </select>
          </label>
        </div>
      </div>
      <details style={{ marginTop: '9px' }}>
        <summary style={{ cursor: 'pointer', fontSize: '11px', fontWeight: 700 }}>HM, badge, story and fishing-rod access</summary>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: '7px 12px', marginTop: '9px' }}>
          {travelAccessOptions.map((option) => <label key={option.key} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px' }}>
            <input type="checkbox" checked={expSettings.access[option.key]} onChange={(event) => setExpSettings((current) => ({ ...current, access: { ...current.access, [option.key]: event.currentTarget.checked } }))}/>
            {option.label}
          </label>)}
        </div>
      </details>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', marginTop: '10px', fontSize: '10px', opacity: 0.85 }}>
        {(['green', 'yellow', 'red'] as const).map((rating) => <span key={rating} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}><span style={{ width: '8px', height: '8px', borderRadius: '50%', background: opportunityColor(rating) }}/>{rating === 'green' ? 'Highest' : rating === 'yellow' ? 'Moderate' : 'Lower'} EXP</span>)}
      </div>
      {!currentTravelNodeId ? <p style={{ margin: '10px 0 0', fontSize: '12px' }}>Choose your current location, or record an encounter to use its area as the starting point.</p>
        : <div style={{ marginTop: '10px' }}>
          <div style={{ fontSize: '11px', marginBottom: '7px', opacity: 0.8 }}>Starting from: <strong>{currentTravelNode?.label ?? 'Unmapped location'}</strong>{expSettings.manualCurrentLocation ? ' · Manually selected' : ' · Latest recorded encounter'}</div>
          {directionOpportunities.length ? <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '8px' }}>
            {directionOpportunities.map((item) => <div key={item.direction} style={{ border: '1px solid ' + opportunityColor(item.rating), borderLeft: '4px solid ' + opportunityColor(item.rating), borderRadius: '9px', padding: '8px 10px', background: 'rgba(120,120,120,0.045)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', fontSize: '10px', fontWeight: 800, letterSpacing: '0.04em' }}>
                <span>{item.direction}</span><span style={{ color: opportunityColor(item.rating) }}>{item.rating.toUpperCase()}</span>
              </div>
              <strong style={{ display: 'block', marginTop: '4px', fontSize: '12px' }}>{item.areaName}</strong>
              <span style={{ display: 'block', marginTop: '3px', fontSize: '11px' }}>{item.score === null ? 'EXP N/A' : Math.round(item.score).toLocaleString() + ' EXP / encounter'}</span>
              <small style={{ display: 'block', marginTop: '2px', opacity: 0.7 }}>{item.method}</small>
            </div>)}
          </div> : <p style={{ margin: 0, fontSize: '12px' }}>No next encounter area is mapped from this position with the access currently selected.</p>}
        </div>}
    </section>}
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
      const expBadge = opportunityByRouteId.get(route.id);
      const expBadgeBackground = expBadge ? opportunityColor(expBadge.rating) : undefined;
      return <section className={'rr-route-card' + (collapsing.includes(route.id) ? ' is-collapsing' : '')} key={route.id}>
        <button className="rr-route-header" type="button" onClick={() => setExpanded((current) => ({ ...current, [route.id]: !isExpanded }))}>
          <span className="rr-route-title">
            <span className="rr-route-id">{route.order}</span>
            <strong>{route.name}</strong>
            {expBadge && <span title="Expected EXP per encounter from this direction; based on randomized species, level ranges and slot rates." style={{ display: 'inline-flex', alignItems: 'center', marginLeft: '7px', padding: '3px 6px', borderRadius: '7px', color: '#fff', background: expBadgeBackground, fontSize: '9px', lineHeight: 1.2, fontWeight: 800, letterSpacing: '0.02em' }}>{expBadge.rating.toUpperCase()} · {expBadge.direction} · {expBadge.score === null ? 'N/A' : Math.round(expBadge.score).toLocaleString() + ' EXP'}</span>}
          </span>
          <span className="rr-route-summary">
            {statuses.length ? statuses.map(([key, entry]) => {
              const name = speciesById.get(Number(key))?.name ?? 'Pokémon';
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
            const activeTab = availableTabs.some((tab) => tab.id === routeTimeTabs[route.id]) ? routeTimeTabs[route.id]! : availableTabs[0]?.id;
            const activeTabData = availableTabs.find((tab) => tab.id === activeTab);
            const visibleSpecies = activeTabData?.species ?? [];
            const methodFilter = activeTabData && 'method' in activeTabData ? activeTabData.method : undefined;
            const isWildTab = activeTab === 'Day' || activeTab === 'Night' || Boolean(methodFilter);
            const teamBeforeRoute = save ? Object.entries(log).flatMap(([speciesKey, entry]) => {
              if (entry.status !== 'caught' || entry.dead) return [];
              const captureRoute = routes.find((candidate) => candidate.id === entry.routeId);
              const species = speciesById.get(Number(speciesKey));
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
                const entry = log[String(pokemon.id)];
                const threat = entry?.status === "caught" ? undefined : threatBySpecies.get(pokemon.id);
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
      const entry = log[String(selectedSpeciesId)];
      const activeRouteId = selectedRouteId ?? 0;
      const evolutionPath = buildEvolutionPath(selectedSpecies.id);
      return <div className="rr-encounter-modal-backdrop" onClick={() => { setSelectedSpeciesId(null); setSelectedRouteId(null); }}>
        <section className="rr-encounter-modal" role="dialog" aria-modal="true" aria-labelledby="rr-encounter-modal-title" onClick={(event) => event.stopPropagation()}>
          <button className="rr-encounter-modal-close" type="button" onClick={() => { setSelectedSpeciesId(null); setSelectedRouteId(null); }} aria-label="Close details"><X size={18}/></button>
          <div className="rr-encounter-modal-content">
            <div className="rr-encounter-modal-main">
              <div className="rr-encounter-modal-top">
                <button type="button" className={'rr-encounter-modal-heading rr-nuzlocke-flip-card' + ((abilitySpeciesId === null || abilitySpeciesId === selectedSpecies.id) ? ' is-current' : '') + (statsFlipped ? ' is-stats-side' : '')} onClick={() => { setStatsFlipped((current) => !current); setAbilitySpeciesId(null); setEvolutionStatsSpeciesId(null); setOpenAbilityName(null); }} aria-label={statsFlipped ? 'Show ' + selectedSpecies.name + ' front' : 'Show ' + (abilitySpecies.name) + ' base stats'}>{statsFlipped ? <span className="rr-nuzlocke-stat-back"><span className="rr-nuzlocke-stat-grid">{[{ label: 'HP', value: (abilitySpecies.baseStats?.hp ?? 0) }, { label: 'Attack', value: (abilitySpecies.baseStats?.attack ?? 0) }, { label: 'Defense', value: (abilitySpecies.baseStats?.defense ?? 0) }, { label: 'Special Attack', value: (abilitySpecies.baseStats?.specialAttack ?? 0) }, { label: 'Special Defense', value: (abilitySpecies.baseStats?.specialDefense ?? 0) }, { label: 'Speed', value: (abilitySpecies.baseStats?.speed ?? 0) }].map((stat) => <span className="rr-nuzlocke-stat" key={stat.label}><small>{stat.label}</small><b className={(stat.value < 60 ? 'is-poor' : stat.value < 100 ? 'is-average' : 'is-good')}>{stat.value}</b></span>)}</span><span className="rr-nuzlocke-bst"><small>BST</small><b>{(abilitySpecies.baseStats?.hp ?? 0) + (abilitySpecies.baseStats?.attack ?? 0) + (abilitySpecies.baseStats?.defense ?? 0) + (abilitySpecies.baseStats?.specialAttack ?? 0) + (abilitySpecies.baseStats?.specialDefense ?? 0) + (abilitySpecies.baseStats?.speed ?? 0)}</b></span></span> : <><SpeciesSprite speciesId={selectedSpecies.id} name={selectedSpecies.name} size="large"/><span><h2 id="rr-encounter-modal-title">{selectedSpecies.name}</h2><p>{(selectedSpecies.types ?? []).join(' / ')}</p></span></>}</button>
                {evolutionPath.length > 0 && <div className={'rr-encounter-evolution-path' + (evolutionPath.length > 1 ? ' has-many' : '')} aria-label="Further evolutions">
                  {evolutionPath.map((node, index) => <div className={'rr-encounter-evolution-node node-' + index} key={node.speciesId}>
                    <span className="rr-encounter-evolution-connector" aria-hidden="true">{index === 0 ? <ChevronRight size={16}/> : <ChevronDown size={15}/>}</span>
                    <button type="button" className={'rr-encounter-evolution-option' + ((abilitySpeciesId ?? selectedSpecies.id) === node.speciesId ? ' is-current' : '') + (evolutionStatsSpeciesId === node.speciesId ? ' is-stats-side' : '')} onClick={() => { if (abilitySpeciesId === node.speciesId && evolutionStatsSpeciesId === node.speciesId) { setEvolutionStatsSpeciesId(null); } else if (abilitySpeciesId === node.speciesId) { setEvolutionStatsSpeciesId(node.speciesId); } else { setAbilitySpeciesId(node.speciesId); setEvolutionStatsSpeciesId(null); } setOpenAbilityName(null); }} aria-label={'Select ' + node.species.name + ' or show its base stats'}>
                      {evolutionStatsSpeciesId === node.speciesId ? <span className="rr-evolution-stat-back">{[{ label: 'HP', value: node.species.baseStats?.hp ?? 0 }, { label: 'ATK', value: node.species.baseStats?.attack ?? 0 }, { label: 'DEF', value: node.species.baseStats?.defense ?? 0 }, { label: 'SP. ATK', value: node.species.baseStats?.specialAttack ?? 0 }, { label: 'SP. DEF', value: node.species.baseStats?.specialDefense ?? 0 }, { label: 'SPEED', value: node.species.baseStats?.speed ?? 0 }].map((stat) => <span key={stat.label}><small>{stat.label}</small><b className={(stat.value < 60 ? 'is-poor' : stat.value < 100 ? 'is-average' : 'is-good')}>{stat.value}</b></span>)}<strong>BST {Object.values(node.species.baseStats ?? {}).reduce((sum, value) => sum + (typeof value === 'number' ? value : 0), 0)}</strong></span> : <><SpeciesSprite speciesId={node.species.id} name={node.species.name} size="small"/><strong>{node.species.name}</strong>{node.requirement && <span>{node.requirement}</span>}</>}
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
            {entry ? <><span className={'rr-encounter-current-status' + (entry.dead ? ' is-dead' : '')}>{entry.dead ? 'Dead' : entry.status === 'caught' ? 'Caught' : 'Failed'}</span>{entry.status === 'caught' && <button type="button" onClick={() => toggleDead(selectedSpeciesId)}>{entry.dead ? 'Undo death' : 'Mark dead'}</button>}<button type="button" className="is-secondary" onClick={() => { clearEntry(selectedSpeciesId); setSelectedSpeciesId(null); setSelectedRouteId(null); }}>Undo encounter status</button></> : <><button type="button" onClick={() => updateStatus(selectedSpeciesId, activeRouteId, 'caught')}>✓ Caught</button><button type="button" className="is-secondary" onClick={() => updateStatus(selectedSpeciesId, activeRouteId, 'failed')}>✕ Failed</button></>}
          </div>
        </section>
      </div>;
    })()}
    <p className="rr-nuzlocke-footnote">Encounter options are generated from the uploaded randomized run. Marking an encounter never changes or writes to your save file.</p>
  </div>;
}