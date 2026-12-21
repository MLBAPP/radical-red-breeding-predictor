import { strict as assert } from 'node:assert';
import { resolveRadicalRedOpponentLevel, simulateRadicalRedBattle, toRadicalRedOpponentSet, toRadicalRedPlayerSet } from './team-check-sim-engine';
import { chooseRadicalRedPlayerAction, chooseRadicalRedTrainerAction } from './team-check-ai-policy';
import { buildInitialTeamCheckBattleState, createCampaignTrialRunner } from './team-check-simulation';
import { getMainStoryTrainerIndex, getVerifiedOpponentRecords } from './team-check-data';
import { canRunCampaignTeamCheck, getCampaignOpponentIvCoverage, getMainStoryTrainerIndex, getVerifiedOpponentRecords } from './team-check-data';

async function main() {
  const campaignIndex = new Map(
    [...getMainStoryTrainerIndex('west'), ...getMainStoryTrainerIndex('east')]
      .map((trainer) => [trainer.id, trainer] as const),
  );
  let convertedTrainerPokemon = 0;
  let trainerPokemonMissingIvs = 0;
  const trainerConversionErrors: string[] = [];
  for (const trainer of campaignIndex.values()) {
    for (const record of getVerifiedOpponentRecords(trainer.id)) {
      for (const pokemon of record.team) {
        resolveRadicalRedOpponentLevel(pokemon.levelRule, record.levelCap, pokemon.level);
        if (!pokemon.ivs) {
          trainerPokemonMissingIvs += 1;
          continue;
        }
        try {
          toRadicalRedOpponentSet(pokemon, record.levelCap, record.trainerIndexId);
          convertedTrainerPokemon += 1;
        } catch (error) {
          trainerConversionErrors.push(`${record.name} / ${pokemon.species}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
  }
  assert.ok(convertedTrainerPokemon > 0, 'Trainer Pokémon with verified IV spreads should resolve into Radical Red battle sets');
  assert.equal(trainerPokemonMissingIvs, 0, 'Every required campaign opponent must have a verified IV spread');
  assert.deepEqual(trainerConversionErrors, [], 'Every required trainer Pokémon must convert into a valid Radical Red battle set');
  const westIvCoverage = getCampaignOpponentIvCoverage('west');
  assert.equal(westIvCoverage.missingPokemon.length, 0, 'West campaign opponent IV coverage should be complete');
  assert.equal(canRunCampaignTeamCheck('west'), true, 'West campaign data should be ready once trainer teams and IV spreads are verified');

  const ghostRecord = getVerifiedOpponentRecords('rr41-041')[0];
  assert.equal(ghostRecord?.team[0]?.evs?.hp, 252, 'Ghost Marowak should retain its documented HP EV exception');
  const ghostMarowak = toRadicalRedOpponentSet(ghostRecord.team[0], 56, 'rr41-041');
  assert.equal(ghostMarowak.evs.hp, 252, 'Ghost Marowak battle set should preserve the documented HP EVs');

  const testStats = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 };
  const zeroEvs = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
  const playerTeam = [toRadicalRedPlayerSet({
    id: 'test-pika',
    species: 'Pikachu',
    level: 50,
    nature: 'Serious',
    ability: 'Static',
    heldItem: null,
    ivs: testStats,
    evs: zeroEvs,
    moves: [
      { id: 'Thunderbolt', maxPp: 15 },
      { id: 'Quick Attack', maxPp: 30 },
    ],
  })];
  const opponentTeam = [toRadicalRedOpponentSet({
    species: 'Swampert',
    level: 50,
    nature: 'Hardy',
    ability: 'Torrent',
    item: null,
    moves: ['Earthquake'],
    ivs: testStats,
    evs: zeroEvs,
  }, 50)];
  const fullBattle = await simulateRadicalRedBattle(playerTeam, opponentTeam, {
    seed: [1, 2, 3, 4],
    choosePlayerAction: chooseRadicalRedPlayerAction,
    chooseOpponentAction: chooseRadicalRedTrainerAction,
  });
  assert.ok(fullBattle.winner, 'The full battle runner should return a completed battle result');
  assert.ok(fullBattle.turns >= 1, 'The full battle runner should advance at least one turn');
  assert.equal(fullBattle.playerParty.length, 1, 'Battle outcome should return the player party state');
  assert.equal(fullBattle.opponentParty.length, 1, 'Battle outcome should return the opponent party state');
  assert.equal(fullBattle.playerParty[0].id, 'test-pika', 'Player party state should retain the stable roster ID');
  assert.ok(fullBattle.playerParty[0].maxHp > 0, 'Battle outcome should preserve calculated max HP');
  assert.equal(fullBattle.playerParty[0].moves.find((move) => move.id === 'thunderbolt')?.maxPp, 15, 'Battle should apply exact profile maximum PP');

  const campaignRoster = [{ id: 'test-pika', speciesName: 'Pikachu', dead: false }];
  const campaignProfiles = {
    'test-pika': {
      rosterEntryId: 'test-pika',
      speciesId: 25,
      level: 50,
      nature: 'Serious',
      ability: 'Static',
      heldItem: null,
      ivs: testStats,
      evs: zeroEvs,
      moves: [
        { id: 'Thunderbolt', maxPp: 15 },
        { id: 'Quick Attack', maxPp: 30 },
      ],
      verifiedFrom: 'manual-entry' as const,
      updatedAt: 0,
    },
  };
  const initialCampaignState = buildInitialTeamCheckBattleState(campaignRoster, campaignProfiles);
  const firstTrainer = getMainStoryTrainerIndex('west')[0];
  const firstOpponent = getVerifiedOpponentRecords(firstTrainer.id)[0];
  assert.ok(firstOpponent, 'The first required campaign trainer should have a verified team record');
  const campaignRunner = createCampaignTrialRunner(campaignRoster, campaignProfiles);
  const campaignResult = await campaignRunner({
    trainer: firstTrainer,
    opponent: firstOpponent,
    sequenceGroup: firstTrainer.sequenceGroup,
  }, initialCampaignState, 0);
  assert.equal(campaignResult.nextState.pokemon.length, 1, 'Campaign runner should return persistent player state');
  assert.ok(campaignResult.nextState.pokemon[0].maxHp > 0, 'Campaign runner should retain player max HP');

  const doubleRoster = [
    { id: 'double-pika', speciesName: 'Pikachu', dead: false },
    { id: 'double-zard', speciesName: 'Charizard', dead: false },
    { id: 'double-toise', speciesName: 'Blastoise', dead: false },
  ];
  const makeProfile = (id: string, speciesId: number, ability: string, moves: Array<{ id: string; maxPp: number }>) => ({
    rosterEntryId: id,
    speciesId,
    level: 50,
    nature: 'Serious',
    ability,
    heldItem: null,
    ivs: testStats,
    evs: zeroEvs,
    moves,
    verifiedFrom: 'manual-entry' as const,
    updatedAt: 0,
  });
  const doubleProfiles = {
    'double-pika': makeProfile('double-pika', 25, 'Static', [{ id: 'Thunderbolt', maxPp: 15 }, { id: 'Quick Attack', maxPp: 30 }]),
    'double-zard': makeProfile('double-zard', 6, 'Blaze', [{ id: 'Flamethrower', maxPp: 15 }, { id: 'Air Slash', maxPp: 15 }]),
    'double-toise': makeProfile('double-toise', 9, 'Torrent', [{ id: 'Surf', maxPp: 15 }, { id: 'Ice Beam', maxPp: 10 }]),
  };
  const towerTrainer = getMainStoryTrainerIndex('west').find((trainer) => trainer.id === 'rr41-044');
  const towerOpponent = getVerifiedOpponentRecords('rr41-044')[0];
  assert.ok(towerTrainer && towerOpponent, 'Required doubles trainer data should be available');
  const doubleState = buildInitialTeamCheckBattleState(doubleRoster, doubleProfiles);
  const doubleRunner = createCampaignTrialRunner(doubleRoster, doubleProfiles);
  const doubleResult = await doubleRunner({
    trainer: towerTrainer,
    opponent: towerOpponent,
    sequenceGroup: towerTrainer.sequenceGroup,
  }, doubleState, 0);
  assert.equal(doubleResult.nextState.pokemon.length, 3, 'Doubles campaign battle should preserve the three user Pokémon');

  process.stdout.write('Radical Red Showdown engine smoke test passed.\\n');
}

main().catch((error) => {
  process.stderr.write(String(error?.stack || error) + '\\n');
  process.exitCode = 1;
});
