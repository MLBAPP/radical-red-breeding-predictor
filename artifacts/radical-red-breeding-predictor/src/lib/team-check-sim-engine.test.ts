import { strict as assert } from 'node:assert';
import { createRadicalRedBattleStream, simulateRadicalRedBattle, toRadicalRedOpponentSet } from './team-check-sim-engine';
import { getMainStoryTrainerIndex, getVerifiedOpponentRecords } from './team-check-data';

async function main() {
  const campaignIndex = new Map(
    [...getMainStoryTrainerIndex('west'), ...getMainStoryTrainerIndex('east')]
      .map((trainer) => [trainer.id, trainer] as const),
  );
  let convertedTrainerPokemon = 0;
  for (const trainer of campaignIndex.values()) {
    for (const record of getVerifiedOpponentRecords(trainer.id)) {
      for (const pokemon of record.team) {
        toRadicalRedOpponentSet(pokemon, record.levelCap, record.trainerIndexId);
        convertedTrainerPokemon += 1;
      }
    }
  }
  assert.ok(convertedTrainerPokemon > 0, 'Main-story trainer teams should resolve into Radical Red battle sets');

  const ghostMarowak = toRadicalRedOpponentSet({
    species: 'Marowak-A',
    nature: 'Jolly',
    ability: 'Bone Zone',
    item: 'Thick Club',
    moves: ['Bonemerang', 'Shadow Bone', 'Fire Punch', 'Thunder Punch'],
  }, 56, 'rr41-041');
  assert.equal(ghostMarowak.evs.hp, 252, 'Ghost Marowak should retain its documented HP EV exception');

  const testStats = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 };
  const zeroEvs = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
  const fullBattle = await simulateRadicalRedBattle(
    [{ species: 'Pikachu', level: 50, ability: 'Static', item: '', nature: 'Hardy', moves: ['Thunderbolt'], ivs: testStats, evs: zeroEvs }],
    [{ species: 'Swampert', level: 50, ability: 'Torrent', item: '', nature: 'Hardy', moves: ['Earthquake'], ivs: testStats, evs: zeroEvs }],
  );
  assert.ok(fullBattle.winner, 'The full battle runner should return a completed battle result');
  assert.ok(fullBattle.turns >= 1, 'The full battle runner should advance at least one turn');

  const { stream, format } = createRadicalRedBattleStream('singles');
  const output = stream[Symbol.asyncIterator]();

  const playerTeam = [{
    species: 'Pikachu',
    level: 50,
    ability: 'Static',
    nature: 'Hardy',
    moves: ['Thunderbolt'],
  }];
  const opponentTeam = [{
    species: 'Swampert',
    level: 50,
    ability: 'Torrent',
    nature: 'Hardy',
    moves: ['Earthquake'],
  }];

  stream.write(`>start ${JSON.stringify({ format })}\n`);
  stream.write(`>player p1 ${JSON.stringify({ name: 'Team Check Player', team: playerTeam })}\n`);
  stream.write(`>player p2 ${JSON.stringify({ name: 'Team Check Opponent', team: opponentTeam })}\n`);

  let sawRequest = false;
  const chunks: string[] = [];
  try {
    await Promise.race([
      (async () => {
        for (let index = 0; index < 12 && !sawRequest; index += 1) {
          const next = await output.next();
          if (next.done) break;
          chunks.push(next.value);
          sawRequest = next.value.includes('|request|');
        }
      })(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('RR battle engine did not emit a player request')), 8000)),
    ]);
    assert.ok(sawRequest, 'Radical Red Showdown engine should create valid player battle requests');
    assert.ok(chunks.some((chunk) => chunk.includes('Pikachu')), 'Player species should resolve in the RR mod');
    assert.ok(chunks.some((chunk) => chunk.includes('Swampert')), 'Opponent species should resolve in the RR mod');
  } finally {
    stream.destroy();
  }
  process.stdout.write('Radical Red Showdown engine smoke test passed.\\n');
}

main().catch((error) => {
  process.stderr.write(String(error?.stack || error) + '\\n');
  process.exitCode = 1;
});
