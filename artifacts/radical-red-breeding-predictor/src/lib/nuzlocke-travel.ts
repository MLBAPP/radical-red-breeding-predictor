export type TravelAccess = {
  cut: boolean; surf: boolean; strength: boolean; rockSmash: boolean;
  silphScope: boolean; pokeFlute: boolean; saffronGate: boolean;
  allBadges: boolean; championDefeated: boolean; postgame: boolean;
  oldRod: boolean; goodRod: boolean; superRod: boolean;
};

export const DEFAULT_TRAVEL_ACCESS: TravelAccess = {
  cut: false, surf: false, strength: false, rockSmash: false,
  silphScope: false, pokeFlute: false, saffronGate: false,
  allBadges: false, championDefeated: false, postgame: false,
  oldRod: false, goodRod: false, superRod: false,
};

export type TravelNode = { id: string; label: string; areaNames?: string[] };
export type TravelAreaRef = { id: number; name: string };
export type TravelDirectionCandidate = { direction: string; nodeId: string; areaId: number; areaName: string };

export const TRAVEL_NODES: TravelNode[] = [
  { id: 'pallet-town', label: 'Pallet Town', areaNames: ['Pallet Town (Fishing / Surfing)'] },
  { id: 'route-1', label: 'Route 1', areaNames: ['Route 1'] },
  { id: 'viridian-city', label: 'Viridian City', areaNames: ['Viridian City'] },
  { id: 'route-22', label: 'Route 22', areaNames: ['Route 22'] },
  { id: 'route-2-west', label: 'Route 2 (West)', areaNames: ['Route 2'] },
  { id: 'route-2-east', label: 'Route 2 (East)' },
  { id: 'viridian-forest', label: 'Viridian Forest', areaNames: ['Viridian Forest'] },
  { id: 'viridian-forest-heart', label: 'Viridian Forest Heart', areaNames: ['Viridian Forest Heart'] },
  { id: 'pewter-city', label: 'Pewter City', areaNames: ['Pewter City'] },
  { id: 'route-3', label: 'Route 3', areaNames: ['Route 3'] },
  { id: 'mt-moon-1f', label: 'Mt. Moon 1F', areaNames: ['Mt. Moon 1F'] },
  { id: 'mt-moon-b1f', label: 'Mt. Moon B1F', areaNames: ['Mt. Moon B1F'] },
  { id: 'mt-moon-b2f', label: 'Mt. Moon B2F', areaNames: ['Mt. Moon B2F'] },
  { id: 'route-4', label: 'Route 4', areaNames: ['Route 4'] },
  { id: 'cerulean-city', label: 'Cerulean City', areaNames: ['Cerulean City'] },
  { id: 'route-24', label: 'Route 24', areaNames: ['Route 24'] },
  { id: 'route-25', label: 'Route 25', areaNames: ['Route 25'] },
  { id: 'route-5', label: 'Route 5', areaNames: ['Route 5'] },
  { id: 'route-6', label: 'Route 6', areaNames: ['Route 6'] },
  { id: 'vermilion-city', label: 'Vermilion City', areaNames: ['Vermilion City'] },
  { id: 'ss-anne-port', label: 'S.S. Anne Port', areaNames: ['S.S. Anne Port'] },
  { id: 'route-11', label: 'Route 11', areaNames: ['Route 11'] },
  { id: 'diglett-cave-1f', label: "Diglett's Cave 1F", areaNames: ["Diglett's Cave 1F"] },
  { id: 'diglett-cave-b1f', label: "Diglett's Cave B1F", areaNames: ["Diglett's Cave B1F"] },
  { id: 'route-9', label: 'Route 9', areaNames: ['Route 9'] },
  { id: 'route-10', label: 'Route 10', areaNames: ['Route 10'] },
  { id: 'rock-tunnel-1f', label: 'Rock Tunnel 1F', areaNames: ['Rock Tunnel 1F'] },
  { id: 'rock-tunnel-b1f', label: 'Rock Tunnel B1F', areaNames: ['Rock Tunnel B1F'] },
  { id: 'rock-tunnel-secret', label: "Rock Tunnel Magearna's Chamber", areaNames: ["Rock Tunnel Magearna's Chamber"] },
  { id: 'lavender-town', label: 'Lavender Town' },
  { id: 'pokemon-tower-3f', label: 'Pokémon Tower 3F', areaNames: ['Pokemon Tower 3F'] },
  { id: 'pokemon-tower-4f', label: 'Pokémon Tower 4F', areaNames: ['Pokemon Tower 4F'] },
  { id: 'pokemon-tower-5f', label: 'Pokémon Tower 5F', areaNames: ['Pokemon Tower 5F'] },
  { id: 'pokemon-tower-6f', label: 'Pokémon Tower 6F', areaNames: ['Pokemon Tower 6F'] },
  { id: 'pokemon-tower-7f', label: 'Pokémon Tower 7F', areaNames: ['Pokemon Tower 7F'] },
  { id: 'pokemon-tower-8f', label: 'Pokémon Tower 8F', areaNames: ['Pokemon Tower 8F'] },
  { id: 'pokemon-tower-9f', label: 'Pokémon Tower 9F', areaNames: ['Pokemon Tower 9F'] },
  { id: 'route-8', label: 'Route 8', areaNames: ['Route 8'] },
  { id: 'route-7', label: 'Route 7', areaNames: ['Route 7'] },
  { id: 'celadon-city', label: 'Celadon City', areaNames: ['Celadon City'] },
  { id: 'saffron-city', label: 'Saffron City' },
  { id: 'route-16', label: 'Route 16', areaNames: ['Route 16'] },
  { id: 'route-17', label: 'Route 17', areaNames: ['Route 17'] },
  { id: 'route-18', label: 'Route 18', areaNames: ['Route 18'] },
  { id: 'route-12', label: 'Route 12', areaNames: ['Route 12'] },
  { id: 'route-13', label: 'Route 13', areaNames: ['Route 13'] },
  { id: 'route-14', label: 'Route 14', areaNames: ['Route 14'] },
  { id: 'route-15', label: 'Route 15', areaNames: ['Route 15'] },
  { id: 'safari-zone-1', label: 'Safari Zone Area 1', areaNames: ['Safari Zone Area 1'] },
  { id: 'safari-zone-2', label: 'Safari Zone Area 2', areaNames: ['Safari Zone Area 2'] },
  { id: 'safari-zone-3', label: 'Safari Zone Area 3', areaNames: ['Safari Zone Area 3'] },
  { id: 'safari-zone-4', label: 'Safari Zone Area 4', areaNames: ['Safari Zone Area 4'] },
  { id: 'safari-moltres-den', label: "Safari Zone Moltres' Den", areaNames: ["Safari Zone Moltres' Den"] },
  { id: 'fuchsia-city', label: 'Fuchsia City' },
  { id: 'route-19', label: 'Route 19', areaNames: ['Route 19'] },
  { id: 'route-20', label: 'Route 20', areaNames: ['Route 20'] },
  { id: 'seafoam-b1f', label: 'Seafoam Islands B1F', areaNames: ['Seafoam Islands B1F'] },
  { id: 'seafoam-b2f', label: 'Seafoam Islands B2F', areaNames: ['Seafoam Islands B2F'] },
  { id: 'seafoam-b3f', label: 'Seafoam Islands B3F', areaNames: ['Seafoam Islands B3F'] },
  { id: 'seafoam-b4f', label: 'Seafoam Islands B4F', areaNames: ['Seafoam Islands B4F'] },
  { id: 'seafoam-b5f', label: 'Seafoam Islands B5F' },
  { id: 'cinnabar-island', label: 'Cinnabar Island', areaNames: ['Cinnabar Island'] },
  { id: 'pokemon-mansion-1f', label: 'Pokémon Mansion 1F', areaNames: ['Pokemon Mansion 1F'] },
  { id: 'pokemon-mansion-2f', label: 'Pokémon Mansion 2F', areaNames: ['Pokemon Mansion 2F'] },
  { id: 'pokemon-mansion-3f', label: 'Pokémon Mansion 3F', areaNames: ['Pokemon Mansion 3F'] },
  { id: 'pokemon-mansion-4f', label: 'Pokémon Mansion 4F', areaNames: ['Pokemon Mansion 4F'] },
  { id: 'pokemon-mansion-b1f', label: 'Pokémon Mansion B1F', areaNames: ['Pokemon Mansion B1F'] },
  { id: 'mansion-gouging-room', label: "Gouging Fire's Room", areaNames: ["Pokemon Mansion Gouging Fire's Room"] },
  { id: 'power-plant', label: 'Power Plant', areaNames: ['Power Plant'] },
  { id: 'route-23', label: 'Route 23', areaNames: ['Route 23'] },
  { id: 'victory-road-1f', label: 'Victory Road 1F', areaNames: ['Victory Road 1F'] },
  { id: 'victory-road-2f', label: 'Victory Road 2F', areaNames: ['Victory Road 2F'] },
  { id: 'victory-road-3f', label: 'Victory Road 3F', areaNames: ['Victory Road 3F'] },
  { id: 'cerulean-cave-1f', label: 'Cerulean Cave 1F', areaNames: ['Cerulean Cave 1F'] },
  { id: 'cerulean-cave-2f', label: 'Cerulean Cave 2F', areaNames: ['Cerulean Cave 2F'] },
  { id: 'cerulean-cave-b1f', label: 'Cerulean Cave B1F', areaNames: ['Cerulean Cave B1F'] },
  { id: 'route-21-north', label: 'Route 21 North', areaNames: ['Route 21 North'] },
  { id: 'route-21-south', label: 'Route 21 South', areaNames: ['Route 21 South'] },
  { id: 'one-island', label: 'One Island' },
  { id: 'treasure-beach', label: 'Treasure Beach', areaNames: ['Treasure Beach'] },
  { id: 'kindle-road', label: 'Kindle Road', areaNames: ['Kindle Road'] },
  { id: 'mt-ember-exterior', label: 'Mt Ember Exterior', areaNames: ['Mt Ember Exterior'] },
  { id: 'mt-ember-interior', label: 'Mt Ember Interior', areaNames: ['Mt Ember Interior'] },
  { id: 'mt-ember-summit', label: 'Mt Ember Summit' },
  { id: 'two-island', label: 'Two Island' },
  { id: 'cape-brink', label: 'Cape Brink', areaNames: ['Cape Brink'] },
  { id: 'three-isle-port', label: 'Three Isle Port', areaNames: ['Three Isle Port'] },
  { id: 'bond-bridge', label: 'Bond Bridge', areaNames: ['Bond Bridge'] },
  { id: 'berry-forest', label: 'Berry Forest', areaNames: ['Berry Forest'] },
];

