import { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Check, ChevronDown, ChevronRight, Circle, Skull, X, Menu } from 'lucide-react';
import { useLoadedSave } from '@/contexts/save-context';
import { buildRunAvailability, encounterSourceRecords, getBestWildExpForRoute, getBestDexNavExpForRoute, getExpectedWildExpForArea, getDexNavExpByLevelForSpecies, getWildEncounterLevelForSpecies, speciesById, type DexNavLevelExp, type BestWildExp, type RunLocation } from '@/lib/run-data';
import { evaluateWildThreat, recommendBestChoice } from '@/lib/nuzlocke-threat-analysis';
import { mapSpeciesFromRandomizerPool, selectRandomizerSpeciesPool, type RandomizerMetadata, type SpeciesPool } from '@/lib/breeding-engine';
import randomizerMetadataData from '@/data/randomizer-metadata.json';
import SpeciesSprite from '@/components/species-sprite';
import { getAbilityPrediction } from '@/lib/ability-randomizer';
import { detectScaledSpeciesState } from '@/lib/scaled-species';
import evolutionData from '@/data/evolutions.json';
import abilityDescriptionsData from '@/data/ability-descriptions.json';
import { getMainStoryTrainerIndex, getTrainerTeamDataCoverage, getMissingPartnerTeamTrainerIds, resolveCampaignOpponentRecords, rr41HardcoreTrainerIndex } from '@/lib/team-check-data';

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
const TRAINER_PROGRESS_EVENT = 'rr-nuzlocke-trainer-progress-updated';
const trainerProgressKey = (saveId: string) => `rr-nuzlocke-trainer-victories-${saveId}`;
const FIELD_MOVE_OPTIONS = ['Cut', 'Surf', 'Rock Smash', 'Strength'] as const;
const FIELD_MOVE_PROGRESS_EVENT = 'rr-nuzlocke-field-moves-updated';
const fieldMoveProgressKey = (saveId: string) => `rr-nuzlocke-field-moves-${saveId}`;
function readFieldMoveProgress(saveId: string): string[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(fieldMoveProgressKey(saveId)) || '[]');
    return Array.isArray(parsed) ? parsed.filter((value): value is string =>
      FIELD_MOVE_OPTIONS.includes(value as typeof FIELD_MOVE_OPTIONS[number]),
    ) : [];
  } catch { return []; }
}
function readTrainerVictories(saveId: string): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(trainerProgressKey(saveId));
    const parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const valid: Record<string, boolean> = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (/^rr41-\d{3}$/.test(id) && value === true) valid[id] = true;
    }
    return valid;
  } catch { return {}; }
}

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
        })).sort((a, b) => {
          const rodOrder = (method: string) => method === 'Fishing · Old Rod' ? 0 : method === 'Fishing · Good Rod' ? 1 : method === 'Fishing · Super Rod' ? 2 : 3;
          const priority = rodOrder(a.method) - rodOrder(b.method);
          return priority || a.label.localeCompare(b.label);
        }),
      };
    })
    .sort((a, b) => (order.get(a.name) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.name) ?? Number.MAX_SAFE_INTEGER) || a.id - b.id)
    .map((route, index) => ({ ...route, order: index + 1 }));
}

