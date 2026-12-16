import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(new URL(`./src/data/${name}`, import.meta.url), 'utf8'));
const metadata = read('randomizer-metadata.json');
const species = read('species.json');
const shards = read('mansion-shards.json');
const pool = metadata.RANDOMIZER_SPECIES_POOLS.pool_1032;
const trainerId = 3680165854;
const byId = new Map(species.map((entry) => [entry.id, entry.name]));
assert.equal(pool.count, 1032);
assert.equal(pool.speciesIds.length, 1032);
assert.equal(new Set(pool.speciesIds).size, 1016);

function mapSpecies(speciesId) {
  const slot = (Math.imul(speciesId, trainerId >>> 0) >>> 0) % pool.count;
  return pool.speciesIds[slot];
}
function mapShardEgg(speciesId) {
  const intermediate = mapSpecies(speciesId);
  return mapSpecies(intermediate);
}
const expectedEggs = {
  'Red Shard': { Cyndaquil: 'Mantine-Sevii', Torchic: 'Wooper-Paldea', Chimchar: 'Hatenna', Tepig: 'Poliwrath' },
  'Blue Shard': { Totodile: 'Groudon', Squirtle: 'Pawmot', Oshawott: 'Iron Valiant', Piplup: 'Lileep' },
  'Green Shard': { Snivy: 'Aggron', Treecko: 'Bulbasaur', Chikorita: 'Ampharos' },
};
let eggChecks = 0;
for (const group of shards.pools) {
  for (const entry of group.entries) {
    const expected = expectedEggs[group.label]?.[entry.listedName];
    if (!expected) continue;
    assert.equal(byId.get(mapShardEgg(entry.speciesId)), expected, `${group.label}: ${entry.listedName}`);
    eggChecks++;
  }
}
const expectedYellow = {
  'Pikachu-Pop-Star': 'Chingling', 'Pikachu-Surfing': 'Cryogonal',
  'Pikachu-Original': 'Gumshoos', 'Pikachu-Belle': 'Snom',
  'Pikachu-Flying': 'Wailord', 'Pikachu-Cosplay': 'Meowstic-F',
  'Pikachu-Libre': 'Snubbull', 'Pikachu-Rock-Star': 'Pikachu-Surfing',
  'Pikachu-PhD': 'Jirachi', 'Pikachu-Hoenn': 'Basculegion',
  'Pikachu-Sinnoh': 'Exeggcute', 'Pikachu-Unova': 'Golbat',
};
let yellowChecks = 0;
for (const [formName, expected] of Object.entries(expectedYellow)) {
  const form = species.find((entry) => entry.name === formName);
  assert.ok(form, `Missing actual costume species ID for ${formName}`);
  assert.equal(byId.get(mapSpecies(form.id)), expected, formName);
  yellowChecks++;
}
console.log(`PASS: ${eggChecks} two-step Red/Blue/Green mappings; ${yellowChecks} one-step Yellow costume mappings; pool order/duplicates preserved (1032 slots, 1016 unique).`);