type Requirement = keyof TravelAccess;
type Edge = { from: string; to: string; direction: string; requires?: Requirement[] };
const edges: Edge[] = [];
function connect(from: string, to: string, fromDirection: string, toDirection: string, requires: Requirement[] = []) {
  edges.push({ from, to, direction: fromDirection, requires });
  edges.push({ from: to, to: from, direction: toDirection, requires });
}

connect('pallet-town', 'route-1', 'North', 'South');
connect('pallet-town', 'route-21-north', 'South · Surf', 'North · Surf', ['surf']);
connect('route-1', 'viridian-city', 'North', 'South');
connect('viridian-city', 'route-22', 'West', 'East');
connect('viridian-city', 'route-2-west', 'North', 'South');
connect('route-2-west', 'viridian-forest', 'East', 'West');
connect('route-2-west', 'route-2-east', 'East · Cut path', 'West · Cut path', ['cut']);
connect('route-2-east', 'diglett-cave-1f', 'Cave · North entrance', 'Cave · Route 2 exit');
connect('diglett-cave-1f', 'diglett-cave-b1f', 'Down', 'Up');
connect('diglett-cave-b1f', 'route-11', 'South · Cave exit', 'Cave · Diglett Cave entrance');
connect('viridian-forest', 'pewter-city', 'North', 'South');
connect('viridian-forest', 'viridian-forest-heart', 'East · Rock Smash', 'West · Rock Smash', ['rockSmash']);
connect('pewter-city', 'route-3', 'East', 'West');
connect('route-3', 'mt-moon-1f', 'East', 'West');
connect('mt-moon-1f', 'mt-moon-b1f', 'Down', 'Up');
connect('mt-moon-b1f', 'mt-moon-b2f', 'Down', 'Up');
connect('mt-moon-b2f', 'route-4', 'East', 'West');
connect('route-4', 'cerulean-city', 'East', 'West');
connect('cerulean-city', 'route-24', 'North', 'South');
connect('route-24', 'route-25', 'North', 'South');
connect('cerulean-city', 'route-5', 'South', 'North');
connect('route-5', 'route-6', 'South · Underground Path', 'North · Underground Path');
connect('route-6', 'vermilion-city', 'South', 'North');
connect('vermilion-city', 'ss-anne-port', 'West · Ship', 'East · Harbor');
connect('vermilion-city', 'route-11', 'East', 'West');
connect('route-11', 'route-12', 'North', 'South');
connect('cerulean-city', 'route-9', 'East · Cut path', 'West · Cut path', ['cut']);
connect('route-9', 'route-10', 'East', 'West');
connect('route-10', 'rock-tunnel-1f', 'East · Tunnel', 'West · Tunnel');
connect('rock-tunnel-1f', 'rock-tunnel-b1f', 'Down', 'Up');
connect('rock-tunnel-b1f', 'lavender-town', 'South', 'North');
connect('rock-tunnel-b1f', 'rock-tunnel-secret', 'Hidden room · Rock Smash', 'Tunnel · Rock Smash', ['rockSmash']);
connect('route-10', 'power-plant', 'East · Surf', 'West · Surf', ['surf']);
connect('lavender-town', 'pokemon-tower-3f', 'East', 'West');
connect('pokemon-tower-3f', 'pokemon-tower-4f', 'Up · Silph Scope', 'Down · Silph Scope', ['silphScope']);
connect('pokemon-tower-4f', 'pokemon-tower-5f', 'Up', 'Down');
connect('pokemon-tower-5f', 'pokemon-tower-6f', 'Up', 'Down');
connect('pokemon-tower-6f', 'pokemon-tower-7f', 'Up', 'Down');
connect('pokemon-tower-7f', 'pokemon-tower-8f', 'Up', 'Down');
connect('pokemon-tower-8f', 'pokemon-tower-9f', 'Up', 'Down');
connect('lavender-town', 'route-8', 'West', 'East');
connect('route-8', 'saffron-city', 'West · Gate', 'East · Gate', ['saffronGate']);
connect('route-5', 'saffron-city', 'West · Gate', 'East · Gate', ['saffronGate']);
connect('route-6', 'saffron-city', 'West · Gate', 'East · Gate', ['saffronGate']);
connect('route-7', 'saffron-city', 'West · Gate', 'East · Gate', ['saffronGate']);
connect('saffron-city', 'celadon-city', 'West', 'East');
connect('celadon-city', 'route-7', 'East', 'West');
connect('celadon-city', 'route-16', 'West · Poké Flute', 'East · Poké Flute', ['pokeFlute']);
connect('route-16', 'route-17', 'South · Poké Flute', 'North · Poké Flute', ['pokeFlute']);
connect('route-17', 'route-18', 'South', 'North');
connect('route-18', 'fuchsia-city', 'South · Route 18', 'West · Route 18');
connect('route-12', 'lavender-town', 'North · Poké Flute', 'South · Poké Flute', ['pokeFlute']);
connect('route-12', 'route-13', 'South', 'North');
connect('route-13', 'route-14', 'South', 'North');
connect('route-14', 'route-15', 'South', 'North');
connect('route-15', 'fuchsia-city', 'East · Route 15', 'West · Route 15');
connect('fuchsia-city', 'safari-zone-1', 'North · Safari', 'South · Safari');
connect('safari-zone-1', 'safari-zone-2', 'East', 'West');
connect('safari-zone-2', 'safari-zone-3', 'North', 'South');
connect('safari-zone-3', 'safari-zone-4', 'West', 'East');
connect('safari-zone-4', 'safari-moltres-den', 'Hidden path · Postgame', 'Safari · Postgame', ['postgame']);
connect('fuchsia-city', 'route-19', 'South · Surf', 'North · Surf', ['surf']);
connect('route-19', 'route-20', 'South · Surf', 'North · Surf', ['surf']);
connect('route-20', 'seafoam-b1f', 'East · Surf', 'West · Surf', ['surf']);
connect('seafoam-b1f', 'seafoam-b2f', 'Down · Strength', 'Up · Strength', ['strength']);
connect('seafoam-b2f', 'seafoam-b3f', 'Down · Strength', 'Up · Strength', ['strength']);
connect('seafoam-b3f', 'seafoam-b4f', 'Down · Strength', 'Up · Strength', ['strength']);
connect('seafoam-b4f', 'seafoam-b5f', 'Down · Strength', 'Up · Strength', ['strength']);
connect('seafoam-b4f', 'cinnabar-island', 'South · Surf', 'North · Surf', ['surf']);
connect('route-20', 'cinnabar-island', 'South · Surf', 'North · Surf', ['surf']);
connect('cinnabar-island', 'pokemon-mansion-1f', 'East', 'West');
connect('pokemon-mansion-1f', 'pokemon-mansion-2f', 'Up', 'Down');
connect('pokemon-mansion-2f', 'pokemon-mansion-3f', 'Up', 'Down');
connect('pokemon-mansion-3f', 'pokemon-mansion-4f', 'Up', 'Down');
connect('pokemon-mansion-4f', 'pokemon-mansion-b1f', 'Down', 'Up');
connect('pokemon-mansion-b1f', 'mansion-gouging-room', 'Hidden room · Postgame', 'Mansion · Postgame', ['postgame']);
connect('route-22', 'route-23', 'North · 8 badges', 'South · 8 badges', ['allBadges']);
connect('route-23', 'victory-road-1f', 'North', 'South', ['allBadges']);
connect('victory-road-1f', 'victory-road-2f', 'Up', 'Down');
connect('victory-road-2f', 'victory-road-3f', 'Up', 'Down');
connect('cerulean-city', 'cerulean-cave-1f', 'Cave · Champion + Surf', 'Cave · Champion + Surf', ['championDefeated', 'surf']);
connect('cerulean-cave-1f', 'cerulean-cave-2f', 'Down', 'Up');
connect('cerulean-cave-2f', 'cerulean-cave-b1f', 'Down', 'Up');
connect('route-21-north', 'route-21-south', 'South · Surf', 'North · Surf', ['surf']);
connect('route-21-south', 'cinnabar-island', 'South · Surf', 'North · Surf', ['surf']);
connect('one-island', 'treasure-beach', 'South', 'North', ['postgame']);
connect('one-island', 'kindle-road', 'East', 'West', ['postgame']);
connect('kindle-road', 'mt-ember-exterior', 'North', 'South', ['postgame']);
connect('mt-ember-exterior', 'mt-ember-interior', 'North · Cave', 'South · Cave', ['postgame']);
connect('mt-ember-interior', 'mt-ember-summit', 'Up', 'Down', ['postgame']);
connect('one-island', 'two-island', 'Ferry · Postgame', 'Ferry · Postgame', ['postgame']);
connect('two-island', 'cape-brink', 'North', 'South', ['postgame']);
connect('two-island', 'three-isle-port', 'Ferry · Postgame', 'Ferry · Postgame', ['postgame']);
connect('three-isle-port', 'bond-bridge', 'North', 'South', ['postgame']);
connect('bond-bridge', 'berry-forest', 'North', 'South', ['postgame']);

