import { strict as assert } from 'node:assert';
import { createRadicalRedBattleStream } from './team-check-sim-engine';

async function main() {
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