export default function NuzlockePage() {
  const { save } = useLoadedSave();
  const saveId = save?.uploadId ?? (save ? `legacy-${save.fileName}-${save.size}-${save.analysis.trainerId}` : 'no-active-save');
  const [log, setLog] = useState<Log>(() => readLog(saveId));
  const [trainerVictories, setTrainerVictories] = useState<Record<string, boolean>>(() => readTrainerVictories(saveId));
  const [availableFieldMoves, setAvailableFieldMoves] = useState<string[]>(() => readFieldMoveProgress(saveId));
  const [trainerProgressOpen, setTrainerProgressOpen] = useState(false);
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
  const [trackerMenuOpen, setTrackerMenuOpen] = useState(false);
  const [dexNavFarmEnabled, setDexNavFarmEnabled] = useState(false);
  // Keep route threat calculations stable when a capture only changes the team for later routes.
  const threatResultCache = useRef(new Map<string, ReturnType<typeof evaluateWildThreat>[]>());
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
  // Compare the three randomized Oak's Lab starters against every wild encounter
  // available through Viridian Forest, rather than judging the starter on Route 1 alone.
  const earlyStarterRecommendation = useMemo(() => {
    if (!save || !activePool) return null;
    const starters = routes.find((route) => route.name === "Pallet Town Oak's Lab")?.otherSpecies
      .map((species) => ({ species, level: 16 })) ?? [];
    if (starters.length !== 3) return null;
    const viridianForestOrder = PROGRESSION_ORDER.indexOf('Viridian Forest');
    const earlyRoutes = routes.filter((route) =>
      route.name !== "Pallet Town Oak's Lab" &&
      PROGRESSION_ORDER.indexOf(route.name) >= 0 &&
      PROGRESSION_ORDER.indexOf(route.name) <= viridianForestOrder
    );
    const results: ReturnType<typeof evaluateWildThreat>[] = [];
    for (const route of earlyRoutes) {
      const groups: Array<{ time: 'Day' | 'Night' | 'Other'; method?: string; species: typeof route.daySpecies }> = [
        { time: 'Day', species: route.daySpecies },
        { time: 'Night', species: route.nightSpecies },
        ...(route.methodGroups ?? []).map((group) => ({ time: 'Other' as const, method: group.method, species: group.species })),
        { time: 'Other', species: route.otherSpecies },
      ];
      for (const group of groups) {
        for (const wild of group.species) {
          const level = getWildEncounterLevelForSpecies(
            route.name, group.time, save.analysis.trainerId, activePool, wild.id, group.method, route.id,
          );
          if (level) results.push(evaluateWildThreat(wild, level, starters, save, false));
        }
      }
    }
    return results.length ? recommendBestChoice(results, starters) : null;
  }, [routes, save, activePool]);
  // Compact early-game comparison: weighted EXP per encounter for one participating Pokémon.
  const earlyExpRecommendation = useMemo(() => {
    if (!save || !activePool) return null;
    const earlyNames = new Set(['Route 1', 'Route 21 North', 'Route 2', 'Route 22', 'Viridian City', 'Viridian Forest', 'Pallet Town (Fishing / Surfing)']);
    const options: Array<{ name: string; method: string; exp: number; targetSpeciesId: number | null; targetLevel: number | null; dexNavLevels: DexNavLevelExp[] }> = [];
    for (const route of routes) {
      if (!earlyNames.has(route.name)) continue;
      const candidates: Array<{ method: string; time: 'Day' | 'Night' | 'Other'; methodFilter?: string; exp: number | null }> = [];
      const time = deviceEncounterTime;
      if ((time === 'Day' ? route.daySpecies : route.nightSpecies).length) candidates.push({ method: time, time, exp: getExpectedWildExpForArea(route.id, time, save.analysis.trainerId, activePool, undefined, dexNavFarmEnabled, 0) });
      for (const group of route.methodGroups ?? []) {
        // Before the Vermilion/Fuchsia rod upgrades, only Old Rod fishing is
        // available. Surfing is also unavailable during the early level-16 grind.
        const isEarlyFishing = group.method === 'Fishing · Old Rod';
        const isUnavailableFishing = group.method.startsWith('Fishing · ') && !isEarlyFishing;
        if (isUnavailableFishing || group.method === 'Surfing') continue;
        candidates.push({ method: group.label, time: 'Other', methodFilter: group.method, exp: getExpectedWildExpForArea(route.id, 'Other', save.analysis.trainerId, activePool, group.method, dexNavFarmEnabled, 0) });
      }
      const valid = candidates.filter((candidate): candidate is typeof candidate & { exp: number } => candidate.exp !== null);
      if (valid.length) {
        const ranked: Array<typeof valid[number] & { target: BestWildExp }> = valid.flatMap((candidate) => {
          const speciesIds = candidate.time === 'Day'
            ? route.daySpecies.map((species) => species.id)
            : candidate.time === 'Night'
              ? route.nightSpecies.map((species) => species.id)
              : (route.methodGroups ?? []).find((group) => group.method === candidate.methodFilter)?.species.map((species) => species.id) ?? [];
          const targets = dexNavFarmEnabled
            ? getBestDexNavExpForRoute(route.name, candidate.time, save.analysis.trainerId, activePool, speciesIds, candidate.methodFilter, 0, new Set(), route.id)
            : getBestWildExpForRoute(route.name, candidate.time, save.analysis.trainerId, activePool, candidate.methodFilter, new Set(), route.id);
          const target = [...targets.values()][0];
          return target ? [{ ...candidate, target }] : [];
        });
        // Only show a farming recommendation when its exact randomized target
        // can be resolved. Never render a location/method without a Pokémon to attack.
        const best = ranked.sort((a, b) => b.exp - a.exp)[0];
        if (best) {
          options.push({ name: route.name, method: best.method, exp: best.exp, targetSpeciesId: best.target.speciesId, targetLevel: best.target.level, dexNavLevels: dexNavFarmEnabled ? getDexNavExpByLevelForSpecies(route.id, best.time, save.analysis.trainerId, activePool, best.target.speciesId, best.methodFilter, 0) : [] });
        }
      }
    }
    return options.sort((a, b) => b.exp - a.exp)[0] ?? null;
  }, [routes, save, activePool, dexNavFarmEnabled, deviceEncounterTime]);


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
    setTrainerVictories(readTrainerVictories(saveId));
    setAvailableFieldMoves(readFieldMoveProgress(saveId));
    setTrainerProgressOpen(false);
    setExpanded({});
    setCollapsing([]);
    setSelectedSpeciesId(null);
    setSelectedRouteId(null);
  }, [saveId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(trainerProgressKey(saveId), JSON.stringify(trainerVictories));
      window.dispatchEvent(new Event(TRAINER_PROGRESS_EVENT));
    } catch { /* session state remains active */ }
  }, [trainerVictories, saveId]);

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
      setTrainerVictories({});
      setAvailableFieldMoves([]);
      try {
        window.localStorage.removeItem(trainerProgressKey(saveId));
        window.localStorage.removeItem(fieldMoveProgressKey(saveId));
      } catch { /* ignore storage failures */ }
      setExpanded({});
      setCollapsing([]);
      setSelectedSpeciesId(null);
      setAbilitySpeciesId(null);
      setSelectedRouteId(null);
    };
    window.addEventListener(RESET_EVENT, reset);
    return () => window.removeEventListener(RESET_EVENT, reset);
  }, [saveId]);

  const caught = Object.values(log).filter((entry) => entry.status === 'caught').length;
  const failed = Object.values(log).filter((entry) => entry.status === 'failed').length;
  const dead = Object.values(log).filter((entry) => entry.status === 'caught' && entry.dead).length;
  const teamCheckRoster = Object.values(log)
    .filter((entry) => entry.status === 'caught')
    .map((entry) => ({ ...entry, species: speciesById.get(entry.speciesId) }))
    .filter((entry): entry is typeof entry & { species: NonNullable<typeof entry.species> } => Boolean(entry.species))
    .sort((a, b) => a.species.name.localeCompare(b.species.name));
  const livingTeamCheckRoster = teamCheckRoster.filter((entry) => !entry.dead);
  const reachedLocations = routes.filter((route) => Object.values(log).some((entry) => entry.routeId === route.id)).map((route) => route.name);
  const locationKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  const reachedTrainerLocations = new Set(reachedLocations.map(locationKey));
  const trainerRecords = rr41HardcoreTrainerIndex.trainers.filter((trainer) => trainer.order <= 115 && trainer.id !== 'rr41-044')
    .filter((trainer) => [...reachedTrainerLocations].some((reached) => {
      const trainerKey = locationKey(trainer.location);
      if (reached === trainerKey) return true;
      if (/^route\s+\d+/i.test(trainer.location)) return false;
      return reached.startsWith(trainerKey) || trainerKey.startsWith(reached);
    }))
    .sort((a, b) => a.order - b.order);
  const trainerGroups = [...new Set(trainerRecords.map((trainer) => trainer.location))]
    .map((location) => ({
      location,
      trainers: trainerRecords.filter((trainer) => trainer.location === location),
    }));
  const toggleTrainerVictory = (trainerId: string, checked: boolean) => setTrainerVictories((current) => {
    const next = { ...current };
    if (checked) next[trainerId] = true; else delete next[trainerId];
    return next;
  });
  const toggleFieldMove = (move: string, checked: boolean) => setAvailableFieldMoves((current) => {
    const next = checked ? [...new Set([...current, move])] : current.filter((entry) => entry !== move);
    try {
      window.localStorage.setItem(fieldMoveProgressKey(saveId), JSON.stringify(next));
      window.dispatchEvent(new Event(FIELD_MOVE_PROGRESS_EVENT));
    } catch { /* session state remains active */ }
    return next;
  });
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
    // The encounter popup can only be opened from an expanded location.
    // Do not rewrite the expanded-state map here: that needlessly re-renders
    // the full encounter grid behind the popup after every capture.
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

  const allExpanded = routes.length > 0 && routes.every((route) => expanded[route.id] === true);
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
        {detectedStarterRegion && <span
          className="rr-detected-region-tag"
          aria-label={`Detected starter region: ${STARTER_REGIONS.find((region) => region.id === detectedStarterRegion)?.label ?? detectedStarterRegion}`}
          style={{display:'inline-flex',alignItems:'center',marginTop:6,padding:'4px 9px',border:'1px solid var(--rr-border, #444)',borderRadius:999,fontSize:12,fontWeight:600,color:'var(--rr-muted, inherit)',background:'var(--rr-panel, rgba(127,127,127,.08))'}}
        >Region detected: {STARTER_REGIONS.find((region) => region.id === detectedStarterRegion)?.label ?? detectedStarterRegion}</span>}
      </div>
    </header>
    <div className="rr-early-exp-hint" title="Ranks available early-game methods by EXP yield for one participating Pokémon; it does not score safety or EXP per minute."><div className="rr-early-exp-heading"><span>EXP farm</span><label className="rr-dexnav-toggle" title="Shows the exact EXP yield for each normal DexNav level and its 4% +10-level bonus. Chain bonuses are not included."><input type="checkbox" checked={dexNavFarmEnabled} onChange={(event) => setDexNavFarmEnabled(event.target.checked)}/> DexNav</label></div>{earlyExpRecommendation ? <><strong>{earlyExpRecommendation.name}</strong><small>{earlyExpRecommendation.method}{!dexNavFarmEnabled ? ` · ~${Math.round(earlyExpRecommendation.exp)} EXP / encounter` : ""}</small>{earlyExpRecommendation.targetSpeciesId != null && speciesById.get(earlyExpRecommendation.targetSpeciesId) && <div className="rr-early-exp-target" style={{display:"flex",alignItems:"center",gap:"9px",rowGap:"6px",flexWrap:"wrap",marginTop:"7px"}}><span>Target</span><SpeciesSprite speciesId={earlyExpRecommendation.targetSpeciesId} name={speciesById.get(earlyExpRecommendation.targetSpeciesId)!.name} size="small"/><strong>{speciesById.get(earlyExpRecommendation.targetSpeciesId)!.name}</strong>{earlyExpRecommendation.targetLevel != null && <small style={{marginLeft:"3px"}}>{dexNavFarmEnabled ? "Rare max Lv." : "Up to Lv."} {earlyExpRecommendation.targetLevel}</small>}</div>}{dexNavFarmEnabled && earlyExpRecommendation.dexNavLevels.length > 0 && <div className="rr-dexnav-exp-list" aria-label="DexNav EXP by encounter level" style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:"6px",marginTop:"9px"}}>{earlyExpRecommendation.dexNavLevels.map((row) => <span key={`${row.level}-${row.isRareBonus ? "rare" : "normal"}`} style={{display:"flex",alignItems:"center",justifyContent:"center",minWidth:0,width:"100%",boxSizing:"border-box",fontSize:"11px",lineHeight:1.25,textAlign:"center",padding:"7px 4px",borderRadius:"7px",background:row.isRareBonus ? "rgba(139,92,246,.12)" : "var(--rr-panel,rgba(127,127,127,.08))",border:"1px solid var(--rr-border,rgba(127,127,127,.2))"}}>Lv. {row.level} · {row.exp} EXP{row.isRareBonus ? " · 4% bonus" : ""}</span>)}</div>}</> : <small>No verified early-game EXP recommendation is available for the current save.</small>}</div>
    <div className="rr-nuzlocke-toolbar">
      <div className="rr-tracker-menu-wrap">
        <button type="button" className="rr-tracker-menu-button" aria-label="Open tracker menu" aria-expanded={trackerMenuOpen} onClick={() => setTrackerMenuOpen((open) => !open)}><Menu size={21}/></button>
        {trackerMenuOpen && <div className="rr-tracker-menu" role="menu">
          <button type="button" role="menuitem" onClick={() => { toggleAll(); setTrackerMenuOpen(false); }}>{allExpanded ? 'Collapse all locations' : 'Expand all locations'}</button>
        </div>}
      </div>
    </div>
    <section className="rr-team-check-roster" aria-labelledby="rr-trainer-progress-title" style={{margin:"14px 0",padding:"12px 14px",border:"1px solid var(--rr-border, #444)",borderRadius:"14px",background:"var(--rr-panel, rgba(127,127,127,.06))"}}>
      <button type="button" onClick={() => setTrainerProgressOpen((open) => !open)} aria-expanded={trainerProgressOpen} style={{width:"100%",display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,padding:0,border:0,background:"transparent",color:"inherit",textAlign:"left",cursor:"pointer"}}>
        <span><strong id="rr-trainer-progress-title">Trainer progress</strong><small style={{display:"block",opacity:.7,marginTop:3}}>Optional · {Object.values(trainerVictories).filter(Boolean).length} victories recorded</small></span>
        {trainerProgressOpen ? <ChevronDown size={18}/> : <ChevronRight size={18}/>}
      </button>
      {trainerProgressOpen && <div style={{marginTop:12}}>
        <div style={{margin:"10px 0 14px",padding:"9px 10px",border:"1px solid var(--rr-border, rgba(127,127,127,.22))",borderRadius:9}}>
          <strong style={{fontSize:12}}>Field moves unlocked</strong>
          <p style={{fontSize:11,opacity:.7,margin:"3px 0 6px"}}>Check these when you obtain the HM/field move. They unlock pickups that require that move.</p>
          <div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:"2px 12px"}}>
            {FIELD_MOVE_OPTIONS.map((move) => <label key={move} style={{display:"flex",alignItems:"center",gap:7,padding:"4px 0",fontSize:12}}>
              <input type="checkbox" checked={availableFieldMoves.includes(move)} onChange={(event) => toggleFieldMove(move,event.target.checked)}/>
              <span>{move}</span>
            </label>)}
          </div>
        </div>
        <div aria-label="Trainer victories" style={{maxHeight:"min(62vh, 560px)",minHeight:320,overflowY:"auto",overscrollBehaviorY:"contain",paddingRight:6,scrollbarGutter:"stable"}}>
          {trainerGroups.length ? trainerGroups.map((group) => <div key={group.location} style={{marginTop:10}}>
            <strong style={{display:"block",fontSize:12,opacity:.78,paddingBottom:4,position:"sticky",top:0,background:"var(--rr-panel, #111827)",zIndex:1}}>{group.location}</strong>
            {group.trainers.map((trainer) => <label key={trainer.id} style={{display:"flex",alignItems:"center",gap:9,padding:"9px 2px",borderTop:"1px solid var(--rr-border, rgba(127,127,127,.16))",fontSize:13}}>
              <input type="checkbox" checked={Boolean(trainerVictories[trainer.id])} onChange={(event) => toggleTrainerVictory(trainer.id,event.target.checked)}/>
              <span style={{flex:1}}>{trainer.name}{trainer.optional ? <small style={{opacity:.65,fontSize:11}}> · Optional</small> : null}</span>
            </label>)}
          </div>) : <small style={{opacity:.7}}>Record an encounter at a location to show its trainers here.</small>}
        </div>
      </div>}
    </section>
    <section className="rr-team-check-roster" aria-labelledby="rr-team-check-title" style={{margin:"14px 0",padding:"14px",border:"1px solid var(--rr-border, #444)",borderRadius:"14px",background:"var(--rr-panel, rgba(127,127,127,.06))"}}>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:"12px",flexWrap:"wrap"}}>
        <h2 id="rr-team-check-title" style={{margin:0}}>Team Check</h2>
        <a className="rr-team-run-button" href="/team-check" style={{width:"auto",margin:0,padding:"9px 14px",textDecoration:"none"}}>Send team to Team Check</a>
      </div>
      <div style={{display:"flex",gap:"7px",flexWrap:"wrap",marginTop:"12px"}}>
        {livingTeamCheckRoster.map((entry) => <span key={entry.routeId} title={entry.species.name} style={{display:"inline-flex",alignItems:"center",gap:"5px",padding:"5px 8px",border:"1px solid var(--rr-border, #555)",borderRadius:"10px",fontSize:"11px"}}><SpeciesSprite speciesId={entry.species.id} name={entry.species.name} size="small"/><strong>{entry.species.name}</strong></span>)}
        {livingTeamCheckRoster.length === 0 && <span style={{fontSize:"12px",opacity:.7}}>No living captured Pokémon.</span>}
      </div>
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
    ) : routes.map((route) => {      const isExpanded = expanded[route.id] === true;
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
            const threatRosterKey = teamBeforeRoute.map((member) => member.species.id + ':' + member.level).join(',');
            const threatCacheKey = [saveId, route.id, activeTab, methodFilter ?? '', threatRosterKey].join('|');
            let threatResults: ReturnType<typeof evaluateWildThreat>[] = [];
            if (isWildTab && save && activePool) {
              const cachedThreats = threatResultCache.current.get(threatCacheKey);
              if (cachedThreats) {
                threatResults = cachedThreats;
              } else {
                const encounterTime = activeTab === 'Day' || activeTab === 'Night' ? activeTab : 'Other';
                threatResults = visibleSpecies.map((wild) => {
                  const wildLevel = getWildEncounterLevelForSpecies(route.name, encounterTime, save.analysis.trainerId, activePool, wild.id, methodFilter, route.id);
                  return wildLevel ? evaluateWildThreat(wild, wildLevel, teamBeforeRoute, save, false) : null;
                }).filter((result): result is NonNullable<typeof result> => result !== null);
                if (threatResultCache.current.size > 300) threatResultCache.current.clear();
                threatResultCache.current.set(threatCacheKey, threatResults);
              }
            }
            const threatBySpecies = new Map(threatResults.map((result) => [result.speciesId, result]));
            const redSpeciesIds = new Set(threatResults.filter((result) => result.rating === 'red').map((result) => result.speciesId));
            const viridianForestOrder = PROGRESSION_ORDER.indexOf('Viridian Forest');
            const starterOptions = route.name !== "Pallet Town Oak's Lab" && PROGRESSION_ORDER.indexOf(route.name) >= 0 && PROGRESSION_ORDER.indexOf(route.name) <= viridianForestOrder
              ? (routes.find((candidate) => candidate.name === "Pallet Town Oak's Lab")?.otherSpecies ?? []).map((species) => ({ species, level: 16 }))
              : [];
            const starterGroups: Array<{ time: 'Day' | 'Night' | 'Other'; method?: string; species: typeof route.daySpecies }> = [
              { time: 'Day' as const, species: route.daySpecies },
              { time: 'Night' as const, species: route.nightSpecies },
              ...(route.methodGroups ?? []).map((group) => ({ time: 'Other' as const, method: group.method, species: group.species })),
              { time: 'Other' as const, species: route.otherSpecies },
            ];
            const starterChoiceResults = starterOptions.length && save && activePool
              ? starterGroups.flatMap((group) => group.species.flatMap((wild) => {
                  const wildLevel = getWildEncounterLevelForSpecies(
                    route.name, group.time, save.analysis.trainerId, activePool, wild.id, group.method, route.id,
                  );
                  return wildLevel ? [evaluateWildThreat(wild, wildLevel, starterOptions, save, false)] : [];
                }))
              : [];
            const bestChoice = starterOptions.length && starterChoiceResults.some((result) => result.bestMemberId !== null)
              ? recommendBestChoice(starterChoiceResults, starterOptions)
              : teamBeforeRoute.length && threatResults.some((result) => result.bestMemberId !== null)
                ? recommendBestChoice(threatResults, teamBeforeRoute)
                : null;
            return <div className="rr-route-encounters">
              {route.name === "Pallet Town Oak's Lab" && earlyStarterRecommendation && <div className="rr-starter-overall-choice">
                <strong>BEST OVERALL THROUGH VIRIDIAN FOREST</strong>
                <SpeciesSprite speciesId={earlyStarterRecommendation.species.id} name={earlyStarterRecommendation.species.name} size="small"/>
                <span>{earlyStarterRecommendation.species.name}</span>
              </div>}
              <div className="rr-route-choice-toolbar">
                {bestChoice && <div className="rr-best-choice-row" style={{display:"flex",alignItems:"center",gap:"9px",padding:"8px 11px",marginBottom:"10px",borderRadius:"10px",background:"rgba(139,108,246,0.10)",border:"1px solid rgba(139,108,246,0.28)",flex:"1 1 auto",minWidth:0,flexWrap:"wrap"}}><strong style={{fontSize:"11px",letterSpacing:"0.06em"}}>BEST CHOICE</strong><SpeciesSprite speciesId={bestChoice.species.id} name={bestChoice.species.name} size="small"/><span style={{fontWeight:700,fontSize:"13px"}}>{bestChoice.species.name}</span></div>}
                {availableTabs.length > 1 && <details id={'route-tab-menu-' + route.id} className="rr-route-tab-menu"><summary aria-label="Choose encounter type"><Menu size={17}/></summary><div className="rr-route-tab-menu-list">{availableTabs.map((tab) => <button type="button" key={tab.id} className={activeTab === tab.id ? 'is-active' : ''} onClick={() => { setRouteTimeTabs((current) => ({ ...current, [route.id]: tab.id })); const details = document.getElementById('route-tab-menu-' + route.id); details?.removeAttribute('open'); }}>{tab.label}<span>{tab.species.length}</span></button>)}</div></details>}
              </div>
              <div className="rr-route-grid">{visibleSpecies.map((pokemon, optionIndex) => {
                const threat = threatBySpecies.get(pokemon.id);
                const threatColor = threat?.rating === "green" ? "#22a06b" : threat?.rating === "yellow" ? "#d49a22" : threat?.rating === "red" ? "#d94b4b" : undefined;
                const threatMark = threat?.rating === "green" ? "✓" : threat?.rating === "yellow" ? "!" : threat?.rating === "red" ? "✕" : "";
                return <div className="rr-encounter-tile" key={pokemon.id + '-' + optionIndex} style={threatColor ? {border:"2px solid " + threatColor,borderRadius:"12px"} : undefined}>
                  <button type="button" className="rr-encounter-main" onClick={() => { setSelectedSpeciesId(pokemon.id); setStatsFlipped(false); setEvolutionStatsSpeciesId(null); setAbilitySpeciesId(null); setSelectedRouteId(route.id); }} aria-label={'View ' + pokemon.name + ' details and abilities'}>
                    <span style={{position:"relative",display:"inline-flex",borderRadius:"10px",...(threatColor ? {boxShadow:"0 0 0 2px " + threatColor} : {})}}><SpeciesSprite speciesId={pokemon.id} name={pokemon.name} size="medium"/>{threatMark && <span aria-hidden="true" style={{position:"absolute",right:"-5px",top:"-5px",width:"19px",height:"19px",display:"grid",placeItems:"center",borderRadius:"50%",background:threatColor,color:"#fff",fontSize:"12px",fontWeight:900,border:"2px solid var(--rr-panel, #fff)"}}>{threatMark}</span>}</span>
                    <strong>{pokemon.name}</strong>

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
      return <div className="rr-encounter-modal-backdrop">
        <section className="rr-encounter-modal" role="dialog" aria-modal="true" aria-labelledby="rr-encounter-modal-title" onClick={(event) => event.stopPropagation()}>
          <button type="button" className="rr-encounter-modal-close" aria-label="Close Pokémon details" onClick={() => { setSelectedSpeciesId(null); setSelectedRouteId(null); setAbilitySpeciesId(null); setEvolutionStatsSpeciesId(null); }}><X size={20}/></button>
          <div className="rr-encounter-modal-content">
            <div className="rr-encounter-modal-main">
              <div className="rr-encounter-modal-top">
                <button type="button" className={'rr-encounter-modal-heading rr-nuzlocke-flip-card' + ((abilitySpeciesId === null || abilitySpeciesId === selectedSpecies.id) ? ' is-current' : '') + (statsFlipped ? ' is-stats-side' : '')} onClick={() => { setStatsFlipped((current) => !current); setAbilitySpeciesId(null); setEvolutionStatsSpeciesId(null); setOpenAbilityName(null); }} aria-label={statsFlipped ? 'Show ' + selectedSpecies.name + ' front' : 'Show ' + (abilitySpecies.name) + ' base stats'}>{statsFlipped ? <span className="rr-nuzlocke-stat-back"><span className="rr-nuzlocke-stat-grid">{[{ label: 'HP', value: (abilitySpecies.baseStats?.hp ?? 0) }, { label: 'Attack', value: (abilitySpecies.baseStats?.attack ?? 0) }, { label: 'Defense', value: (abilitySpecies.baseStats?.defense ?? 0) }, { label: 'Special Attack', value: (abilitySpecies.baseStats?.specialAttack ?? 0) }, { label: 'Special Defense', value: (abilitySpecies.baseStats?.specialDefense ?? 0) }, { label: 'Speed', value: (abilitySpecies.baseStats?.speed ?? 0) }].map((stat) => <span className="rr-nuzlocke-stat" key={stat.label}><small>{stat.label}</small><b className={(stat.value < 60 ? 'is-poor' : stat.value < 100 ? 'is-average' : 'is-good')}>{stat.value}</b></span>)}</span><span className="rr-nuzlocke-bst"><small>BST</small><b>{(abilitySpecies.baseStats?.hp ?? 0) + (abilitySpecies.baseStats?.attack ?? 0) + (abilitySpecies.baseStats?.defense ?? 0) + (abilitySpecies.baseStats?.specialAttack ?? 0) + (abilitySpecies.baseStats?.specialDefense ?? 0) + (abilitySpecies.baseStats?.speed ?? 0)}</b></span></span> : <><SpeciesSprite speciesId={selectedSpecies.id} name={selectedSpecies.name} size="large"/><span><h2 id="rr-encounter-modal-title">{selectedSpecies.name}</h2><p>{(selectedSpecies.types ?? []).join(' / ')}</p></span></>}</button>
                {evolutionPath.length > 0 && <div className={'rr-encounter-evolution-path' + (evolutionPath.length > 1 ? ' has-many' : '')} aria-label="Further evolutions">
                  {evolutionPath.map((node, index) => <div className={'rr-encounter-evolution-node node-' + index} key={node.speciesId}>
                    <span className="rr-encounter-evolution-connector" aria-hidden="true"/>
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