const nodeById = new Map(TRAVEL_NODES.map((node) => [node.id, node] as const));
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const areaNodeByName = new Map<string, string>();
for (const node of TRAVEL_NODES) for (const name of node.areaNames ?? []) areaNodeByName.set(normalize(name), node.id);

const extraAreaAliases: Record<string, string> = {
  pallettownoakslab: 'pallet-town',
  pallettown: 'pallet-town',
  route2house: 'route-2-west',
  route4pokecenter: 'route-4',
  route5daycare: 'route-5',
  undergroundpathroute5entrance: 'route-5',
  vermilioncitypokemonfanclub: 'vermilion-city',
  vermilioncitycentralhouse: 'vermilion-city',
  route11gatehouse2f: 'route-11',
  celadoncitymansion1f: 'celadon-city',
  celadoncitymansionroofhouse: 'celadon-city',
  celadoncityrestaurant: 'celadon-city',
  celadoncitygym: 'celadon-city',
  celadoncitygamecornerexchange: 'celadon-city',
  silphco7f: 'saffron-city',
  saffroncityfightingdojo: 'saffron-city',
  saffroncitygianshouse1f: 'saffron-city',
  silphcoragingboltsoffice: 'saffron-city',
  cinnabarislandlabmeetingroom: 'cinnabar-island',
  cinnabarislandlabtestingroom: 'cinnabar-island',
  seafoamislandsb5f: 'seafoam-b5f',
  seafoamislandskyogreschamber: 'seafoam-b5f',
  mtembersummit: 'mt-ember-summit',
  oneislandpokecenter: 'one-island',
  oneisland: 'one-island',
  twoislandhouse: 'two-island',
  twoisland: 'two-island',
  fuchsiacity: 'fuchsia-city',
  saffroncity: 'saffron-city',
  lavendertown: 'lavender-town',
};

export function getTravelNodeIdForAreaName(areaName: string): string | null {
  const key = normalize(areaName);
  return areaNodeByName.get(key) ?? extraAreaAliases[key] ?? null;
}

function edgeIsOpen(edge: Edge, access: TravelAccess) {
  return (edge.requires ?? []).every((requirement) => access[requirement]);
}

/** Finds the first encounter area reachable along each open path from the current map node. */
export function getNextAccessibleEncounterDirections(
  currentNodeId: string,
  access: TravelAccess,
  availableAreas: TravelAreaRef[],
): TravelDirectionCandidate[] {
  const areaByName = new Map(availableAreas.map((area) => [normalize(area.name), area] as const));
  const startEdges = edges.filter((edge) => edge.from === currentNodeId && edgeIsOpen(edge, access));
  const results: TravelDirectionCandidate[] = [];
  for (const firstEdge of startEdges) {
    const queue = [firstEdge.to];
    const visited = new Set<string>([currentNodeId]);
    while (queue.length) {
      const nodeId = queue.shift()!;
      if (visited.has(nodeId)) continue;
      visited.add(nodeId);
      const node = nodeById.get(nodeId);
      if (!node) continue;
      const area = (node.areaNames ?? []).map((name) => areaByName.get(normalize(name))).find(Boolean);
      if (area) {
        results.push({ direction: firstEdge.direction, nodeId, areaId: area.id, areaName: area.name });
        break;
      }
      for (const nextEdge of edges) {
        if (nextEdge.from === nodeId && !visited.has(nextEdge.to) && edgeIsOpen(nextEdge, access)) queue.push(nextEdge.to);
      }
    }
  }
  return results;
}
