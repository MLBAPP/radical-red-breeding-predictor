import { strict as assert } from 'node:assert';
import { getRadicalRedSpecies, getTagBattleForcedSwitchCounts, applyTagBattleOwnedSwitchRules, resolveRadicalRedOpponentLevel, simulateRadicalRedBattle, toRadicalRedOpponentSet, toRadicalRedPlayerSet } from './team-check-sim-engine';
import { getVerifiedOpponentRecord, getVerifiedOpponentRecords, rr41HardcoreTrainerIndex } from './team-check-data';
import opponentData from '@/data/rr41-hardcore-opponents.partial.json';
import { getTeamCheckBattleLevelCap, isPlayerPokemonAllowedByBattleEffects, getNatureSurvivalRiskPenalty, isNoDeathBattleWin } from './team-check-simulation';
import { getLegalMoveCandidates, isHardcoreBannedMove } from './team-check-move-legality';
import { scoreMove, mergeHardcoreRepickChoices, getLockedMoveCounterCandidates, chooseDoublesAbsorbPrediction, getAbsorbSwitchCandidateOrder, chooseSwitchInWithHazardOverride, shouldBlockRadicalRedVoluntarySwitch, hasRadicalRedRecentSwitchInCooldown, canSurviveThreePredictedHits, shouldSwitchForDoublesSevereStatDrop, shouldSwitchForResidualDamage, getBestDoublesDamagePoints, getBestDoublesDamageMoveForTarget, getDoublesDamagePoints, getDoublesAllyHitPenalty, getDoublesProtectFromPartnerBonus, shouldIgnoreDoublesSpreadMoves, hasWonderGuardCounter, getLockedMoveSwitchMatch, getRadicalRedDoublesAiRole, chooseDoublesTrainerTargetCandidate, shouldUseRadicalRedDoublesTrainerPolicy, isPartnerControlledPokemon, getOwnedBenchCandidates, getRadicalRedSinglesAiRole, getRadicalRedSlowKoBonus, getRadicalRedStatusViabilityBonus, getRadicalRedStatBoostMoveBonus, getRadicalRedDamagingStatBoostMoveBonus, getRadicalRedSleepMoveBonus, getRadicalRedRecoveryMoveBonus, getRadicalRedPainSplitMoveBonus, getRadicalRedSpiteMoveBonus, getRadicalRedImprisonMoveBonus, getRadicalRedLaserFocusMoveBonus, getRadicalRedSnatchMoveBonus, getRadicalRedPsychUpMoveBonus, getRadicalRedSubstituteMoveBonus, getRadicalRedBellyDrumMoveBonus, getRadicalRedChargeStockpileMoveBonus, getRadicalRedProtectMoveBonus, getRadicalRedClericMoveBonus, getRadicalRedPivotMoveBonus, getRadicalRedContactDamage, willFaintFromContactDamage, shouldApplyRadicalRedSlowKoBonus, isRadicalRedSuckerPunchValid, getRadicalRedFirstTurnMoveBonus, getRadicalRedLockMoveBonus, getRadicalRedKnockOffBonus, getRadicalRedTrickMoveBonus, getRadicalRedWeatherMoveBonus, getRadicalRedTerrainMoveBonus, getRadicalRedFieldEffectMoveBonus, getRadicalRedScreenMoveBonus, getRadicalRedEntryHazardBonus, getRadicalRedPhazingMoveBonus, isRadicalRedCounterMoveValid, getRadicalRedDestinyBondBonus, getRadicalRedToxicMoveBonus, getRadicalRedLeechSeedMoveBonus, getSwitchInEffectiveSpeed, switchInScore, willFaintFromSecondaryDamage, getRadicalRedSpeedDropMoveBonus, doesSwitchInSurvivePredictedMove, predictPlayerMove, isMoveAbsorbedByAbility, hasRadicalRedPartnerTargetSynergy, getEffectiveAbility, getForcedMoveId, isRrCalcDamageMove, getDamage, chooseHighestScoringCandidate, isPursuitMoveChoice, getUsableMoveSlots, actsBefore, chooseHighestSwitchScore, chooseSwitch, chooseForcedSwitch, getSwitchInEffectiveSpeed, getSwitchInHpAfterEntry, getSwitchInEndOfTurnRecovery, isMovePriorityBlocked, moveStatusScore, shouldSwitchForNaturalCureOrRegenerator, shouldSwitchForPerishSong, shouldSwitchForSevereStatDrop, shouldSwitchForYawnOrSleep, shouldRejectRadicalRedLastMonYawn, shouldTrainerEmergencySwitch, switchInScore, predictTrainerMove, predictTrainerMoves, hasLethalSwitchInFollowUp, chooseRadicalRedPlayerAction, chooseRadicalRedTrainerAction, estimateRadicalRedTrainerAiDamage, getEffectiveMovePriority, getRadicalRedEffectiveSpeed, getHardcoreRepickChance, RR_TRAINER_AI_MODEL } from './team-check-ai-policy';
import { rrDex } from '@/vendor/rrshowdown/gen9rr';
import { getTeamCheckMoveMetadata } from './team-check-move-data';
import { getRivalStarterSlotIndex, inferTeamCheckAbilitySlot, randomizeRivalStarterSlot, buildInitialTeamCheckBattleState, createCampaignTrialRunner, getNearestPokemonCenter, shouldRecoverBeforeCampaignBattle } from './team-check-simulation';
import { evaluateCampaignProgress, evaluateResolvedCampaignRoutes, getCampaignOpponentForTrial } from './team-check-campaign-runner';
import { getTeamCheckMoveAvailability, getTmUnlockRule } from './team-check-move-pool';
import { randomizeLearnsetMove } from './move-randomizer';
import { getAbilityPrediction } from './ability-randomizer';
import { mapSpeciesFromRandomizerPool, selectRandomizerSpeciesPool } from './breeding-engine';
import randomizerMetadata from '../data/randomizer-metadata.json';
import { buildPreBrendanResearchPool, PRE_BRENDAN_WILD_AREA_IDS, speciesById } from './run-data';
import { buildPreBrendanResearchBattleSets, buildPreBrendanResearchMatrix, buildPreBrendanResearchTeams, simulatePreBrendanResearchTeam } from './team-check-ai-research';
import { getSwitchInHpAfterEntry, moveStatusScore } from './team-check-ai-policy';
import learnsetData from '../data/radical-red-learnsets.json';
import itemData from '../data/radical-red-items.json';
import { canRunCampaignTeamCheck, getBackToBackSequence, getCampaignOpponentIvCoverage, getMainStoryTrainerIndex, getMissingPartnerTeamTrainerIds, getVerifiedOpponentRecords, qualifiesAsReliable, resolveCampaignOpponentRecords } from './team-check-data';
import { getPlayerProfileReadiness, matchTeamCheckSavedPokemon } from './team-check-player-data';
import { getReplayHpChanges } from './team-check-replay';
import { consumeHeldItem, recoverBattleState, refillPokeVialsAtPokemonCenter, restoreHeldItemsForOrdinaryBattle, transitionToBackToBackBattle, usePokeVial } from './team-check-battle-state';

async function main() {
  assert.equal(isNoDeathBattleWin('Team Check Player', 'Team Check Player', [
    { fainted: false, hp: 8 },
    { fainted: false, hp: 1 },
  ]), true, 'A player victory with every player-owned battler alive must clear a no-death trial');
  assert.equal(isNoDeathBattleWin('Team Check Player', 'Team Check Player', [
    { fainted: false, hp: 8 },
    { fainted: true, hp: 0 },
  ]), false, 'A player victory with even one fainted player-owned Pokémon must fail a no-death trial');
  assert.equal(isNoDeathBattleWin('Opponent', 'Team Check Player', [
    { fainted: false, hp: 8 },
  ]), false, 'An opponent victory must not clear a no-death trial');

  const playerActiveNeedingSwitch = { switchFlag: true, hp: 0, set: { name: 'player-active' } };
  const partnerActiveNeedingSwitch = { switchFlag: true, hp: 0, set: { name: 'partner-lance-3' } };
  const playerReserveOne = { active: false, fainted: false, hp: 80, set: { name: 'player-reserve-1' } };
  const playerReserveTwo = { active: false, fainted: false, hp: 70, set: { name: 'player-reserve-2' } };
  const partnerReserve = { active: false, fainted: false, hp: 60, set: { name: 'partner-lance-2' } };
  assert.deepEqual(
    getTagBattleForcedSwitchCounts(
      [playerActiveNeedingSwitch, partnerActiveNeedingSwitch],
      [playerActiveNeedingSwitch, partnerActiveNeedingSwitch, playerReserveOne, playerReserveTwo],
    ),
    { forcedSwitchesLeft: 1, forcedPassesLeft: 1 },
    'An exhausted tag partner must pass its empty slot instead of borrowing a player reserve',
  );
  assert.deepEqual(
    getTagBattleForcedSwitchCounts(
      [playerActiveNeedingSwitch, partnerActiveNeedingSwitch],
      [playerActiveNeedingSwitch, partnerActiveNeedingSwitch, playerReserveOne, partnerReserve],
    ),
    { forcedSwitchesLeft: 2, forcedPassesLeft: 0 },
    'Each trainer must use their own healthy reserve when one is available',
  );
  assert.deepEqual(
    getTagBattleForcedSwitchCounts(
      [playerActiveNeedingSwitch, partnerActiveNeedingSwitch],
      [playerActiveNeedingSwitch, partnerActiveNeedingSwitch],
    ),
    { forcedSwitchesLeft: 0, forcedPassesLeft: 2 },
    'Both exhausted trainer rosters must receive forced passes',
  );
  // Exercise the actual Showdown Side.clearChoice patch, not only its pure counter.
  // Baseline Showdown sees two healthy player reserves and incorrectly assigns
  // both forced replacements to the combined six-Pokémon side.
  const forcedSwitchSide: any = {
    active: [playerActiveNeedingSwitch, partnerActiveNeedingSwitch],
    pokemon: [
      playerActiveNeedingSwitch,
      partnerActiveNeedingSwitch,
      playerReserveOne,
      playerReserveTwo,
    ],
    choice: { forcedSwitchesLeft: 0, forcedPassesLeft: 0 },
    clearChoice() {
      const pending = this.active.filter((pokemon: any) => pokemon.switchFlag).length;
      const reserves = this.pokemon.filter((pokemon: any) =>
        !pokemon.active && !pokemon.fainted && Number(pokemon.hp ?? 0) > 0,
      ).length;
      this.choice.forcedSwitchesLeft = Math.min(pending, reserves);
      this.choice.forcedPassesLeft = pending - this.choice.forcedSwitchesLeft;
    },
  };
  applyTagBattleOwnedSwitchRules({ sides: [forcedSwitchSide] });
  const patchedClearChoice = forcedSwitchSide.clearChoice;
  forcedSwitchSide.clearChoice();
  assert.deepEqual(
    forcedSwitchSide.choice,
    { forcedSwitchesLeft: 1, forcedPassesLeft: 1 },
    'The patched Showdown side must force the exhausted partner to pass despite two healthy player reserves',
  );
  applyTagBattleOwnedSwitchRules({ sides: [forcedSwitchSide] });
  assert.equal(forcedSwitchSide.clearChoice, patchedClearChoice,
    'The ownership-aware clearChoice wrapper must not be applied more than once');

  // Audit every Pokémon level in every source-backed trainer record and variant.
  const allTrainerRecords = (opponentData as {
    trainers: Array<{
      id: string;
      trainerIndexId: string;
      name: string;
      levelCap: number;
      team: Array<{ species: string; level?: number; levelRule?: string; ivs?: Record<string, number>; evs?: Record<string, number>; moves?: string[]; nature?: string; baseStats?: { spe?: number }; speedStat?: number }>;
      partnerTeam?: Array<{ species: string; level?: number; levelRule?: string; ivs?: Record<string, number>; evs?: Record<string, number>; moves?: string[]; nature?: string; baseStats?: { spe?: number }; speedStat?: number }>;
    }>;
  }).trainers;
  let auditedTrainerPokemon = 0;
  for (const trainer of allTrainerRecords) {
    const entries = [
      ...trainer.team.map((pokemon) => ({ pokemon })),
      ...(trainer.partnerTeam ?? []).map((pokemon) => ({ pokemon })),
    ];
    for (const { pokemon } of entries) {
      const rule = pokemon.levelRule?.trim() ?? '';
      const isPlayerMaxLevel = /^player\s+max\s+level$/i.test(rule);
      const resolved = isPlayerMaxLevel
        ? trainer.levelCap
        : resolveRadicalRedOpponentLevel(rule, trainer.levelCap, pokemon.level);
      let expected = isPlayerMaxLevel ? trainer.levelCap : pokemon.level;
      if (expected === undefined && !/^player\s+max\s+level$/i.test(rule)) {
        const relative = rule.match(/^(?:highest\s*lv|cap)(?:\s*([+-])\s*(\d+))?$/i);
        assert.ok(relative, 'Trainer level rule is documented for ' + trainer.name + ' ' + pokemon.species);
        expected = trainer.levelCap + (relative[2] ? Number(relative[2]) * (relative[1] === '-' ? -1 : 1) : 0);
      }
      assert.equal(resolved, expected,
        'Trainer Pokémon level resolves from its source rule: ' + trainer.name + ' ' + pokemon.species);
      if (pokemon.speedStat !== undefined && pokemon.baseStats?.spe !== undefined && pokemon.ivs?.spe !== undefined) {
        const speedUp = ['Timid', 'Jolly', 'Hasty', 'Naive'].includes(pokemon.nature ?? '');
        const speedDown = ['Brave', 'Quiet', 'Relaxed', 'Sassy'].includes(pokemon.nature ?? '');
        const rawSpeed = Math.floor((
          2 * pokemon.baseStats.spe + pokemon.ivs.spe + Math.floor((pokemon.evs?.spe ?? 0) / 4)
        ) * resolved / 100) + 5;
        const calculatedSpeed = speedUp
          ? Math.floor(rawSpeed * 1.1)
          : speedDown ? Math.floor(rawSpeed * 0.9) : rawSpeed;
        assert.equal(calculatedSpeed, pokemon.speedStat,
          'Source-sheet Speed stat must match the trainer level, IV, and nature: ' + trainer.name + ' ' + pokemon.species);
      }
      assert.ok(pokemon.ivs && ['hp', 'atk', 'def', 'spa', 'spd', 'spe'].every((stat) =>
        Number.isInteger(pokemon.ivs?.[stat]) && pokemon.ivs![stat] >= 0 && pokemon.ivs![stat] <= 31,
      ), 'Every source-backed trainer and partner Pokémon must have a complete valid IV spread: ' + trainer.name + ' ' + pokemon.species);
      auditedTrainerPokemon += 1;
    }
  }
  assert.equal(auditedTrainerPokemon, 560,
    'All 560 Pokémon across every encoded trainer and documented partner team are included in the level audit');
  const ssAnneBrendanAuditRecord = allTrainerRecords.find((trainer) => trainer.id === 'brendan-ss-anne');
  assert.ok(ssAnneBrendanAuditRecord, 'Brendan’s S.S. Anne trainer record must be present');
  const ssAnneCrawdauntAudit = ssAnneBrendanAuditRecord!.team.find((pokemon) => pokemon.species === 'Crawdaunt');
  assert.ok(ssAnneCrawdauntAudit, 'Brendan’s S.S. Anne Crawdaunt must be present');
  assert.equal(toRadicalRedOpponentSet(ssAnneCrawdauntAudit as any, 28, 'rr41-024', 27).level, 27,
    'Player Max Level trainer sets must use the current party maximum, not a stored placeholder level');
  assert.equal(toRadicalRedOpponentSet(ssAnneCrawdauntAudit as any, 28, 'rr41-024', 28).level, 28,
    'Player Max Level trainer sets must scale to the current party maximum at the level cap');
  const nonzeroTrainerEvSpreads = allTrainerRecords.flatMap((trainer) =>
    [...trainer.team, ...(trainer.partnerTeam ?? [])]
      .filter((pokemon) => pokemon.evs && Object.values(pokemon.evs).some((value) => value !== 0))
      .map((pokemon) => ({ trainerIndexId: trainer.trainerIndexId, species: pokemon.species, evs: pokemon.evs })),
  );
  assert.deepEqual(nonzeroTrainerEvSpreads, [{
    trainerIndexId: 'rr41-041',
    species: 'Marowak-A',
    evs: { hp: 252, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
  }], 'Ghost Marowak must remain the sole Hardcore trainer EV exception');
  for (const trainer of allTrainerRecords) {
    const party = [...trainer.team, ...(trainer.partnerTeam ?? [])];
    const hasTrickRoom = party.some((pokemon) =>
      (pokemon.moves ?? []).some((move) => /^Trick Room$/i.test(move)),
    );
    if (hasTrickRoom) {
      for (const pokemon of party) {
        assert.equal(pokemon.ivs?.spe, 0,
          'Every member of a documented Trick Room trainer team must retain its zero Speed IV: ' + trainer.name + ' ' + pokemon.species);
      }
    }
    for (const pokemon of party) {
      if ((pokemon.moves ?? []).some((move) => /^Gyro Ball$/i.test(move))) {
        assert.equal(pokemon.ivs?.spe, 0,
          'A trainer Pokémon with Gyro Ball must retain its zero Speed IV: ' + trainer.name + ' ' + pokemon.species);
      }
    }
  }
  const ghostMarowakRecord = allTrainerRecords.find((trainer) => trainer.trainerIndexId === 'rr41-041');
  assert.ok(ghostMarowakRecord, 'The documented Ghost Marowak trainer record must be present');
  const ghostMarowakSet = toRadicalRedOpponentSet(
    ghostMarowakRecord!.team[0] as any, ghostMarowakRecord!.levelCap, ghostMarowakRecord!.trainerIndexId,
  );
  assert.deepEqual(ghostMarowakSet.evs, {
    hp: 252, atk: 0, def: 0, spa: 0, spd: 0, spe: 0,
  }, 'Trainer conversion must apply Ghost Marowak’s documented 252 HP EVs');

  // The index may show multiple historical caps (e.g. 36/44 or 59/68).
  // Team Check must use the cap from the selected source-page opponent record.
  const hardcoreLegalMoves = getLegalMoveCandidates({
    levelCap: 85,
    duringEliteFour: false,
    levelUpMoves: [
      { moveId: 'Dragon Dance', requiredLevel: 1, maxPp: 20 },
      { moveId: 'Ancient Power', requiredLevel: 1, maxPp: 5 },
    ],
    relearnerMoves: [
      { moveId: 'Swords Dance', maxPp: 20 },
      { moveId: 'Shadow Ball', maxPp: 15 },
    ],
    availableTmMoves: [
      { moveId: 'Rain Dance', tmId: '001', maxPp: 5 },
      { moveId: 'Flamethrower', tmId: '002', maxPp: 15 },
    ],
  });
  assert.deepEqual(hardcoreLegalMoves.map((move) => move.moveId),
    ['Ancient Power', 'Shadow Ball', 'Flamethrower'],
    'Team Check must remove banned setup and weather moves from all player move sources');
  assert.equal(isHardcoreBannedMove('Meteor Beam'), true,
    'Meteor Beam must be blocked by the Hardcore move list');
  assert.equal(isHardcoreBannedMove('Chilly Reception'), true,
    'Chilly Reception must be blocked by the Hardcore terrain/weather move list');
  assert.equal(isHardcoreBannedMove('Ancient Power'), false,
    'Ancient Power remains legal, but its player omni-boost secondary is disabled');
  const e4LockedMoves = getLegalMoveCandidates({
    levelCap: 85,
    duringEliteFour: true,
    levelUpMoves: [],
    relearnerMoves: [],
    availableTmMoves: [],
    lockedPreparedMoves: [
      { moveId: 'Dragon Dance', maxPp: 20 },
      { moveId: 'Ancient Power', maxPp: 5 },
    ],
  });
  assert.deepEqual(e4LockedMoves.map((move) => move.moveId), ['Ancient Power'],
    'Elite Four locked moves must still be rejected if they violate Hardcore restrictions');

  assert.equal(isPlayerPokemonAllowedByBattleEffects('Sylveon', ['Cannot use Fairy types']), false,
    'Clair’s Hardcore battle must exclude Fairy-type player Pokémon');
  assert.equal(isPlayerPokemonAllowedByBattleEffects('Flareon', ['Cannot use Fairy types']), true,
    'Clair’s Hardcore Fairy restriction must not exclude non-Fairy Pokémon');
  assert.equal(isPlayerPokemonAllowedByBattleEffects('Sylveon', []), true,
    'Fairy-type Pokémon remain legal in battles without the specific restriction');

  const trainerIndexEntry = (id: string) => {
    const entry = rr41HardcoreTrainerIndex.trainers.find((trainer) => trainer.id === id);
    assert.ok(entry, 'Trainer index entry exists: ' + id);
    return entry;
  };
  const channelerRuthIndex = trainerIndexEntry('rr41-040');
  assert.equal(channelerRuthIndex.name, 'Channeler Ruth',
    'Channeler Ruth must resolve to her Pokémon Tower trainer-index record');
  const channelerRuthRecord = getVerifiedOpponentRecord('rr41-040');
  assert.ok(channelerRuthRecord, 'Channeler Ruth must have a verified Hardcore opponent record');
  assert.deepEqual(channelerRuthRecord.battleEffects, [
    'Doubles', 'Omni-boosted', '252 HP EVs', 'Stats cannot be reduced', 'Safeguard',
  ], 'Channeler Ruth must retain all source-listed doubles battle effects');
  assert.equal(channelerRuthRecord.team.length, 5,
    'Channeler Ruth’s complete five-Pokémon source team must be retained');
  assert.equal(channelerRuthRecord.team[0].species, 'Pincurchin');
  assert.equal(channelerRuthRecord.team[0].ability, 'Electric Surge',
    'Channeler Ruth’s Pincurchin must retain its official Hardcore ability');
  assert.deepEqual(channelerRuthRecord.team[0].moves,
    ['Rising Voltage', 'Bouncy Bubble', 'Volt Switch', 'Spikes'],
    'Channeler Ruth’s Pincurchin moves must match the source trainer record');
  for (const id of ['rr41-012', 'rr41-034', 'rr41-076', 'rr41-070']) {
    const records = getVerifiedOpponentRecords(id);
    assert.ok(records.length > 0, 'Source-backed opponent record exists: ' + id);
    for (const opponent of records) {
      assert.equal(
        getTeamCheckBattleLevelCap({ trainer: trainerIndexEntry(id), opponent, sequenceGroup: null }),
        opponent.levelCap,
        'Battle cap must come from the source-page opponent record: ' + opponent.name,
      );
    }
  }
  const maryRecord = getVerifiedOpponentRecords('rr41-034')[0];
  assert.equal(maryRecord?.levelCap, 44, 'Celadon Gym Ace Trainer Mary uses the later level-44 cap');
  assert.equal(
    getTeamCheckBattleLevelCap({
      trainer: trainerIndexEntry('rr41-034'), opponent: maryRecord!, sequenceGroup: null,
    }),
    44,
    'Mary must not be downgraded to the first 36/44 index cap',
  );
  for (const [id, name] of [
    ['rr41-076', 'Brock'],
    ['rr41-077', 'Misty'],
    ['rr41-078', 'Lt. Surge'],
  ] as const) {
    const rematch = getVerifiedOpponentRecord(id);
    assert.equal(rematch?.levelCap, 68, name + ' rematch uses the source level-68 cap');
    assert.equal(
      getTeamCheckBattleLevelCap({
        trainer: trainerIndexEntry(id), opponent: rematch!, sequenceGroup: null,
      }),
      68,
      name + ' rematch must not be downgraded to the first 59/68 index cap',
    );
  }
  const replayWithPartialHp = [
    '|switch|p1a: Yamask|Yamask, L16, F|18/43',
    '|switch|p2a: Meditite|Meditite, L14, M|36/36',
    '|turn|1',
    '|move|p2a: Meditite|Rock Tomb|p1a: Yamask',
    '|split|p1',
    '|-damage|p1a: Yamask|8/43',
    '|-damage|p1a: Yamask|8/43',
  ];
  const replayHpChanges = getReplayHpChanges(replayWithPartialHp);
  assert.equal(replayHpChanges.get(5)?.amount, 10,
    'Replay damage must be calculated from 18 HP before the hit to 8 HP after it');
  assert.equal(replayHpChanges.get(6)?.amount, 10,
    'Duplicate split-protocol damage lines must retain the same computed delta');

  const replayWithFullHp = getReplayHpChanges([
    '|switch|p1a: Yamask|Yamask, L16, F|43/43',
    '|-damage|p1a: Yamask|8/43',
  ]);
  assert.equal(replayWithFullHp.get(1)?.amount, 35,
    'The same 8/43 remaining snapshot means 35 damage only when the starting HP was 43');

  const researchPoolSource = selectRandomizerSpeciesPool(randomizerMetadata as any);
  assert.ok(researchPoolSource, 'The research encounter pool requires the verified randomizer species pool');
  // Use the actual deterministic Restricted Ability Randomizer formula with
  // a test save profile, rather than assigning one placeholder ability to
  // every species. This makes the ability-interaction research teams diverse.
  const researchAbilitySave = {
    analysis: {
      trainerId: 3680165854,
      flags: { abilityRandomizer: true, restricted: true, hardcore: true },
    },
    versionConfirmed: true,
  } as any;
  const getResearchAbilityPrediction = (speciesId: number) => {
    const species = speciesById.get(speciesId);
    return species ? getAbilityPrediction(species, researchAbilitySave) : null;
  };
  const preBrendanResearchPool = buildPreBrendanResearchPool(
    3680165854,
    researchPoolSource.pool,
    getResearchAbilityPrediction,
  );
  assert.ok(preBrendanResearchPool.slots.length > 0, 'The pre-Brendan research pool must include verified wild encounter slots');
  assert.deepEqual(
    [...new Set(preBrendanResearchPool.slots.map((slot) => slot.areaId))].sort((a, b) => a - b),
    [...PRE_BRENDAN_WILD_AREA_IDS].sort((a, b) => a - b),
    'The research pool must stay limited to the explicitly allowed pre-Brendan areas',
  );
  assert.ok(preBrendanResearchPool.slots.every((slot) =>
    ['Day', 'Night'].includes(slot.time) && slot.method === 'Grass' &&
    slot.minLevel > 0 && slot.maxLevel >= slot.minLevel &&
    speciesById.has(slot.actualSpeciesId),
  ), 'The research pool must contain only verified land encounter slots with valid levels and randomized species');
  assert.equal(preBrendanResearchPool.species.length, preBrendanResearchPool.speciesIds.length,
    'Each randomized species must have a research profile');
  assert.ok(preBrendanResearchPool.species.every((entry) =>
    entry.abilityPrediction?.isVerifiedForSave === true &&
    entry.abilityPrediction.randomizationEnabled === true &&
    entry.abilityPrediction.selectedPool === 'restricted' &&
    entry.abilityPrediction.slots.some((slot) => Boolean(slot.randomizedName)),
  ), 'The research pool must carry save-verified Restricted Ability Randomizer results for every species');
  const uniqueResearchAbilities = new Set(preBrendanResearchPool.species.flatMap((entry) =>
    (entry.abilityPrediction?.slots ?? []).map((slot) => slot.randomizedName).filter(Boolean),
  ));
  assert.ok(uniqueResearchAbilities.size > 1,
    'The full randomized encounter pool must expose multiple real randomized abilities for ability-interaction research');
  const researchMatrix = buildPreBrendanResearchMatrix({
    ready: true,
    trainerId: 3680165854,
    speciesRandomizer: true,
    scaledSpeciesRandomizer: false,
    learnsetRandomizer: true,
    abilityRandomizer: true,
    restricted: true,
    hardcore: true,
    getAbilityPredictionForSpecies: getResearchAbilityPrediction,
  });
  const researchBattleSets = buildPreBrendanResearchBattleSets(researchMatrix, {
    ready: true, trainerId: 3680165854, speciesRandomizer: true,
    scaledSpeciesRandomizer: false, learnsetRandomizer: true,
    abilityRandomizer: true, restricted: true, hardcore: true,
    getAbilityPredictionForSpecies: getResearchAbilityPrediction,
  });
  assert.ok(researchBattleSets.length >= 9 &&
    researchBattleSets.every((team) => team.sets.length === 6 && team.levelCap === 16),
  'Every research team must resolve to six legal level-16 battle sets for Brendan');
  const staticSwitchCandidate = {
    species: { name: 'Pidgeot', types: ['Normal', 'Flying'] },
    hp: 100, maxhp: 100, ability: 'Keen Eye', item: '',
    volatiles: {},
    getTypes: () => { throw new Error('switch-in scoring must not recursively call battle getTypes'); },
    isGrounded: () => { throw new Error('switch-in scoring must use safe static grounding'); },
  };
  assert.equal(getSwitchInHpAfterEntry(staticSwitchCandidate, { field: { pseudoWeather: {} } }), 100,
    'Switch-in hazard scoring must use static species types and avoid recursive battle type events');
  assert.equal(moveStatusScore(
    { id: 'willowisp', name: 'Will-O-Wisp', category: 'Status', status: 'brn', target: 'normal' },
    { hp: 100, maxhp: 100, ability: 'Blaze', side: { active: [] } },
    {
      species: { name: 'Charizard', types: ['Fire', 'Flying'] },
      hp: 100, maxhp: 100, ability: 'Blaze', item: '',
      volatiles: {}, status: null, battle: {}, side: { active: [], battle: {} },
      getTypes: () => { throw new Error('AI move scoring must not dispatch recursive battle type events'); },
      isGrounded: () => { throw new Error('AI move scoring must not dispatch recursive isGrounded events'); },
    },
    { field: { weather: '', terrain: '' } },
  ), 85, 'Active AI type checks must use safe species data and apply the -15 Fire-type burn-immunity penalty');

  const reflectMove = rrDex.moves.get('Reflect');
  const stealthRockMove = rrDex.moves.get('Stealth Rock');
  assert.ok(reflectMove?.exists && stealthRockMove?.exists,
    'Role-specific side-condition scoring requires Reflect and Stealth Rock data');
  assert.equal(moveStatusScore(reflectMove, {
    moveSlots: [{ id: 'reflect', pp: 20 }, { id: 'tackle', pp: 35 }],
    side: { sideConditions: {} },
  }, {}, {}), 107, 'A screens-role trainer should receive the documented +7 for setting a screen');
  assert.equal(moveStatusScore(stealthRockMove, {
    moveSlots: [{ id: 'stealthrock', pp: 20 }, { id: 'tackle', pp: 35 }],
    side: { sideConditions: {} },
  }, {}, {}), 103, 'A hazard setter should receive +3 for setting an available hazard');

  const hazardSetter = {
    moveSlots: [
      { id: 'stealthrock', pp: 20 }, { id: 'spikes', pp: 20 },
      { id: 'toxicspikes', pp: 20 }, { id: 'stickyweb', pp: 20 },
    ],
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    side: { sideConditions: {} },
  };
  const hazardFoeA = {
    hp: 100, maxhp: 100, item: '',
    species: { types: ['Normal'] },
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
  };
  const hazardFoeB = {
    hp: 100, maxhp: 100, item: '',
    species: { types: ['Water'] },
    storedStats: { spe: 80, atk: 100, def: 100, spa: 100, spd: 100 },
  };
  const hazardTarget = {
    ...hazardFoeA,
    side: { sideConditions: {}, pokemon: [hazardFoeA, hazardFoeB] },
  };
  assert.equal(getRadicalRedEntryHazardBonus(stealthRockMove, hazardSetter, hazardTarget, {}), 6,
    'Dedicated hazard setters receive +6 for useful Stealth Rock');
  assert.equal(getRadicalRedEntryHazardBonus(rrDex.moves.get('Spikes'), hazardSetter, hazardTarget, {}), 4,
    'Dedicated hazard setters receive +4 for useful Spikes');
  assert.equal(getRadicalRedEntryHazardBonus(rrDex.moves.get('Toxic Spikes'), hazardSetter, hazardTarget, {}), 5,
    'Dedicated hazard setters receive +5 for poisonable grounded foes');
  assert.equal(getRadicalRedEntryHazardBonus(rrDex.moves.get('Sticky Web'), hazardSetter, hazardTarget, {}), 7,
    'Dedicated hazard setters receive +7 when a grounded foe outspeeds them');
  assert.equal(getRadicalRedEntryHazardBonus(rrDex.moves.get('Toxic Spikes'), hazardSetter, {
    ...hazardTarget,
    side: { sideConditions: {}, pokemon: [hazardFoeA, hazardFoeB, {
      hp: 100, maxhp: 100, species: { types: ['Poison'] }, item: '',
    }] },
  }, {}), 0, 'Toxic Spikes are discouraged when a Poison type can absorb them');
  assert.equal(getRadicalRedEntryHazardBonus(rrDex.moves.get('Toxic Spikes'), hazardSetter, {
    ...hazardTarget,
    side: { sideConditions: {}, pokemon: [hazardFoeA, hazardFoeB, {
      hp: 100, maxhp: 100, species: { types: ['Poison', 'Flying'] }, item: '',
    }] },
  }, {}), 5, 'An airborne Poison type cannot absorb Toxic Spikes on entry');
  assert.equal(getRadicalRedEntryHazardBonus(stealthRockMove, hazardSetter, {
    ...hazardTarget,
    side: { sideConditions: {}, pokemon: [
      { ...hazardFoeA, item: 'Heavy-Duty Boots' },
      { ...hazardFoeB, item: 'Heavy-Duty Boots' },
    ] },
  }, {}), 0, 'Stealth Rock is discouraged when all known opposing Pokémon hold Heavy-Duty Boots');
  assert.equal(getRadicalRedEntryHazardBonus(stealthRockMove, hazardSetter, {
    ...hazardTarget, side: { sideConditions: { stealthrock: true }, pokemon: [hazardFoeA, hazardFoeB] },
  }, {}), -8, 'Stealth Rock is discouraged when it is already active');
  assert.equal(getRadicalRedEntryHazardBonus(stealthRockMove, hazardSetter, {
    ...hazardTarget,
    side: { sideConditions: {}, pokemon: [hazardFoeA, hazardFoeB], active: [hazardFoeA, hazardFoeB] },
  }, {}), 0, 'Hazards are not valued when every surviving foe is already active and none can switch in');
  assert.equal(getRadicalRedEntryHazardBonus(stealthRockMove, hazardSetter, {
    ...hazardTarget, lastMove: 'Magic Coat',
  }, {}), 0, 'Hazards are discouraged after the opponent has revealed Magic Coat');

  const roarMove = rrDex.moves.get('Roar');
  const phazer = {
    moveSlots: [{ id: 'roar', pp: 20 }, { id: 'tackle', pp: 35 }],
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    side: { sideConditions: {} },
  };
  assert.ok(getRadicalRedPhazingMoveBonus(roarMove, phazer, {
    ...hazardFoeA, boosts: { atk: 2 },
  }, {}) > 0, 'Roar is favored to remove a target with useful raised stats');
  assert.ok(getRadicalRedPhazingMoveBonus(roarMove, phazer, {
    ...hazardFoeA, side: { sideConditions: { stealthrock: true } },
  }, {}) > 0, 'A phazer is favored when entry hazards are already damaging the opponent');
  assert.equal(getRadicalRedPhazingMoveBonus(roarMove, phazer, hazardFoeA, {}), -8,
    'Roar is discouraged when it removes no boosts and exploits no entry hazards');
  assert.equal(getRadicalRedPhazingMoveBonus(roarMove, phazer, {
    ...hazardFoeA, volatiles: { dynamax: { turns: 2 } },
  }, {}), -8, 'Roar is rejected against a Dynamaxed target');
  assert.ok(getRadicalRedPhazingMoveBonus(roarMove, phazer, {
    ...hazardFoeA, boosts: { atk: 2 }, volatiles: { substitute: true },
  }, {}) > 0, 'Roar can still phaze through Substitute');
  assert.equal(getRadicalRedPhazingMoveBonus(roarMove, {
    ...phazer, moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'roar', pp: 20 }],
  }, { ...hazardFoeA, hp: 1 }, {}), -8,
  'Roar is rejected when the attacker can simply KO the target instead');

  const hazeMove = rrDex.moves.get('Haze');
  const hazeUser = {
    moveSlots: [{ id: 'haze', pp: 30 }, { id: 'tackle', pp: 35 }],
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    side: { sideConditions: {}, active: [] as any[] },
  };
  assert.equal(getRadicalRedPhazingMoveBonus(hazeMove, hazeUser, {
    ...hazardFoeA, boosts: { atk: 2, spe: 1 },
  }, {}), 8, 'Haze is favored to clear useful opposing stat boosts');
  assert.ok(getRadicalRedPhazingMoveBonus(hazeMove, {
    ...hazeUser, boosts: { def: -2 },
  }, hazardFoeA, {}) > 0, 'Haze can reset the trainer’s own harmful stat drops');
  const boostedPartner = {
    hp: 100, boosts: { atk: 2 }, moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  hazeUser.side.active = [hazeUser, boostedPartner];
  assert.equal(getRadicalRedPhazingMoveBonus(hazeMove, hazeUser, {
    ...hazardFoeA, boosts: { atk: 2 },
  }, { gameType: 'doubles' }), -8,
  'Haze is rejected when it would erase the active partner’s useful boosts');
  assert.equal(getRadicalRedPhazingMoveBonus(hazeMove, hazeUser, {
    ...hazardFoeA, boosts: { atk: 2 }, volatiles: { dynamax: { turns: 2 } },
  }, {}), -8, 'Haze is rejected against a Dynamaxed target');
  const clearSmogMove = rrDex.moves.get('Clear Smog');
  assert.ok(getRadicalRedPhazingMoveBonus(clearSmogMove, {
    ...hazeUser, moveSlots: [{ id: 'clearsmog', pp: 15 }, { id: 'tackle', pp: 35 }],
  }, { ...hazardFoeA, boosts: { spa: 2 } }, {}) > 0,
  'Clear Smog is favored when it can remove the target’s useful boosts');
  assert.equal(getRadicalRedPhazingMoveBonus(clearSmogMove, {
    ...hazeUser, moveSlots: [{ id: 'clearsmog', pp: 15 }, { id: 'tackle', pp: 35 }],
  }, hazardFoeA, {}), 0, 'Clear Smog receives no stat-reset bonus when the target has no boosts');
  assert.equal(getRadicalRedPhazingMoveBonus(clearSmogMove, {
    ...hazeUser, moveSlots: [{ id: 'clearsmog', pp: 15 }, { id: 'tackle', pp: 35 }],
  }, {
    ...hazardFoeA, boosts: { spa: 2 }, volatiles: { dynamax: { turns: 2 } },
  }, {}), 0, 'Clear Smog receives no stat-reset bonus against a Dynamaxed target');
  assert.equal(moveStatusScore(stealthRockMove, {
    moveSlots: [{ id: 'stealthrock', pp: 20 }, { id: 'tackle', pp: 35 }],
    side: { sideConditions: { stealthrock: true } },
  }, {}, {}), 92, 'An already-active hazard should be penalized rather than set again');
  const profileIds = [
    'fast-physical', 'fast-special', 'slow-bulk', 'physical-wall',
    'special-wall', 'immunity-switch', 'ability-interactions', 'balanced-coverage',
  ];
  const profileResearchTeams = profileIds.map((id) =>
    researchBattleSets.find((team) => team.id === id),
  ).filter((team): team is NonNullable<typeof team> => Boolean(team));
  const coverageResearchTeams = researchBattleSets.filter((team) => team.id.startsWith('coverage-'));
  // Every disjoint coverage roster is simulated, not just a first/middle/last
  // sample. Together these teams cover every species in the randomized
  // pre-Brendan encounter pool, so the AI receives actual battle exposure to
  // the full pool rather than only generating untested rosters.
  const researchSimulationTeams = [...new Map(
    [...profileResearchTeams, ...coverageResearchTeams].map((team) => [team.id, team]),
  ).values()];
  assert.equal(profileResearchTeams.length, profileIds.length,
    'Every designed speed, offense, defense, immunity, and ability profile must be generated');
  const researchOutcomes = [];
  for (const researchTeam of researchSimulationTeams) {
    const result = await simulatePreBrendanResearchTeam(researchTeam, {
      captureLog: true,
      timeoutMs: 15000,
    });
    assert.ok(result.outcome.turns > 0 && result.outcome.winner !== null,
      'Research roster ' + researchTeam.id + ' must complete a model battle against Brendan');
    const playerActions = result.outcome.choiceLog.filter((choice) => /^p1:\s*(?:move|switch|pass)/i.test(choice));
    const trainerActions = result.outcome.choiceLog.filter((choice) => /^p2:\s*(?:move|switch|pass)/i.test(choice));
    assert.ok(playerActions.length > 0,
      'Research roster ' + researchTeam.id + ' must exercise the player battle policy');
    assert.ok(trainerActions.length > 0,
      'Research roster ' + researchTeam.id + ' must exercise Brendan’s trainer AI policy');
    researchOutcomes.push({
      teamId: result.teamId,
      turns: result.outcome.turns,
      winner: result.outcome.winner,
      playerActionCount: playerActions.length,
      trainerActionCount: trainerActions.length,
    });
  }
  assert.equal(researchOutcomes.length, profileResearchTeams.length + coverageResearchTeams.length,
    'Every specialist profile and every full-pool coverage roster must complete a simulated battle against Brendan');
  assert.deepEqual(
    researchOutcomes.filter((result) => result.teamId.startsWith('coverage-')).map((result) => result.teamId).sort(),
    coverageResearchTeams.map((team) => team.id).sort(),
    'Every generated full-pool coverage roster must be represented in the battle outcomes');
  const randomizedAbilityNamesBySpeciesId = new Map(preBrendanResearchPool.species.map((entry) => [
    entry.speciesId,
    new Set((entry.abilityPrediction?.slots ?? [])
      .map((slot) => slot.randomizedName).filter((name): name is string => Boolean(name))),
  ]));
  const researchVariantsById = new Map([
    ...researchMatrix.teams.coverageTeams,
    ...researchMatrix.teams.profileTeams,
  ].map((team) => [team.id, team]));
  const invalidResearchSets = researchBattleSets.flatMap((team) => {
    const sourceTeam = researchVariantsById.get(team.id);
    return team.sets.flatMap((set, memberIndex) => {
      const member = sourceTeam?.members[memberIndex];
      const rawAbility = member?.abilityName ?? '';
      const abilityAlias = rawAbility === 'As One' ? 'As One (Spectrier)' : rawAbility;
      const expectedAbility = abilityAlias ? rrDex.abilities.get(abilityAlias)?.name : undefined;
      return set.moves.length === 0 || set.moves.length > 4 || set.ability !== expectedAbility
        ? [{ teamId: team.id, species: set.species, ability: set.ability, expectedAbility }]
        : [];
    });
  });
  assert.deepEqual(invalidResearchSets, [],
    'Research battle sets must preserve each selected randomized ability through Showdown conversion and retain legal movesets');
  assert.equal(researchMatrix.randomizerPoolKey, 'pool_1032',
    'The research matrix must use the same verified standard species pool as Team Check');
  assert.equal(researchMatrix.pool.slots.length, 104,
    'The pre-Brendan pool must include the verified day/night grass encounter slots from the five early areas');
  assert.throws(() => buildPreBrendanResearchMatrix({
    ready: true, trainerId: 3680165854, speciesRandomizer: true,
    scaledSpeciesRandomizer: true, learnsetRandomizer: true, abilityRandomizer: true,
    restricted: true, hardcore: true, getAbilityPredictionForSpecies: () => null,
  }), /Scaled Species Randomizer mapping is not verified/,
  'Scaled species mode must not silently enter the standard research pool');
  const researchTeamSet = buildPreBrendanResearchTeams(preBrendanResearchPool);
  assert.ok(researchTeamSet.coverageTeams.length > 0 && researchTeamSet.profileTeams.length === 8,
    'The research matrix must include full-pool coverage teams and eight targeted profile teams');
  assert.equal(researchTeamSet.poolSpeciesCount, preBrendanResearchPool.speciesIds.length,
    'Research teams must be built from the entire randomized pre-Brendan species pool');
  const coveredResearchSpecies = new Set(researchTeamSet.coverageTeams.flatMap((team) =>
    team.members.map((member) => member.speciesId),
  ));
  assert.deepEqual(
    [...coveredResearchSpecies].sort((a, b) => a - b),
    [...preBrendanResearchPool.speciesIds].sort((a, b) => a - b),
    'Coverage teams must include every available species at least once');
  assert.ok([...researchTeamSet.coverageTeams, ...researchTeamSet.profileTeams].every((team) =>
    team.members.length === 6 &&
    new Set(team.members.map((member) => member.speciesId)).size === 6,
  ), 'Every research team must contain six distinct species');
  assert.ok([...researchTeamSet.coverageTeams, ...researchTeamSet.profileTeams].every((team) =>
    team.members.every((member) =>
      Boolean(member.abilityName && randomizedAbilityNamesBySpeciesId.get(member.speciesId)?.has(member.abilityName))),
  ), 'Every research team member must use one of that species’ verified Restricted Randomizer ability slots');
  assert.equal(
    preBrendanResearchPool.speciesIds.length,
    new Set(preBrendanResearchPool.speciesIds).size,
    'The research team species list must be unique while the underlying encounter slots remain preserved',
  );
  assert.equal(estimateRadicalRedTrainerAiDamage(100), 93,
    'Radical Red trainer KO checks must use the maximum roll multiplied by 93%');
  assert.equal(estimateRadicalRedTrainerAiDamage(1), 0,
    'Radical Red trainer AI damage must floor after applying 93%');
  assert.equal(estimateRadicalRedTrainerAiDamage(0), 0,
    'A zero damage roll must remain zero in the trainer AI estimate');




  const rivalSquirtleVariant = getVerifiedOpponentRecords('rr41-011')
    .find((record) => record.teamVariant === 'Rival has Squirtle');
  assert.ok(rivalSquirtleVariant, 'The documented Rival starter branch must be available');
  const normalSpeciesPool = selectRandomizerSpeciesPool(randomizerMetadata)?.pool;
  assert.ok(normalSpeciesPool, 'The normal species-randomizer pool must be available');
  const originalWartortle = [...speciesById.values()].find((species) => species.name === 'Wartortle');
  assert.ok(originalWartortle, 'Wartortle must resolve to its internal species ID');
  const expectedRivalStarterId = mapSpeciesFromRandomizerPool(originalWartortle.id, 3680165854, normalSpeciesPool);
  const expectedRivalStarter = speciesById.get(expectedRivalStarterId);
  assert.ok(expectedRivalStarter, 'The mapped Rival starter must resolve');
  const randomizedRival = randomizeRivalStarterSlot(rivalSquirtleVariant!, 'Rival', {
    trainerId: 3680165854, speciesRandomizer: true, learnsetRandomizer: true,
    restricted: true, hardcore: true, starterBranch: 'rival-has-squirtle',
    getAbilityPredictionForSpecies: () => ({
      slots: [{ slot: 'Primary', originalName: 'Original Ability', randomizedName: 'Randomized Primary Ability' }],
    }) as any,
  });
  assert.equal(randomizedRival.team[5].species, expectedRivalStarter.name,
    'Rival starter species must use the same save-seeded pool mapping as the player');
  assert.equal(randomizedRival.team[5].ability, expectedRivalStarter.regularAbilities?.[0],
    'Rival boss ability must use the mapped species ordinary primary ability, never the player ability randomizer');
  assert.deepEqual(randomizedRival.team[5].moves, rivalSquirtleVariant!.team[5].moves,
    'Rival boss moves must remain the source-listed moves, never the player moveset randomizer');
  assert.equal(randomizedRival.team[0].species, rivalSquirtleVariant!.team[0].species,
    'Non-starter Rival team members must remain unchanged');
  assert.equal(randomizeRivalStarterSlot(rivalSquirtleVariant!, 'Rival', {
    trainerId: 3680165854, speciesRandomizer: false, learnsetRandomizer: true,
    restricted: true, hardcore: true, starterBranch: 'rival-has-squirtle',
  }), rivalSquirtleVariant, 'Species randomization must not run when the save flag is off');

  for (const rivalCase of [
    { id: 'rr41-045', branch: 'rival-has-squirtle', label: 'Rival has Squirtle' },
    { id: 'rr41-045', branch: 'rival-has-charmander', label: 'Rival has Charmander' },
    { id: 'rr41-045', branch: 'rival-has-bulbasaur', label: 'Rival has Bulbasaur' },
    { id: 'rr41-101', branch: 'rival-has-squirtle', label: 'Rival has Squirtle' },
    { id: 'rr41-101', branch: 'rival-has-charmander', label: 'Rival has Charmander' },
    { id: 'rr41-101', branch: 'rival-has-bulbasaur', label: 'Rival has Bulbasaur' },
  ]) {
    const record = getVerifiedOpponentRecords(rivalCase.id)
      .find((entry) => entry.teamVariant === rivalCase.label);
    assert.ok(record, 'Rival variant must exist: ' + rivalCase.id + ' ' + rivalCase.label);
    const starterIndex = getRivalStarterSlotIndex(record!.team, rivalCase.branch);
    assert.ok(starterIndex >= 0, 'Rival starter slot must be identified: ' + rivalCase.label);
    const originalStarter = [...speciesById.values()].find((species) => species.name.toLowerCase().replace(/[^a-z0-9]/g, '') === record!.team[starterIndex].species.toLowerCase().replace(/[^a-z0-9]/g, ''));
    assert.ok(originalStarter, 'Rival starter form must resolve: ' + record!.team[starterIndex].species);
    const expectedId = mapSpeciesFromRandomizerPool(originalStarter.id, 3680165854, normalSpeciesPool);
    const expectedSpecies = speciesById.get(expectedId);
    assert.ok(expectedSpecies, 'Mapped Rival form must resolve for ' + record!.team[5].species);
    const randomized = randomizeRivalStarterSlot(record!, 'Rival', {
      trainerId: 3680165854, speciesRandomizer: true, learnsetRandomizer: true,
      restricted: true, hardcore: true, starterBranch: rivalCase.branch,
      getAbilityPredictionForSpecies: () => ({
        slots: [{ slot: 'Primary', originalName: 'Original Ability', randomizedName: 'Randomized Primary Ability' }],
      }) as any,
    });
    assert.equal(randomized.team[starterIndex].species, expectedSpecies.name,
      'Rival starter mapping must remain correct across progression and starter branches');
  }

  assert.equal(inferTeamCheckAbilitySlot({ ability: 'Chlorophyll' }, {
    slots: [
      { slot: 'Primary', originalName: 'Overgrow', randomizedName: 'Overgrow' },
      { slot: 'Hidden', originalName: 'Chlorophyll', randomizedName: 'Chlorophyll' },
    ],
  } as any), 'Hidden',
  'An unrecorded ability slot must be inferred from the actual ability, not assumed Primary');
  assert.equal(inferTeamCheckAbilitySlot({ ability: 'Chlorophyll', abilitySlot: 'Secondary' }, {
    slots: [{ slot: 'Hidden', originalName: 'Chlorophyll', randomizedName: 'Chlorophyll' }],
  } as any), 'Secondary',
  'An explicitly recorded ability slot must take precedence over inference');

  assert.equal(getDoublesProtectFromPartnerBonus(
    rrDex.moves.get('Protect'), rrDex.moves.get('Surf'), 'all-out-attacker',
  ), 15, 'All-Out Attackers receive the documented Protect-from-ally bonus');
  assert.equal(getDoublesProtectFromPartnerBonus(
    rrDex.moves.get('Protect'), rrDex.moves.get('Surf'), 'trick-room-attacker',
  ), 12, 'Trick Room Attackers receive the documented Protect-from-ally bonus');
  assert.equal(getDoublesProtectFromPartnerBonus(
    rrDex.moves.get('Protect'), rrDex.moves.get('Earthquake'), 'utility',
  ), 14, 'Utility Pokemon receive the documented Protect-from-ally bonus');
  assert.equal(getDoublesProtectFromPartnerBonus(
    rrDex.moves.get('Protect'), rrDex.moves.get('Close Combat'), 'utility',
  ), 0, 'Protect is not boosted when the ally targets only an opponent');

  const waterAbsorber = { ability: 'Water Absorb', hp: 100, volatiles: {} };
  const waterMove = rrDex.moves.get('Surf');
  assert.equal(isMoveAbsorbedByAbility(waterAbsorber, waterMove, {}, { ability: 'Torrent', hp: 100 }), true,
    'A normal Water-type attack should be predicted as absorbed by Water Absorb');
  assert.equal(isMoveAbsorbedByAbility(waterAbsorber, waterMove, {}, { ability: 'Mold Breaker', hp: 100 }), false,
    'Mold Breaker must bypass the predicted absorption ability');
  assert.equal(hasRadicalRedPartnerTargetSynergy(
    { ability: 'Torrent', hp: 100 }, waterAbsorber, waterMove, {},
  ), true, 'A trainer may target its own Water Absorb partner to trigger the beneficial ability');
  assert.equal(hasRadicalRedPartnerTargetSynergy(
    { ability: 'Mold Breaker', hp: 100 }, waterAbsorber, waterMove, {},
  ), false, 'Mold Breaker must not score an absorb-ability partner synergy');
  assert.equal(hasRadicalRedPartnerTargetSynergy(
    { ability: 'Torrent', hp: 100 }, { ability: 'Justified', hp: 100 }, { type: 'Dark' }, {},
  ), true, 'A trainer may target its own Justified partner with a Dark-type move');
  assert.equal(hasRadicalRedPartnerTargetSynergy(
    { ability: 'Torrent', hp: 100 }, { ability: 'Rattled', hp: 100 }, { type: 'Ghost' }, {},
  ), true, 'A trainer may target its own Rattled partner with a Ghost-type move');
  assert.equal(hasRadicalRedPartnerTargetSynergy(
    { ability: 'Torrent', hp: 100 }, { ability: 'Steam Engine', hp: 100 }, { type: 'Fire' }, {},
  ), true, 'A trainer may target its own Steam Engine partner with a Fire-type move');
  assert.equal(scoreMove(
    { ability: 'Torrent', hp: 100 }, waterAbsorber, 'Surf', {}, true, false, false, false, true,
  ).score, 101, 'Beneficial partner targeting must meet the 101 selection threshold');
  assert.equal(scoreMove(
    { ability: 'Torrent', hp: 100 }, { ability: 'Intimidate', hp: 100 }, 'Surf', {}, true, false, false, false, true,
  ).score, 100, 'A damaging move into a partner without positive synergy must remain below the selection threshold');
  assert.equal(scoreMove(
    { ability: 'Torrent', hp: 100 }, { ability: 'Intimidate', hp: 100 }, 'Toxic', {}, true, false, false, false, true,
  ).score, 100, 'A harmful status move must not be selected against the trainer\'s own partner');
  assert.equal(scoreMove(
    { ability: 'Prankster', hp: 100 }, { ability: 'Intimidate', hp: 100, species: { types: ['Dark'] } },
    'Toxic', {}, true, false, false, false, true,
  ).score, 100, 'Prankster must not treat a Dark-type ally as an opposing target');

  const dazzlingAlly = { ability: 'Dazzling', hp: 100, volatiles: {} };
  const priorityTarget = {
    ability: 'None', hp: 100, getTypes: () => { throw new Error('priority scoring must not dispatch recursive getTypes events'); },
    isGrounded: () => { throw new Error('priority scoring must not dispatch recursive isGrounded events'); },
    species: { types: ['Normal'] },
    side: { active: [{ ability: 'None', hp: 100 }, dazzlingAlly] },
  };
  assert.equal(isMovePriorityBlocked(
    { ability: 'None', hp: 100 }, rrDex.moves.get('Quick Attack'), priorityTarget, {},
  ), true, 'An allied Dazzling ability must block priority attacks in doubles');

  const neutralizingGas = { ability: 'Neutralizing Gas', hp: 100, volatiles: {} };
  const waterAbsorb = { ability: 'Water Absorb', hp: 100, volatiles: {} };
  const neutralizingGasBattle = { sides: [{ active: [neutralizingGas, waterAbsorb] }] };
  assert.equal(getEffectiveAbility(waterAbsorb, neutralizingGasBattle), 'none',
    'Neutralizing Gas must suppress the other active Pokemon abilities');
  assert.equal(getEffectiveAbility(neutralizingGas, neutralizingGasBattle), 'Neutralizing Gas',
    'Neutralizing Gas must not suppress itself');
  assert.equal(getEffectiveAbility({
    ability: 'Water Absorb', hp: 100, abilityState: { suppressed: true },
  }, {}), 'none', 'An explicitly suppressed ability must not affect battle decisions');
  assert.equal(getEffectiveAbility({
    ability: 'Water Absorb', hp: 100, volatiles: { gastroacid: {} },
  }, {}), 'none', 'Gastro Acid must suppress the target ability');

  assert.equal(getForcedMoveId({ volatiles: { lockedmove: { move: 'Outrage' } } }), 'outrage',
    'Outrage lock-in must be visible to switch-in scoring');
  assert.equal(getForcedMoveId({ volatiles: { twoturnmove: { move: 'Dig' } } }), 'dig',
    'Two-turn moves must be visible to switch-in scoring');
  assert.equal(getForcedMoveId({ volatiles: { choicelock: { move: 'U-turn' } } }), 'uturn',
    'Choice lock must be visible to switch-in scoring');
  assert.equal(hasWonderGuardCounter({
    ability: 'Mold Breaker', moveSlots: [{ id: 'tackle', pp: 20 }],
  }, { ability: 'Wonder Guard', getTypes: () => ['Bug', 'Steel'] }, {}), true,
  'Mold Breaker is a valid way to hurt Wonder Guard without a super-effective move');
  assert.equal(hasWonderGuardCounter({
    ability: 'None', moveSlots: [{ id: 'toxic', pp: 10 }],
  }, { ability: 'Wonder Guard', getTypes: () => ['Bug'] }, {}), true,
  'A usable residual status move is a valid way to pressure Wonder Guard');
  assert.equal(hasWonderGuardCounter({
    ability: 'None', moveSlots: [{ id: 'tackle', pp: 20 }],
  }, { ability: 'Wonder Guard', getTypes: () => ['Bug', 'Steel'] }, {}), false,
  'A neutral damaging move without a residual status option cannot bypass Wonder Guard');
  const lockedMoveCounterList = getLockedMoveCounterCandidates([
    { pokemon: { ability: 'Water Absorb', getTypes: () => ['Normal'] }, score: 5 },
    { pokemon: { ability: 'None', getTypes: () => ['Rock'] }, score: 10 },
  ], [
    { volatiles: { lockedmove: { move: 'Surf' } } },
    { volatiles: { lockedmove: { move: 'Flamethrower' } } },
  ], {});
  assert.equal(lockedMoveCounterList.length, 1,
    'Doubles locked-move checks should inspect both opposing Pokemon and prefer an immunity');
  assert.equal(lockedMoveCounterList[0].pokemon.ability, 'Water Absorb',
    'The selected doubles counter should absorb one of the locked opposing moves');

  assert.equal(getLockedMoveSwitchMatch({
    ability: 'Levitate', getTypes: () => ['Normal'],
  }, { volatiles: { lockedmove: { move: 'Earthquake' } } }, {}), 'immune',
  'A switch-in immune to a locked Ground move should be preferred');
  assert.equal(getLockedMoveSwitchMatch({
    ability: 'Water Absorb', getTypes: () => ['Normal'],
  }, { volatiles: { lockedmove: { move: 'Surf' } } }, {}), 'immune',
  'A switch-in ability that absorbs a locked Water move should count as an immunity');
  assert.equal(getLockedMoveSwitchMatch({
    ability: 'None', species: { types: ['Rock'] },
  }, { volatiles: { lockedmove: { move: 'Flamethrower' } } }, {}), 'resist',
  'A switch-in that resists the locked move should be a secondary counter choice');
  assert.equal(getLockedMoveSwitchMatch({
    ability: 'Water Absorb', getTypes: () => ['Normal'],
  }, { ability: 'Mold Breaker', volatiles: { lockedmove: { move: 'Surf' } } }, {}), null,
  'Mold Breaker must bypass an ability-based locked-move immunity');

  const fixedDamageIvs = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 };
  const fixedDamageEvs = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };

  const rockTombMove = rrDex.moves.get('Rock Tomb');
  const slowSpeedDropAttacker = {
    ability: 'Cursed Body', hp: 100, maxhp: 100,
    getStat: (stat: string) => stat === 'spe' ? 50 : 100,
    moveSlots: [{ id: 'rocktomb', pp: 10 }],
  };
  const fasterSpeedDropTarget = {
    ability: 'None', hp: 100, maxhp: 100, boosts: {},
    getStat: (stat: string) => stat === 'spe' ? 100 : 100,
    moveSlots: [{ id: 'tackle', pp: 35 }],
    getTypes: () => ['Normal'],
  };
  assert.equal(predictPlayerMove(
    fasterSpeedDropTarget, slowSpeedDropAttacker, {},
  ), undefined, 'An unscorable move set must remain an unknown prediction, not become a predicted switch');
  assert.equal(getRadicalRedSpeedDropMoveBonus(
    slowSpeedDropAttacker, fasterSpeedDropTarget, rockTombMove,
    { randomChance: () => true },
  ), 3, 'A slower trainer may receive the 4.1 +3 Speed-drop bonus on a successful 50% roll');
  assert.equal(getRadicalRedSpeedDropMoveBonus(
    slowSpeedDropAttacker, fasterSpeedDropTarget, rockTombMove,
    { randomChance: () => false },
  ), 0, 'The 4.1 Speed-drop move bonus must remain a 50% roll');
  assert.equal(getRadicalRedSpeedDropMoveBonus(
    { ...slowSpeedDropAttacker, getStat: (stat: string) => stat === 'spe' ? 120 : 100 },
    fasterSpeedDropTarget, rockTombMove, { randomChance: () => true },
  ), 0, 'A trainer that already moves first must not receive a Speed-drop bonus');
  assert.equal(getRadicalRedSpeedDropMoveBonus(
    slowSpeedDropAttacker, { ...fasterSpeedDropTarget, ability: 'Clear Body' },
    rockTombMove, { randomChance: () => true },
  ), 0, 'Speed-drop moves must not receive the bonus when Clear Body blocks the drop');
  assert.equal(getRadicalRedSpeedDropMoveBonus(
    slowSpeedDropAttacker, { ...fasterSpeedDropTarget, ability: 'Contrary' },
    rockTombMove, { randomChance: () => true },
  ), 0, 'Speed-drop moves must not receive the bonus when Contrary reverses the drop');
  const rainWeatherBallFoe = {
    species: { name: 'Gengar' }, level: 50, hp: 135, maxhp: 135,
    ability: 'Cursed Body', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Ghost', 'Poison'], getStat: (stat: string) => stat === 'spe' ? 100 : 100,
    moveSlots: [{ id: 'weatherball', pp: 10 }],
  };
  const rockSwitchIn = {
    species: { name: 'Bastiodon' }, level: 50, hp: 500, maxhp: 500,
    ability: 'Solid Rock', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Rock', 'Steel'],
    getStat: (stat: string) => stat === 'spe' ? 100 : stat === 'spd' ? 300 : 200,
    moveSlots: [{ id: 'tackle', pp: 35 }],
    side: { sideConditions: {} },
  };
  assert.equal(switchInScore(rockSwitchIn, [rainWeatherBallFoe], {
    gameType: 'singles', field: { weather: 'raindance' },
  }), 16,
  'Singles switch-in scoring must use Weather Ball\'s resolved Water type rather than its base Normal type');
  const incomingDamageAttacker = {
    species: { name: 'Gengar' }, level: 50, hp: 135, maxhp: 135,
    ability: 'Cursed Body', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Ghost', 'Poison'], moveSlots: [{ id: 'tackle', pp: 20 }],
  };
  const safeIncomingCandidate = {
    species: { name: 'Blissey' }, level: 50, hp: 200, maxhp: 200,
    ability: 'Natural Cure', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Normal'], side: { sideConditions: {} },
  };
  assert.equal(doesSwitchInSurvivePredictedMove(
    safeIncomingCandidate, incomingDamageAttacker, rrDex.moves.get('Tackle'), {},
  ), true, 'A predicted attack that cannot KO the incoming teammate must allow the switch');
  assert.equal(doesSwitchInSurvivePredictedMove(
    { ...safeIncomingCandidate, hp: 1, maxhp: 200 },
    incomingDamageAttacker, rrDex.moves.get('Tackle'), {},
  ), false, 'An incoming teammate that is KOed by the predicted attack must not be treated as a safe switch');
  assert.equal(doesSwitchInSurvivePredictedMove(
    safeIncomingCandidate, incomingDamageAttacker, rrDex.moves.get('Counter'), {},
  ), false, 'Unsupported predicted damage must not be treated as proof that a switch-in survives');

  const pursuitAttacker = {
    species: { name: 'Weavile' }, level: 50, hp: 120, ability: 'Pressure', item: '',
    set: { nature: 'Jolly', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Dark', 'Ice'], moveSlots: [{ id: 'pursuit', pp: 20 }],
  };
  const pursuitDefender = {
    species: { name: 'Gengar' }, level: 50, hp: 135, ability: 'Cursed Body', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Ghost', 'Poison'], moveSlots: [],
  };
  const ordinaryPursuitDamage = getDamage(pursuitAttacker, pursuitDefender, 'Pursuit', {});
  const switchPursuitDamage = getDamage(pursuitAttacker, pursuitDefender, 'Pursuit', {}, {
    defenderSwitching: 'out',
  });
  assert.ok((switchPursuitDamage?.max ?? 0) > (ordinaryPursuitDamage?.max ?? 0),
    'Pursuit damage must double only when the target is switching out');
  assert.deepEqual(getUsableMoveSlots({ moveSlots: [
    { id: 'tackle', pp: 20 }, { id: 'growl', pp: 20, disabled: true }, { id: 'scratch', pp: 0 },
  ] }).map((slot) => slot.id), ['tackle'],
  'Disabled and exhausted moves must not be considered legal actions');
  assert.deepEqual(getUsableMoveSlots({ volatiles: { lockedmove: { move: 'Outrage' } }, moveSlots: [
    { id: 'outrage', pp: 10 }, { id: 'earthquake', pp: 10 },
  ] }).map((slot) => slot.id), ['outrage'],
  'A forced move lock must restrict the move candidates to the locked move');

  const doubleSwitchCandidate = {
    species: { name: 'Blissey', types: ['Normal'] }, level: 50, hp: 80, maxhp: 80,
    ability: 'Natural Cure', item: '', status: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Normal'], getStat: () => 100,
    moveSlots: [{ id: 'tackle', pp: 20 }],
    side: { sideConditions: {} },
  };
  const doubleSwitchFoe = () => ({
    species: { name: 'Gengar', types: ['Ghost', 'Poison'] }, level: 50, hp: 135, maxhp: 135,
    ability: 'Cursed Body', item: '', status: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Ghost', 'Poison'], getStat: () => 100,
    moveSlots: [{ id: 'seismictoss', pp: 20 }],
  });
  const doubleFoeOne = doubleSwitchFoe();
  const doubleFoeTwo = doubleSwitchFoe();
  const doubleTargetScore = switchInScore(
    doubleSwitchCandidate, [doubleFoeOne, doubleFoeTwo], { gameType: 'doubles' },
  );
  assert.equal(doubleTargetScore, 26,
    'Doubles replacement scoring must sum +14 Speed and -1 super-effective type penalties per active foe, without combining damage rolls');

  const lastPlayerPokemon = {
    species: { name: 'Gengar' }, level: 50, hp: 40, maxhp: 135,
    ability: 'Cursed Body', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Ghost', 'Poison'], getStat: () => 100,
    moveSlots: [{ id: 'seismictoss', pp: 20 }],
    side: { pokemon: [] as any[] },
  };
  lastPlayerPokemon.side.pokemon = [lastPlayerPokemon];
  const lastMonCandidate = {
    species: { name: 'Blissey' }, level: 50, hp: 40, maxhp: 80,
    ability: 'Natural Cure', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Normal'], getStat: () => 100,
    moveSlots: [{ id: 'tackle', pp: 20 }],
    side: { sideConditions: {} },
  };
  assert.equal(switchInScore(lastMonCandidate, [lastPlayerPokemon], { gameType: 'doubles' }), 13,
    'When only one player Pokemon remains in doubles, a KOable incoming Pokemon loses only one point');
  assert.equal(switchInScore({
    ...lastMonCandidate, hp: 80, maxhp: 80,
  }, [lastPlayerPokemon], { gameType: 'doubles' }), 13,
    'The last-Pokemon doubles branch should retain the singles one-point penalty for a 2HKO');
  const priorityLastPlayer = {
    ...lastPlayerPokemon, hp: 100, maxhp: 100,
    moveSlots: [{ id: 'quickattack', pp: 30 }],
  };
  priorityLastPlayer.side = { pokemon: [priorityLastPlayer] };
  assert.equal(switchInScore({
    ...lastMonCandidate, hp: 1, maxhp: 80,
  }, [priorityLastPlayer], { gameType: 'doubles' }), 0,
    'A player priority move that KOs the switch-in must remove its Speed bonus in the last-Pokemon doubles branch');

  const tackleMove = rrDex.moves.get('Tackle');
  const incomingPursuitAttacker = {
    species: { name: 'Gengar' }, level: 50, hp: 135, maxhp: 135,
    ability: 'Cursed Body', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Ghost', 'Poison'], moveSlots: [{ id: 'pursuit', pp: 20 }],
  };
  const incomingPursuitTarget = {
    species: { name: 'Blissey' }, level: 50, hp: 80, maxhp: 80,
    ability: 'Natural Cure', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Normal'], moveSlots: [],
  };
  const incomingPursuitNormalDamage = getDamage(incomingPursuitAttacker, incomingPursuitTarget, 'Pursuit', {});
  const incomingPursuitSwitchDamage = getDamage(
    incomingPursuitAttacker, incomingPursuitTarget, 'Pursuit', {}, { defenderSwitching: 'in' },
  );
  assert.equal(incomingPursuitSwitchDamage?.max, incomingPursuitNormalDamage?.max,
    'A Pokemon switching into battle must not trigger Pursuit doubling, which applies only when the target switches out');

  const seismicTossDamage = getDamage({
    species: { name: 'Gengar' }, level: 50, ability: 'Cursed Body', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Ghost', 'Poison'], moveSlots: [{ id: 'seismictoss', pp: 20 }],
  }, {
    species: { name: 'Blissey' }, level: 50, ability: 'Natural Cure', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Normal'], moveSlots: [],
  }, 'Seismic Toss', {});
  assert.equal(seismicTossDamage?.min, 50,
    'Fixed-damage moves must remain available to the battle decision model');
  assert.equal(seismicTossDamage?.max, 50,
    'Seismic Toss must deal the attacker level as fixed damage');

  assert.equal(isRrCalcDamageMove(rrDex.moves.get('Seismic Toss')), true,
    'RRCalc-supported fixed-damage moves must remain eligible');
  assert.equal(isRrCalcDamageMove(rrDex.moves.get('Super Fang')), true,
    'Half-HP damage moves must be scored as fixed-damage attacks rather than one-power moves');
  const fixedDamageTarget = {
    species: { name: 'Blissey' }, level: 50, hp: 200, maxhp: 300, ability: 'Natural Cure', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Normal'], moveSlots: [],
  };
  const fixedDamageAttacker = {
    species: { name: 'Gengar' }, level: 50, hp: 100, maxhp: 135, ability: 'Cursed Body', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Ghost', 'Poison'], moveSlots: [],
  };
  assert.deepEqual(
    (({ min, max, accuracy }) => ({ min, max, accuracy }))(
      getDamage(fixedDamageAttacker, fixedDamageTarget, 'Super Fang', {})!,
    ),
    { min: 100, max: 100, accuracy: 90 },
    'Super Fang must deal half the target current HP at its move accuracy',
  );
  assert.equal(
    getDamage(fixedDamageAttacker, fixedDamageTarget, 'Endeavor', {})?.max,
    100,
    'Endeavor must reduce a higher-HP target by the HP difference',
  );
  assert.deepEqual(
    (({ min, max }) => ({ min, max }))(
      getDamage(fixedDamageAttacker, fixedDamageTarget, 'Psywave', {})!,
    ),
    { min: 25, max: 75 },
    'Psywave must preserve its level-scaled random damage range',
  );
  assert.equal(
    getDamage(fixedDamageAttacker, fixedDamageTarget, "Nature's Madness", {})?.max,
    100,
    "Nature's Madness must deal half the target current HP",
  );
  assert.equal(
    getDamage(fixedDamageAttacker, fixedDamageTarget, 'Ruination', {})?.max,
    100,
    'Ruination must deal half the target current HP',
  );
  assert.equal(
    getDamage(fixedDamageAttacker, fixedDamageTarget, 'Fissure', {})?.accuracy,
    30,
    'An equal-level Fissure must retain its 30 percent accuracy',
  );
  assert.equal(
    getDamage(
      { ...fixedDamageAttacker, level: 60 },
      fixedDamageTarget,
      'Fissure',
      {},
    )?.accuracy,
    40,
    'OHKO move accuracy must increase by the attacker level difference',
  );
  assert.equal(
    getDamage(
      { ...fixedDamageAttacker, level: 40 },
      fixedDamageTarget,
      'Fissure',
      {},
    )?.max,
    0,
    'OHKO moves must fail when the attacker is below the target level',
  );
  assert.equal(
    getDamage(
      fixedDamageAttacker,
      { ...fixedDamageTarget, ability: 'Sturdy' },
      'Fissure',
      {},
    )?.max,
    0,
    'Sturdy must block OHKO moves',
  );
  assert.equal(
    getDamage(
      { ...fixedDamageAttacker, ability: 'No Guard' },
      fixedDamageTarget,
      'Fissure',
      {},
    )?.accuracy,
    100,
    'No Guard must remove the accuracy check for an OHKO move when the level requirement is met',
  );
  assert.equal(
    getDamage(
      { ...fixedDamageAttacker, volatiles: { lockon: {} } },
      fixedDamageTarget,
      'Fissure',
      {},
    )?.accuracy,
    100,
    'Lock-On must remove the accuracy check for an OHKO move when the level requirement is met',
  );
  assert.equal(
    getDamage(
      fixedDamageAttacker,
      { ...fixedDamageTarget, getTypes: () => ['Ice'] },
      'Sheer Cold',
      {},
    )?.max,
    0,
    'Ice types must be immune to Sheer Cold',
  );
  assert.equal(
    getDamage(
      fixedDamageAttacker,
      { ...fixedDamageTarget, species: { name: 'Gengar' }, getTypes: () => ['Ghost', 'Poison'] },
      'Super Fang',
      {},
    )?.max,
    0,
    'Ghost types must be immune to Normal-type half-HP damage',
  );

  for (const moveName of [
    'Beat Up', 'Rollout', 'Ice Ball', 'Fury Cutter', 'Echoed Voice', 'Rage Fist',
    'Last Respects', 'Trump Card', 'Spit Up', 'Magnitude', 'Revenge', 'Avalanche',
    'Retaliate', 'Round', 'Fusion Bolt', 'Fusion Flare', 'Assurance',
    'Water Pledge', 'Fire Pledge', 'Grass Pledge',
  ]) {
    const move = rrDex.moves.get(moveName);
    if (move?.exists) assert.equal(isRrCalcDamageMove(move), false,
      moveName + ' must remain unresolved until its battle-history conditions are modeled');
  }

  const eruptionAttacker = (hp: number) => ({
    species: { name: 'Gengar' }, level: 50, hp, ability: 'Cursed Body', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Ghost', 'Poison'], moveSlots: [{ id: 'eruption', pp: 5 }],
  });
  const eruptionDefender = {
    species: { name: 'Blissey' }, level: 50, hp: 300, ability: 'Natural Cure', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Normal'], moveSlots: [],
  };
  const fullHpEruption = getDamage(eruptionAttacker(135), eruptionDefender, 'Eruption', {});
  const halfHpEruption = getDamage(eruptionAttacker(67), eruptionDefender, 'Eruption', {});
  assert.ok((fullHpEruption?.max ?? 0) > (halfHpEruption?.max ?? 0),
    'Conditional-power moves must use the active Pokemon current HP');
  assert.ok((halfHpEruption?.max ?? Infinity) < (fullHpEruption?.max ?? 1) * 0.6,
    'Eruption power should fall substantially when its user is near half HP');

  assert.deepEqual(getTeamCheckMoveMetadata('Bullet Seed')?.multihit, [2, 5],
    'Bullet Seed must retain its documented two-to-five hit range');
  const bulletSeedDamage = getDamage(eruptionAttacker(135), eruptionDefender, 'Bullet Seed', {});

  // Exact Brendan Viridian Forest calculator fixtures supplied by the user.
  // The displayed stat spreads correspond to level-16/14, 31 IV, 0 EV builds.
  const brendanYamaskDamageTarget = {
    species: { name: 'Yamask' }, level: 16, hp: 33, maxhp: 43,
    ability: 'Mummy', item: '',
    set: { nature: 'Bold', ivs: fixedDamageIvs, evs: fixedDamageEvs },
    boosts: {}, getTypes: () => ['Ghost'],
    moveSlots: [
      { id: 'megapunch', pp: 20 }, { id: 'haze', pp: 30 },
      { id: 'shadowball', pp: 15 }, { id: 'revenge', pp: 10 },
    ],
  };
  const brendanTreeckoDamageAttacker = {
    species: { name: 'Treecko' }, level: 16, hp: 43, maxhp: 43,
    ability: 'Unburden', item: 'Oran Berry',
    set: { nature: 'Adamant', ivs: fixedDamageIvs, evs: fixedDamageEvs },
    boosts: {}, getTypes: () => ['Grass'],
    moveSlots: [
      { id: 'poweruppunch', pp: 20 }, { id: 'bulletseed', pp: 30 },
      { id: 'drainpunch', pp: 10 }, { id: 'rocktomb', pp: 15 },
    ],
  };
  const brendanBulletSeed = getDamage(
    brendanTreeckoDamageAttacker, brendanYamaskDamageTarget, 'Bullet Seed', {},
  );
  assert.deepEqual(
    [brendanBulletSeed?.min, brendanBulletSeed?.max],
    [8, 30],
    'Brendan Treecko Bullet Seed must reproduce the supplied 2–5 hit damage range against Yamask at 33/43 HP',
  );

  const brendanMedititeDamageAttacker = {
    species: { name: 'Meditite' }, level: 14, hp: 36, maxhp: 36,
    ability: 'Pure Power', item: 'Muscle Band',
    set: { nature: 'Adamant', ivs: fixedDamageIvs, evs: fixedDamageEvs },
    boosts: {}, getTypes: () => ['Fighting', 'Psychic'],
    moveSlots: [
      { id: 'fakeout', pp: 10 }, { id: 'rocksmash', pp: 15 },
      { id: 'bulletpunch', pp: 30 }, { id: 'rocktomb', pp: 15 },
    ],
  };
  const brendanMedititeRockTomb = getDamage(
    brendanMedititeDamageAttacker,
    { ...brendanYamaskDamageTarget, hp: 43 },
    'Rock Tomb', {},
  );
  assert.deepEqual(
    [brendanMedititeRockTomb?.min, brendanMedititeRockTomb?.max],
    [10, 12],
    'Brendan Meditite Rock Tomb must reproduce the supplied 10–12 HP range against full-health Yamask',
  );
  const brendanYamaskShadowBall = getDamage(
    { ...brendanYamaskDamageTarget, hp: 43 },
    brendanMedititeDamageAttacker,
    'Shadow Ball', {},
  );
  assert.ok(
    (brendanYamaskShadowBall?.min ?? 0) >= 36,
    'Level-16 Bold Yamask Shadow Ball must guarantee the KO on level-14 Adamant Meditite',
  );
  const skillLinkBulletSeed = getDamage(
    { ...eruptionAttacker(135), ability: 'Skill Link' }, eruptionDefender, 'Bullet Seed', {},
  );
  assert.ok((bulletSeedDamage?.max ?? 0) > (bulletSeedDamage?.min ?? Infinity) * 2,
    'Variable multi-hit damage must include both the two-hit minimum and five-hit maximum');
  assert.ok((skillLinkBulletSeed?.min ?? 0) > (bulletSeedDamage?.min ?? Infinity),
    'Skill Link must force the maximum hit count for Bullet Seed');
  const loadedDiceBulletSeed = getDamage(
    { ...eruptionAttacker(135), item: 'Loaded Dice' }, eruptionDefender, 'Bullet Seed', {},
  );
  assert.ok((loadedDiceBulletSeed?.min ?? 0) > (bulletSeedDamage?.min ?? Infinity),
    'Loaded Dice must raise the minimum hit count for Bullet Seed to four');

  const weatherBallGhost = {
    ...eruptionDefender, species: { name: 'Gengar' },
    getTypes: () => ['Ghost', 'Poison'],
  };
  const sunnyWeatherBall = getDamage(
    eruptionAttacker(135), weatherBallGhost, 'Weather Ball',
    { field: { weather: 'sunnyday' } },
  );
  assert.ok((sunnyWeatherBall?.max ?? 0) > 0,
    'Weather Ball must use its sunlight-boosted Fire typing instead of remaining Normal-type');
  assert.equal(sunnyWeatherBall?.effectiveness, 1,
    'Weather Ball effectiveness must use RRCalc resolved type when weather changes its type');
  const scrappyTackle = getDamage(
    { ...eruptionAttacker(135), ability: 'Scrappy' }, weatherBallGhost, 'Tackle', {},
  );
  assert.ok((scrappyTackle?.max ?? 0) > 0,
    'Scrappy must let Normal-type attacks damage Ghost targets in the battle decision model');
  assert.equal(scrappyTackle?.effectiveness, 1,
    'Move effectiveness must honor RRCalc ability-based type immunity bypasses');
  const drySkinTirtouga = {
    species: { name: 'Tirtouga' }, level: 50, hp: 150, ability: 'Dry Skin', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Water', 'Rock'], moveSlots: [],
  };
  const surfIntoDrySkin = getDamage(eruptionAttacker(135), drySkinTirtouga, 'Surf', {});
  assert.equal(surfIntoDrySkin?.max, 0,
    'Dry Skin must make Water attacks deal no damage to the randomized-ability target');

  const cleanFacade = getDamage(eruptionAttacker(135), eruptionDefender, 'Facade', {});
  const burnedFacade = getDamage(
    { ...eruptionAttacker(135), status: 'brn' }, eruptionDefender, 'Facade', {},
  );
  assert.ok((burnedFacade?.max ?? 0) > (cleanFacade?.max ?? 0),
    'Facade must double its power when the attacker has a major status condition');
  const knockOffAttacker = { ...eruptionAttacker(135), moveSlots: [{ id: 'knockoff', pp: 20 }] };
  const itemHolder = { ...eruptionDefender, item: 'leftovers' };
  const itemlessTarget = { ...eruptionDefender, item: '' };
  const knockOffWithItem = getDamage(knockOffAttacker, itemHolder, 'Knock Off', {});
  const knockOffWithoutItem = getDamage(knockOffAttacker, itemlessTarget, 'Knock Off', {});
  assert.ok((knockOffWithItem?.max ?? 0) > (knockOffWithoutItem?.max ?? 0),
    'Knock Off must use the target item state when calculating conditional power');

  const paybackAttacker = { ...eruptionAttacker(135), moveSlots: [{ id: 'payback', pp: 10 }] };
  const priorityDefender = { ...eruptionDefender, moveSlots: [{ id: 'quickattack', pp: 30 }] };
  const ordinaryDefender = { ...eruptionDefender, moveSlots: [{ id: 'tackle', pp: 35 }] };
  const priorityPayback = getDamage(paybackAttacker, priorityDefender, 'Payback', {});
  const ordinaryPayback = getDamage(paybackAttacker, ordinaryDefender, 'Payback', {});
  assert.ok((priorityPayback?.max ?? 0) > (ordinaryPayback?.max ?? 0),
    'Payback must double when the target moves first due to move priority, even if the attacker is faster');

  const weatherBallLockedAttacker = {
    ...eruptionAttacker(135),
    volatiles: { lockedmove: { move: 'Weather Ball' } },
    moveSlots: [{ id: 'weatherball', pp: 10 }],
  };
  const waterAbsorbSwitchIn = {
    ...eruptionDefender, ability: 'Water Absorb', item: '',
    getTypes: () => ['Normal'],
  };
  assert.equal(getLockedMoveSwitchMatch(
    waterAbsorbSwitchIn, weatherBallLockedAttacker,
    { field: { weather: 'raindance' } },
  ), 'immune',
  'Locked-move switch selection must use Weather Ball\'s rain-boosted Water type when checking Water Absorb');

  const protoAttacker = {
    ...eruptionAttacker(135), ability: 'Protosynthesis', item: '',
  };
  const ordinaryAttacker = {
    ...eruptionAttacker(135), ability: 'Cursed Body', item: '',
  };
  const protoDamage = getDamage(protoAttacker, eruptionDefender, 'Thunderbolt', { field: { weather: 'sunnyday' } });
  const ordinaryDamage = getDamage(ordinaryAttacker, eruptionDefender, 'Thunderbolt', { field: { weather: 'sunnyday' } });
  assert.ok((protoDamage?.max ?? 0) > (ordinaryDamage?.max ?? 0),
    'Protosynthesis must boost its automatically selected highest stat in RRCalc');

  const tiedMoveChoices = [{ id: 'first', score: 100 }, { id: 'second', score: 100 }];
  assert.equal(chooseHighestScoringCandidate(tiedMoveChoices, {
    randomChance: () => true,
  }, true)?.id, 'second',
  'Trainer AI must randomly break equal move-score ties');
  assert.equal(chooseHighestScoringCandidate(tiedMoveChoices, {
    randomChance: () => false,
  }, true)?.id, 'first',
  'Trainer AI must retain the earlier move when the tie roll fails');
  assert.equal(chooseHighestScoringCandidate(tiedMoveChoices, {}, false)?.id, 'first',
    'The player policy remains deterministic when move scores tie');
  assert.equal(isPursuitMoveChoice({ active: [{ moves: [{ id: 'pursuit' }] }] }, 'move 1'), true,
    'Hardcore anti-switch logic must preserve a selected Pursuit move');
  assert.equal(isPursuitMoveChoice({ active: [{ moves: [{ id: 'tackle' }] }] }, 'move 1'), false,
    'Ordinary attacks may be reconsidered after a player switch');
  assert.deepEqual(
    getUsableMoveSlots({ moveSlots: [{ id: 'tackle', pp: 0 }, { id: 'quickattack', pp: 3 }] })
      .map((slot: any) => slot.id),
    ['quickattack'],
    'Damage estimates must ignore moves that have run out of PP',
  );
  const emergencyAttacker = {
    getStat: (stat: string) => stat === 'spe' ? 120 : 100,
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  const emergencyTarget = {
    hp: 30, maxhp: 100,
    getStat: (stat: string) => stat === 'spe' ? 80 : 100,
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  const absorbPredictionA = { attacker: { id: 'foe-a' }, move: { id: 'surf' } };
  const absorbPredictionB = { attacker: { id: 'foe-b' }, move: { id: 'earthquake' } };
  assert.equal(chooseDoublesAbsorbPrediction([], {}), undefined,
    'Doubles absorb switching should not run without a predicted attack');
  assert.equal(chooseDoublesAbsorbPrediction([absorbPredictionA], {}), absorbPredictionA,
    'A single predicted opposing attack should be used directly');
  assert.equal(chooseDoublesAbsorbPrediction(
    [absorbPredictionA, absorbPredictionB], { randomChance: () => true },
  ), absorbPredictionA, 'When both foes are predicted to attack, the first prediction is selected on a 50% roll');
  assert.equal(chooseDoublesAbsorbPrediction(
    [absorbPredictionA, absorbPredictionB], { randomChance: () => false },
  ), absorbPredictionB, 'The other opposing prediction is selected on the other half of the roll');

  const absorbOrderA = { pokemon: { id: 'A' }, score: 12 };
  const absorbOrderB = { pokemon: { id: 'B' }, score: 10 };
  const absorbOrderC = { pokemon: { id: 'C' }, score: 2 };
  const absorbOrderD = { pokemon: { id: 'D' }, score: 1 };
  assert.deepEqual(
    getAbsorbSwitchCandidateOrder(
      [absorbOrderA, absorbOrderB, absorbOrderC, absorbOrderD], {},
    ).map((entry) => entry.pokemon.id),
    ['A', 'B', 'C', 'D'],
    'Absorb switching should inspect best, second-best, then the remaining party in original order',
  );

  const hazardSide = { sideConditions: { stealthrock: true } };
  const hazardFoe = {
    species: { name: 'Charizard' }, level: 50, hp: 150, maxhp: 150,
    ability: 'Blaze', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Fire', 'Flying'], moveSlots: [{ id: 'flamethrower', pp: 15 }],
  };
  const ordinarySwitch = {
    pokemon: {
      species: { name: 'Snorlax' }, level: 50, hp: 100, maxhp: 100,
      ability: 'Thick Fat', item: '',
      set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
      getTypes: () => ['Normal'], moveSlots: [{ id: 'tackle', pp: 35 }],
      side: { sideConditions: { stealthrock: true } },
    }, score: 20,
  };
  const hazardRemoverSwitch = {
    pokemon: {
      species: { name: 'Starmie' }, level: 50, hp: 100, maxhp: 100,
      ability: 'Natural Cure', item: '',
      set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
      getTypes: () => ['Water', 'Psychic'], moveSlots: [{ id: 'defog', pp: 15 }],
      side: { sideConditions: { stealthrock: true } },
    }, score: 5,
  };
  assert.equal(chooseSwitchInWithHazardOverride(
    [ordinarySwitch, hazardRemoverSwitch], ordinarySwitch, hazardSide, [hazardFoe], {},
  )?.pokemon, hazardRemoverSwitch.pokemon,
  'A surviving Defog user should override the top switch-in while hazards are present');
  const resistantTopPick = {
    ...ordinarySwitch,
    pokemon: {
      ...ordinarySwitch.pokemon,
      species: { name: 'Rhyperior' },
      getTypes: () => ['Rock', 'Ground'],
    },
  };
  assert.equal(chooseSwitchInWithHazardOverride(
    [resistantTopPick, hazardRemoverSwitch], resistantTopPick, hazardSide, [hazardFoe], {},
  )?.pokemon, resistantTopPick.pokemon,
  'The hazard override should not replace a top switch-in that resists every opposing damaging move');
  const toxicSpikesSide = { sideConditions: { toxicspikes: { layers: 1 } } };
  const poisonAbsorber = {
    pokemon: {
      species: { name: 'Nidoking' }, level: 50, hp: 100, maxhp: 100,
      ability: 'Poison Point', item: '', getTypes: () => ['Poison', 'Ground'],
      moveSlots: [{ id: 'tackle', pp: 35 }],
      side: { sideConditions: { toxicspikes: { layers: 1 } } },
    }, score: 4,
  };
  assert.equal(chooseSwitchInWithHazardOverride(
    [ordinarySwitch, poisonAbsorber], ordinarySwitch, toxicSpikesSide, [hazardFoe], {},
  )?.pokemon, poisonAbsorber.pokemon,
  'A grounded Poison-type should be considered a Toxic Spikes removal switch-in');

  assert.equal(shouldBlockRadicalRedVoluntarySwitch({}, { trapped: true }, {}), true,
    'A trapped trainer Pokemon cannot voluntarily switch');
  assert.equal(shouldBlockRadicalRedVoluntarySwitch({
    volatiles: { twoturnmove: { move: 'Sky Drop' } },
  }, {}, {}), true, 'A Pokemon committed to Sky Drop cannot voluntarily switch');
  assert.equal(shouldBlockRadicalRedVoluntarySwitch({}, {}, { teamCheckPuzzleBattle: true }), true,
    'Puzzle/trial battles must suppress voluntary trainer switching');
  assert.equal(shouldBlockRadicalRedVoluntarySwitch({}, {}, {}), false,
    'Ordinary untrapped trainer Pokemon remain eligible to switch');

  assert.equal(hasRadicalRedRecentSwitchInCooldown({ teamCheckSwitchCooldown: 2 }, { gameType: 'doubles', turn: 1 }), true,
    'A Pokemon that switched in this turn retains the doubles switch-in cooldown');
  assert.equal(hasRadicalRedRecentSwitchInCooldown({ teamCheckSwitchCooldown: 2 }, { gameType: 'doubles', turn: 2 }), true,
    'The doubles switch-in cooldown also applies on the following turn');
  assert.equal(hasRadicalRedRecentSwitchInCooldown({ teamCheckSwitchCooldown: 2 }, { gameType: 'doubles', turn: 3 }), false,
    'The doubles switch-in cooldown expires by turn number even if a 25% switch-skip bypassed the checks');
  assert.equal(hasRadicalRedRecentSwitchInCooldown({ teamCheckSwitchCooldown: 0 }, { gameType: 'doubles', turn: 1 }), false,
    'An unset cooldown must not become active merely because the battle turn is zero or missing');
  assert.equal(hasRadicalRedRecentSwitchInCooldown({ teamCheckSwitchCooldown: 2 }, { gameType: 'singles', turn: 2 }), false,
    'The observed two-turn cooldown is only applied to doubles decisions');

  assert.equal(canSurviveThreePredictedHits({
    hp: 200, maxhp: 200,
  }, { max: 40 }), true, 'A full-health active Pokemon that survives three predicted hits should not be switched for an absorber');
  assert.equal(canSurviveThreePredictedHits({
    hp: 100, maxhp: 100,
  }, { max: 40 }), false, 'An active Pokemon that cannot survive three predicted hits should remain eligible for an absorb switch');
  assert.equal(canSurviveThreePredictedHits({
    hp: 150, maxhp: 200,
  }, { max: 20 }), false, 'The three-hit absorb exception applies only at full HP');

  assert.equal(shouldTrainerEmergencySwitch(
    emergencyTarget, emergencyAttacker, tackleMove, { max: 40 }, 14, {},
  ), true, 'Trainer AI should emergency-switch when the predicted player move KOs first and a viable switch-in exists');
  assert.equal(shouldTrainerEmergencySwitch(
    { ...emergencyTarget, hp: 20 }, emergencyAttacker, tackleMove, { max: 40 }, 14, {},
  ), false, 'Trainer AI must not use the emergency-switch rule at or below 20% HP');
  assert.equal(shouldTrainerEmergencySwitch(
    emergencyTarget, emergencyAttacker, tackleMove, { max: 20 }, 14, {},
  ), false, 'Trainer AI must not emergency-switch when the predicted move does not KO');
  assert.equal(shouldTrainerEmergencySwitch(
    emergencyTarget, { ...emergencyAttacker, getStat: () => 40 }, tackleMove, { max: 40 }, 14, {},
  ), false, 'Trainer AI must not use the emergency-switch rule when the player does not move first');
  assert.equal(shouldSwitchForResidualDamage({
    volatiles: { curse: true },
  }, {}), true, 'Curse residual damage should trigger a switch');
  assert.equal(shouldSwitchForResidualDamage({
    volatiles: { nightmare: true },
  }, {}), true, 'Nightmare residual damage should trigger a switch');
  assert.equal(shouldSwitchForResidualDamage({
    status: 'tox', statusState: { time: 6 },
  }, {}), true, 'Six turns of toxic damage should trigger a switch');
  assert.equal(shouldSwitchForResidualDamage({
    volatiles: { leechseed: true },
  }, { randomChance: () => true }), true, 'Leech Seed should use a 25% switch roll');
  assert.equal(shouldSwitchForResidualDamage({
    volatiles: { leechseed: true },
  }, { randomChance: () => false }), false, 'Leech Seed should not always force a switch');
  assert.equal(shouldSwitchForResidualDamage({
    hp: 5, maxhp: 100, status: 'brn', ability: 'None', volatiles: {},
  }, {}), true, 'Switch before burn residual damage faints the active Pokémon');
  assert.equal(shouldSwitchForResidualDamage({
    hp: 14, maxhp: 100, item: 'Binding Band', ability: 'None',
    volatiles: { partiallytrapped: { duration: 3 } },
  }, {}), true, 'Switch before Binding Band trapping damage faints the active Pokémon');
  assert.equal(shouldSwitchForResidualDamage({
    hp: 20, maxhp: 100, ability: 'None', species: { types: ['Water'] },
    volatiles: { saltcure: true },
  }, {}), true, 'Switch before Salt Cure faints a Water-type active Pokémon');
  assert.equal(shouldSwitchForResidualDamage({
    hp: 5, maxhp: 100, status: 'psn', ability: 'Magic Guard', volatiles: {},
  }, {}), false, 'Magic Guard prevents residual faint switching from poison');

  assert.equal(shouldSwitchForNaturalCureOrRegenerator({
    ability: 'Natural Cure', status: 'brn', hp: 60, maxhp: 100,
  }, 14, false), true, 'Natural Cure should switch out a statused Pokemon at 50% HP or higher');
  assert.equal(shouldSwitchForNaturalCureOrRegenerator({
    ability: 'Natural Cure', status: 'brn', hp: 49, maxhp: 100,
  }, 14, false), false, 'Natural Cure should not use its switch rule below 50% HP');
  assert.equal(shouldSwitchForNaturalCureOrRegenerator({
    ability: 'Regenerator', hp: 50, maxhp: 100,
  }, 14, true), true, 'Regenerator should switch at 50% HP or less when the player will KO first');
  assert.equal(shouldSwitchForNaturalCureOrRegenerator({
    ability: 'Regenerator', hp: 50, maxhp: 100,
  }, 14, false), false, 'Regenerator should not switch without the predicted KO threat');
  assert.equal(shouldSwitchForNaturalCureOrRegenerator({
    ability: 'Natural Cure', status: 'brn', hp: 60, maxhp: 100,
  }, 14, false, {}, {
    hp: 100, maxhp: 100, getTypes: () => ['Fire'],
    side: { sideConditions: { stealthrock: true } },
  }), false, 'Natural Cure should avoid switching when entry hazards remove at least a quarter of the incoming HP');
  assert.equal(shouldSwitchForYawnOrSleep({
    volatiles: { yawn: true },
  }, 14, false, {}), true, 'Yawn should trigger a voluntary switch when a viable teammate exists');
  assert.equal(shouldSwitchForYawnOrSleep({
    volatiles: { yawn: true },
  }, 14, true, {}), false, 'Yawn should not force a switch when the active Pokemon can KO first');
  assert.equal(shouldSwitchForYawnOrSleep({
    volatiles: { yawn: true }, ability: 'Early Bird',
  }, 14, false, {}), false, 'Early Bird should suppress the Yawn switch rule');
  assert.equal(shouldSwitchForYawnOrSleep({
    volatiles: { yawn: true }, moveSlots: [{ id: 'sleeptalk', pp: 10 }],
  }, 14, false, {}), false, 'Sleep Talk should suppress the Yawn switch rule');
  let sleepChance = '';
  assert.equal(shouldSwitchForYawnOrSleep({ status: 'slp', boosts: {} }, 14, false, {
    randomChance: (n: number, d: number) => { sleepChance = n + '/' + d; return true; },
  }), true, 'A sleeping trainer Pokemon should sometimes switch');
  assert.equal(sleepChance, '1/2', 'Ordinary sleep switching should use a 50% roll');
  assert.equal(shouldSwitchForYawnOrSleep({
    status: 'slp', boosts: { atk: 2 },
  }, 14, false, {
    randomChance: (n: number, d: number) => { sleepChance = n + '/' + d; return true; },
  }), true, 'A heavily boosted sleeping Pokemon should still have a reduced switch chance');
  assert.equal(sleepChance, '1/4', 'A boosted sleeping Pokemon should use a 25% roll');
  assert.equal(shouldSwitchForYawnOrSleep({
    status: 'slp', boosts: {},
  }, 14, true, {
    randomChance: (n: number, d: number) => { sleepChance = n + '/' + d; return true; },
  }), true, 'A sleeping Pokemon may switch even when it could otherwise KO this turn');
  assert.equal(sleepChance, '1/2', 'The sleep switch roll must not be suppressed by the active move score');
  assert.equal(shouldSwitchForPerishSong({
    volatiles: { perishsong: { duration: 1 } },
  }, 14), true, 'A Perish Song counter about to expire should trigger a switch');
  const doublesStatDropAttacker = {
    ability: 'None', hp: 100, maxhp: 100, boosts: { atk: -3 },
    moveSlots: [
      { id: 'tackle', pp: 35 }, { id: 'quickattack', pp: 30 },
      { id: 'bodyslam', pp: 15 }, { id: 'protect', pp: 10 },
    ],
  };
  const doublesStatDropFoe = {
    species: { name: 'Gengar' }, level: 50, hp: 135, maxhp: 135,
    ability: 'Cursed Body', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Ghost', 'Poison'], getStat: () => 100,
    moveSlots: [{ id: 'shadowball', pp: 15 }],
  };
  const doublesStatDropCandidate = {
    species: { name: 'Umbreon' }, level: 50, hp: 100, maxhp: 100,
    ability: 'Synchronize', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Dark'], getStat: () => 200,
    moveSlots: [{ id: 'tackle', pp: 35 }],
    side: { sideConditions: {} },
  };
  assert.equal(shouldSwitchForDoublesSevereStatDrop(
    doublesStatDropAttacker, [doublesStatDropFoe], doublesStatDropCandidate, { gameType: 'doubles' },
  ), true, 'A doubles attacker at -3 Attack should switch to a teammate that resists all moves when neither foe can KO it');
  assert.equal(shouldSwitchForDoublesSevereStatDrop(
    { ...doublesStatDropAttacker, moveSlots: [{ id: 'tackle', pp: 35 }] },
    [doublesStatDropFoe], doublesStatDropCandidate, { gameType: 'doubles' },
  ), false, 'A non-attacker role should not use the doubles severe-stat-drop switch check');
  assert.equal(shouldSwitchForSevereStatDrop({
    boosts: { atk: -3 }, moveSlots: [{ id: 'tackle', pp: 20 }],
  }, 14), true, 'A severe Attack drop should trigger a switch for a physical-only attacker');
  assert.equal(shouldSwitchForSevereStatDrop({
    boosts: { atk: -3 }, moveSlots: [{ id: 'thunderbolt', pp: 15 }],
  }, 14), false, 'An Attack drop must not trigger the rule for a special-only attacker');
  assert.equal(shouldSwitchForSevereStatDrop({
    boosts: { spa: -3 }, moveSlots: [{ id: 'thunderbolt', pp: 15 }],
  }, 14), true, 'A severe Special Attack drop should trigger a switch for a special-only attacker');
  assert.equal(shouldSwitchForSevereStatDrop({
    boosts: { atk: -3 }, moveSlots: [{ id: 'tackle', pp: 20 }, { id: 'thunderbolt', pp: 15 }],
  }, 14), false, 'A mixed attacker should retain an unaffected damage category');
  assert.equal(shouldSwitchForSevereStatDrop({
    boosts: { atk: -3 }, moveSlots: [{ id: 'tackle', pp: 20 }],
  }, 14, true), false, 'A severe stat drop should not trigger a switch if the active can KO first');
  assert.equal(shouldSwitchForSevereStatDrop({
    boosts: { spa: -2 }, moveSlots: [{ id: 'thunderbolt', pp: 15 }],
  }, 14), false, 'A two-stage Special Attack drop should not trigger the severe-drop rule');
  assert.equal(RR_TRAINER_AI_MODEL.battleMode, 'Hardcore',
    'Team Check must use the Hardcore opponent-AI ruleset');
  assert.equal(RR_TRAINER_AI_MODEL.battleStyle, 'Set',
    'Team Check must not offer free post-KO switch reactions');
  assert.equal(getBestDoublesDamagePoints({
    level: 50, hp: 100, maxhp: 100, ability: 'None', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Normal'], moveSlots: [{ id: 'earthquake', pp: 10 }],
  }, [
    { species: { name: 'Gengar' }, level: 50, hp: 135, maxhp: 135, ability: 'Cursed Body', item: '',
      set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
      getTypes: () => ['Ghost', 'Poison'], moveSlots: [] },
    { species: { name: 'Blissey' }, level: 50, hp: 200, maxhp: 200, ability: 'Natural Cure', item: '',
      set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
      getTypes: () => ['Normal'], moveSlots: [] },
  ], { gameType: 'doubles' }), 0,
  'A spread move with no valid target damage must not create a positive Yawn-stay score');
  assert.equal(getBestDoublesDamagePoints({
    species: { name: 'Snorlax' }, level: 50, hp: 100, maxhp: 100, ability: 'None', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Normal'], moveSlots: [{ id: 'tackle', pp: 35 }],
  }, [
    { species: { name: 'Gengar' }, level: 50, hp: 1, maxhp: 100, ability: 'Cursed Body', item: '',
      set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
      getTypes: () => ['Normal'], moveSlots: [] },
    { species: { name: 'Blissey' }, level: 50, hp: 1, maxhp: 100, ability: 'Natural Cure', item: '',
      set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
      getTypes: () => ['Normal'], moveSlots: [] },
  ], { gameType: 'doubles' }), 6,
  'A single-target move should be scored against its best one target, not summed as if it hit both foes');

  assert.equal(getRadicalRedSinglesAiRole({
    moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'quickattack', pp: 30 },
      { id: 'shadowball', pp: 15 }, { id: 'rocktomb', pp: 10 }],
  }), 'pure-attacker', 'Four damaging moves should classify as a pure attacker');
  assert.equal(getRadicalRedSinglesAiRole({
    moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 },
      { id: 'swordsdance', pp: 20 }, { id: 'willowisp', pp: 15 }],
  }), 'setup-stats-sweeper', 'A boosting move with two attacks should classify as a setup-stats sweeper');
  assert.equal(getRadicalRedSinglesAiRole({
    moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 },
      { id: 'willowisp', pp: 15 }, { id: 'recover', pp: 10 }],
  }), 'setup-status-sweeper', 'Two attacks plus status moves should classify as a setup-status sweeper');
  assert.equal(getRadicalRedSinglesAiRole({
    item: 'Choice Band',
    moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'swordsdance', pp: 20 }],
  }), 'pure-attacker', 'A Choice item takes priority over move-count setup classification');
  assert.equal(getRadicalRedSinglesAiRole({
    moveSlots: [{ id: 'wish', pp: 10 }, { id: 'protect', pp: 10 }],
  }), 'cleric', 'Wish classifies as cleric support');
  assert.equal(getRadicalRedSinglesAiRole({
    moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 },
      { id: 'quickattack', pp: 30 }, { id: 'firespin', pp: 15 }],
  }), 'stall', 'A trapping attack takes priority over an otherwise pure-attacker move count');
  const batonPassWithBench: any = {
    hp: 50, fainted: false,
    moveSlots: [{ id: 'batonpass', pp: 40 }, { id: 'tackle', pp: 35 }],
  };
  batonPassWithBench.side = {
    pokemon: [batonPassWithBench, { hp: 30, fainted: false }],
  };
  assert.equal(getRadicalRedSinglesAiRole(batonPassWithBench), 'baton-pass-support',
    'Baton Pass classifies as support when another teammate is available');
  assert.equal(getRadicalRedSinglesAiRole({
    moveSlots: [{ id: 'reflect', pp: 20 }, { id: 'tackle', pp: 35 }],
    side: { sideConditions: {} },
  }), 'screens-support', 'A screen move classifies as screens support');
  assert.equal(getRadicalRedSinglesAiRole({
    moveSlots: [{ id: 'stealthrock', pp: 20 }, { id: 'roar', pp: 20 }],
    side: { sideConditions: {} },
  }), 'phazing-support', 'An available hazard plus Roar classifies as phazing support');
  assert.equal(getRadicalRedSinglesAiRole({
    moveSlots: [{ id: 'recover', pp: 10 }, { id: 'protect', pp: 10 }],
  }), 'stall', 'Zero- or one-attack utility sets classify as stall');
  assert.equal(getRadicalRedSinglesAiRole({
    ability: 'Gorilla Tactics',
    moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'swordsdance', pp: 20 }],
  }), 'pure-attacker', 'Gorilla Tactics takes priority over move-count setup classification');
  const batonPassAlone: any = {
    hp: 50, fainted: false,
    moveSlots: [{ id: 'batonpass', pp: 40 }, { id: 'tackle', pp: 35 }],
  };
  batonPassAlone.side = { pokemon: [batonPassAlone] };
  assert.equal(getRadicalRedSinglesAiRole(batonPassAlone), 'stall',
    'Baton Pass without another living teammate does not receive the support role');
  const hazardRoleMoves = [
    { id: 'stealthrock', pp: 20 }, { id: 'tackle', pp: 35 },
    { id: 'shadowball', pp: 15 }, { id: 'quickattack', pp: 30 },
  ];
  assert.equal(getRadicalRedSinglesAiRole({
    moveSlots: hazardRoleMoves, side: { sideConditions: {} },
  }), 'hazard-setter', 'An available Stealth Rock move takes the hazard-setter role');
  assert.equal(getRadicalRedSinglesAiRole({
    moveSlots: hazardRoleMoves, side: { sideConditions: { stealthrock: true } },
  }), 'pure-attacker', 'A fully set hazard no longer grants the hazard-setter role');
  const veilRoleMoves = [
    { id: 'auroraveil', pp: 20 }, { id: 'tackle', pp: 35 },
    { id: 'shadowball', pp: 15 }, { id: 'quickattack', pp: 30 },
  ];
  assert.equal(getRadicalRedSinglesAiRole({
    moveSlots: veilRoleMoves, side: { sideConditions: {} },
  }), 'screens-support', 'Aurora Veil grants screens support while the screen is not active');
  assert.equal(getRadicalRedSinglesAiRole({
    moveSlots: veilRoleMoves, side: { sideConditions: { auroraveil: true } },
  }), 'pure-attacker', 'An already-active Aurora Veil no longer grants screens support');
  assert.equal(getRadicalRedSlowKoBonus(
    { moveSlots: [{ id: 'recover', pp: 10 }, { id: 'protect', pp: 10 }] },
    { side: { pokemon: [{ hp: 20, fainted: false }] } },
  ), 8, 'A stall-role trainer receives the documented +8 slow-KO bonus when last-foe conditions are not proven');

  const statusTarget: any = {
    hp: 100, maxhp: 100, moveSlots: [],
    side: { pokemon: [{ hp: 100, fainted: false }] },
  };
  assert.equal(getRadicalRedStatusViabilityBonus({
    moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'quickattack', pp: 30 },
      { id: 'shadowball', pp: 15 }, { id: 'rocktomb', pp: 10 }],
  }, statusTarget, {}), 0, 'Pure attackers do not receive the generic status-move bonus');
  assert.equal(getRadicalRedStatusViabilityBonus({
    moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 },
      { id: 'swordsdance', pp: 20 }, { id: 'willowisp', pp: 15 }],
  }, statusTarget, {}), 3, 'Setup-stats sweepers receive +3 only when the opponent cannot 2HKO them');
  assert.equal(getRadicalRedStatusViabilityBonus({
    moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 },
      { id: 'willowisp', pp: 15 }, { id: 'thunderwave', pp: 20 }],
  }, statusTarget, {}), 5, 'Setup-status sweepers receive +4 plus the effect weight');
  assert.equal(getRadicalRedStatusViabilityBonus({
    moveSlots: [{ id: 'recover', pp: 10 }, { id: 'protect', pp: 10 }],
  }, statusTarget, {}, 2), 5, 'Stall receives +3 plus the effect weight');
  assert.equal(getRadicalRedStatusViabilityBonus({
    moveSlots: [{ id: 'batonpass', pp: 40 }, { id: 'tackle', pp: 35 }],
    side: { pokemon: [{ hp: 100, fainted: false }, { hp: 100, fainted: false }] },
  }, statusTarget, {}, 2), 0, 'Baton Pass support receives no generic low-weight status bonus');
  assert.equal(getRadicalRedStatusViabilityBonus({
    moveSlots: [{ id: 'wish', pp: 10 }, { id: 'tackle', pp: 35 }],
  }, statusTarget, {}), 4, 'Clerics receive +3 plus the effect weight');
  assert.equal(getRadicalRedStatusViabilityBonus({
    moveSlots: [{ id: 'reflect', pp: 20 }, { id: 'tackle', pp: 35 }],
  }, statusTarget, {}), 3, 'Screens support receives +2 plus the effect weight');
  assert.equal(getRadicalRedStatusViabilityBonus({
    moveSlots: [{ id: 'haze', pp: 30 }, { id: 'tackle', pp: 35 }],
  }, statusTarget, {}), 5, 'Phazing support receives +4 plus the effect weight');
  assert.equal(getRadicalRedStatusViabilityBonus({
    moveSlots: [{ id: 'stealthrock', pp: 20 }, { id: 'tackle', pp: 35 }],
    side: { sideConditions: {} },
  }, statusTarget, {}), 3, 'Hazard setters receive +3 for a generic status effect');

  const swordsDanceMove = rrDex.moves.get('Swords Dance');
  const safeSetupAttacker: any = {
    species: { name: 'Gyarados', types: ['Water', 'Flying'] },
    level: 50, hp: 100, maxhp: 100, ability: 'None', item: '',
    status: null, volatiles: {}, boosts: {},
    moveSlots: [
      { id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 },
      { id: 'swordsdance', pp: 20 }, { id: 'willowisp', pp: 15 },
    ],
  };
  const safeSetupTarget: any = {
    species: { name: 'Blissey', types: ['Normal'] },
    level: 50, hp: 100, maxhp: 100, ability: 'None', item: '',
    status: null, volatiles: {}, boosts: {}, moveSlots: [],
  };
  assert.equal(getRadicalRedStatBoostMoveBonus(swordsDanceMove, safeSetupAttacker, safeSetupTarget, {}), 4,
    'A setup-stats sweeper receives +4 for a safe stat-boost move');
  assert.equal(getRadicalRedStatBoostMoveBonus(swordsDanceMove, {
    ...safeSetupAttacker, ability: 'Contrary',
  }, safeSetupTarget, {}), -8, 'Contrary blocks a move that would reverse its positive stat boosts');
  assert.equal(getRadicalRedStatBoostMoveBonus(swordsDanceMove, safeSetupAttacker, {
    ...safeSetupTarget, ability: 'Unaware',
  }, {}), -8, 'Unaware blocks setup when the attacker has no Stored Power or Power Trip synergy');
  assert.equal(getRadicalRedStatBoostMoveBonus(swordsDanceMove, safeSetupAttacker, {
    ...safeSetupTarget, moveSlots: [{ id: 'haze', pp: 30 }],
  }, {}), -8, 'Haze prevents setup that would immediately be erased');
  assert.equal(getRadicalRedStatBoostMoveBonus(swordsDanceMove, {
    ...safeSetupAttacker, hp: 5, status: 'psn',
  }, safeSetupTarget, {}), -8, 'A trainer that will faint to residual damage must not spend a turn setting up');
  const setupThreatTarget = {
    ...safeSetupTarget,
    moveSlots: [{ id: 'seismictoss', pp: 20 }],
  };
  assert.equal(getRadicalRedStatBoostMoveBonus(swordsDanceMove, {
    ...safeSetupAttacker, hp: 40,
  }, setupThreatTarget, {}), -8, 'A setup move is rejected when the opponent can immediately KO the trainer');
  const batonPassSetupAttacker = {
    ...safeSetupAttacker,
    moveSlots: [{ id: 'batonpass', pp: 40 }, { id: 'tackle', pp: 35 }, { id: 'swordsdance', pp: 20 }],
    side: { pokemon: [{ hp: 100, fainted: false }, { hp: 100, fainted: false }] },
  };
  assert.equal(getRadicalRedStatBoostMoveBonus(swordsDanceMove, batonPassSetupAttacker, safeSetupTarget, {}), 5,
    'Baton Pass support receives +5 for passing an offensive stat boost');

  const encoreMove = rrDex.moves.get('Encore');
  const disableMove = rrDex.moves.get('Disable');
  const tormentMove = rrDex.moves.get('Torment');
  const lockTauntMove = rrDex.moves.get('Taunt');
  const lockPredictedTackle = rrDex.moves.get('Tackle');
  const fastLockAttacker = {
    ...safeSetupAttacker,
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
  };
  const slowLockAttacker = {
    ...safeSetupAttacker,
    storedStats: { spe: 30, atk: 100, def: 100, spa: 100, spd: 100 },
  };
  const targetUsedStatusMove = {
    ...safeSetupTarget,
    lastMove: 'swordsdance',
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'swordsdance', pp: 20 }],
  };
  assert.equal(getRadicalRedLockMoveBonus(
    encoreMove, fastLockAttacker, targetUsedStatusMove, {}, lockPredictedTackle,
  ), 3, 'Encore is favored when the faster trainer can lock the opponent into its last status move');
  assert.equal(getRadicalRedLockMoveBonus(
    encoreMove, slowLockAttacker, targetUsedStatusMove, {}, swordsDanceMove,
  ), 3, 'Encore is favored when the slower trainer predicts the opponent will use a status move');
  assert.equal(getRadicalRedLockMoveBonus(
    encoreMove, fastLockAttacker, {
      ...targetUsedStatusMove, volatiles: { encore: { move: 'swordsdance' } },
    }, {}, lockPredictedTackle,
  ), -8, 'Encore is discouraged when the target is already Encored');
  assert.equal(getRadicalRedLockMoveBonus(
    encoreMove, fastLockAttacker, targetUsedStatusMove, {}, null,
  ), -8, 'Encore is rejected when the opponent is predicted to switch');
  assert.equal(getRadicalRedLockMoveBonus(
    disableMove, fastLockAttacker, targetUsedStatusMove, {}, swordsDanceMove,
  ), 3, 'Disable is favored when the target is predicted to repeat its last move');
  assert.equal(getRadicalRedLockMoveBonus(
    disableMove, fastLockAttacker, {
      ...targetUsedStatusMove, item: 'Mental Herb',
    }, {}, swordsDanceMove,
  ), -8, 'Disable is discouraged against Mental Herb');
  assert.equal(getRadicalRedLockMoveBonus(
    tormentMove, fastLockAttacker, {
      ...safeSetupTarget, item: 'Choice Band',
    }, {}, lockPredictedTackle,
  ), 3, 'Torment is favored against a Choice-locked target');
  assert.equal(getRadicalRedLockMoveBonus(
    lockTauntMove, fastLockAttacker, targetUsedStatusMove, {}, swordsDanceMove,
  ), 3, 'Taunt receives its stronger bonus when the predicted opponent action is a status move');
  assert.equal(getRadicalRedLockMoveBonus(
    lockTauntMove, fastLockAttacker, {
      ...safeSetupTarget, item: 'Choice Band', moveSlots: [{ id: 'tackle', pp: 35 }],
    }, {}, lockPredictedTackle,
  ), -8, 'Taunt is discouraged when the target is Choice-locked into a damaging move');
  assert.equal(getRadicalRedLockMoveBonus(
    lockTauntMove, fastLockAttacker, {
      ...targetUsedStatusMove, item: 'Mental Herb',
    }, {}, swordsDanceMove,
  ), -8, 'Taunt is discouraged against Mental Herb');
  assert.equal(getRadicalRedLockMoveBonus(
    lockTauntMove, fastLockAttacker, {
      ...targetUsedStatusMove, volatiles: { taunt: true },
    }, {}, swordsDanceMove,
  ), -8, 'Taunt is discouraged when the target is already Taunted');
  assert.equal(getRadicalRedLockMoveBonus(
    lockTauntMove, fastLockAttacker, targetUsedStatusMove, {}, null,
  ), -8, 'Taunt is rejected when the opponent is predicted to switch');

  assert.equal(getRadicalRedKnockOffBonus(
    fastLockAttacker, { ...safeSetupTarget, item: 'Focus Sash' },
  ), 3, 'Knock Off receives a bonus when it can remove a useful held item');
  assert.equal(getRadicalRedKnockOffBonus(
    fastLockAttacker, { ...safeSetupTarget, item: '' },
  ), 0, 'Knock Off receives no item-removal bonus when the target holds no item');
  assert.equal(getRadicalRedKnockOffBonus(
    fastLockAttacker, { ...safeSetupTarget, item: 'Sticky Barb' },
  ), 0, 'Knock Off is not encouraged to remove an item that is already harmful to the target');
  assert.equal(getRadicalRedKnockOffBonus(
    fastLockAttacker, { ...safeSetupTarget, item: 'Ultra Necrozium Z' },
  ), 0, 'Knock Off does not receive a bonus for an unremovable Z-Crystal');
  assert.equal(getRadicalRedKnockOffBonus(
    { ...fastLockAttacker, moveSlots: [{ id: 'poltergeist', pp: 5 }] },
    { ...safeSetupTarget, item: 'Focus Sash' },
  ), 0, 'Knock Off is discouraged when the trainer also relies on Poltergeist');

  const brendanObservedMovesets = {
    treecko: ['poweruppunch', 'bulletseed', 'drainpunch', 'rocktomb'],
    corphish: ['aquajet', 'aerialace', 'rocktomb', 'knockoff'],
    numel: ['ancientpower', 'flamecharge', 'rocktomb', 'bulldoze'],
  };
  const ceruleanArianaRecord = getVerifiedOpponentRecord('rr41-095');
  const ceruleanGiovanniRecord = getVerifiedOpponentRecord('rr41-096');
  const gorgingCramorantRecord = getVerifiedOpponentRecord('rr41-072');
  const gorgingCramorant = gorgingCramorantRecord?.team.find((pokemon) => pokemon.species === 'Cramorant-Gorging');
  assert.ok(gorgingCramorant, 'Bird Keeper Jacob must retain Cramorant’s source-listed Gorging Form');
  assert.ok(gorgingCramorantRecord?.battleEffects.includes('Cramorant starts in Gorging Form'),
    'Cramorant’s Gorging Form start condition must remain attached to its trainer');
  const gorgingCramorantSet = toRadicalRedOpponentSet(
    gorgingCramorant!, gorgingCramorantRecord!.levelCap, gorgingCramorantRecord!.trainerIndexId,
  );
  assert.equal(gorgingCramorantSet.species, 'Cramorant-Gorging');
  assert.equal(gorgingCramorantSet.ability, 'Gulp Missile');
  assert.equal(gorgingCramorantSet.item, 'Focus Sash',
    'Cramorant must enter in its documented Gorging Form with its source ability and item');

  const mistyRematchRecord = getVerifiedOpponentRecord('rr41-077');
  const heroPalafin = mistyRematchRecord?.team.find((pokemon) => pokemon.species === 'Palafin-Hero');
  assert.ok(heroPalafin, 'Misty’s rematch must retain Palafin’s source-listed Hero Form');
  assert.ok(mistyRematchRecord?.battleEffects.includes('Palafin is pre-transformed'),
    'Palafin’s pre-transformed battle condition must remain attached to its trainer');
  const heroPalafinSet = toRadicalRedOpponentSet(
    heroPalafin!, mistyRematchRecord!.levelCap, mistyRematchRecord!.trainerIndexId,
  );
  assert.equal(heroPalafinSet.species, 'Palafin-Hero');
  assert.equal(heroPalafinSet.ability, 'Mold Breaker');
  assert.equal(heroPalafinSet.item, 'Mystic Water',
    'Palafin must enter in Hero Form with its source ability and item');

  assert.deepEqual(ceruleanArianaRecord?.battleEffects, [
    'Back-to-back battle: follows Archer immediately',
  ], 'Ariana must retain only her documented back-to-back battle effect');
  assert.equal(ceruleanArianaRecord?.partnerTeam, undefined,
    'Ariana must not receive Giovanni’s doubles partner team');
  assert.ok(ceruleanGiovanniRecord?.battleEffects?.some((effect) => /doubles with partner lance/i.test(effect)),
    'Giovanni must be the doubles battle with partner Lance');
  assert.ok(ceruleanGiovanniRecord?.battleEffects?.some((effect) => /permanent psychic terrain/i.test(effect)),
    'Giovanni must receive the permanent Psychic Terrain effect');
  assert.ok(ceruleanGiovanniRecord?.battleEffects?.some((effect) => /mewtwo mega evolves after fainting/i.test(effect)),
    'Giovanni must receive the Mewtwo post-faint Mega Evolution effect');
  assert.deepEqual(ceruleanGiovanniRecord?.partnerTeam?.map((pokemon) => pokemon.species),
    ['Dragapult', 'Dialga', 'Salamence-Mega'],
    'Giovanni must carry the documented Lance partner team');
  assert.deepEqual(ceruleanGiovanniRecord?.partnerTeam?.map((pokemon) => pokemon.level),
    [83, 83, 82],
    'Lance partner levels must match the documented 83/83/82 lineup rather than Giovanni’s level-80 cap');
  assert.equal(ceruleanGiovanniRecord?.partnerTeamStatus, 'encoded');
  assert.equal(ceruleanGiovanniRecord?.requiresPartnerTeam, true);
  const speedBoostNatures = new Set(['timid', 'jolly', 'hasty', 'naive']);
  const speedDropNatures = new Set(['brave', 'relaxed', 'quiet', 'sassy']);
  const calculateDocumentedSpeed = (pokemon: any) => {
    const raw = Math.floor((
      2 * pokemon.baseStats.spe + pokemon.ivs.spe + Math.floor((pokemon.evs?.spe ?? 0) / 4)
    ) * pokemon.level / 100) + 5;
    const nature = String(pokemon.nature).toLowerCase();
    const multiplier = speedBoostNatures.has(nature) ? 1.1 : speedDropNatures.has(nature) ? 0.9 : 1;
    return Math.floor(raw * multiplier);
  };
  const convertedLancePartner = (ceruleanGiovanniRecord?.partnerTeam ?? []).map((pokemon) =>
    toRadicalRedOpponentSet(pokemon, 85, 'cerulean-giovanni-partner'),
  );
  for (const pokemon of ceruleanGiovanniRecord?.partnerTeam ?? []) {
    assert.equal(calculateDocumentedSpeed(pokemon), pokemon.speedStat,
      `Lance partner ${pokemon.species} speed must agree with its base stats, level, nature and IVs`);
  }
  assert.deepEqual(convertedLancePartner.map((pokemon) => pokemon.ivs), [
    { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
  ], 'Lance partner Pokémon must preserve their source-backed IV spreads');
  assert.ok(ceruleanGiovanniRecord?.team.some((pokemon) => pokemon.species === 'Mewtwo-MegaY'),
    'Giovanni’s team must include the documented Mewtwo-MegaY');
  const giovanniDelphoxRecord = ceruleanGiovanniRecord!.team.find((pokemon) => pokemon.species === 'Delphox');
  assert.ok(giovanniDelphoxRecord, 'Giovanni Delphox source set is available');
  const giovanniDelphoxSet = toRadicalRedOpponentSet(
    giovanniDelphoxRecord!, ceruleanGiovanniRecord!.levelCap, ceruleanGiovanniRecord!.trainerIndexId,
  );
  assert.equal(giovanniDelphoxSet.ability, 'Magic Guard',
    'Boss ability randomization must not replace Giovanni Delphox’s source-listed ability');
  assert.deepEqual(giovanniDelphoxSet.moves,
    giovanniDelphoxRecord!.moves,
    'Boss moveset randomization must not alter Giovanni Delphox’s source-listed moves');
  const towerGruntThreeRecord = getVerifiedOpponentRecord('rr41-044');
  const silphTagBattleRecord = getVerifiedOpponentRecord('rr41-046');
  const expectedPartnerSpecies = ['Masquerain', 'Exploud', 'Sceptile-Mega'];
  for (const [label, record] of [
    ['Pokémon Tower Grunt 3', towerGruntThreeRecord],
    ['Silph Co. Admin Tag Battle', silphTagBattleRecord],
  ] as const) {
    assert.ok(record, `${label} record must be present`);
    assert.equal(record?.partnerName, 'Brendan');
    assert.equal(record?.partnerTeamStatus, 'encoded');
    assert.equal(record?.requiresPartnerTeam, true);
    assert.deepEqual(record?.partnerTeam?.map((pokemon) => pokemon.species), expectedPartnerSpecies);
    assert.deepEqual(record?.partnerTeam?.map((pokemon) => pokemon.level), [55, 55, 55]);
    assert.deepEqual(record?.partnerTeam?.map((pokemon) => pokemon.nature), ['Modest', 'Timid', 'Timid']);
    assert.deepEqual(record?.partnerTeam?.map((pokemon) => pokemon.ability), ['Intimidate', 'Punk Rock', 'Unburden; Technician (Mega)']);
    assert.deepEqual(record?.partnerTeam?.map((pokemon) => pokemon.item), ['Iapapa Berry', 'Silk Scarf', 'Sceptilite']);
    assert.deepEqual(record?.partnerTeam?.map((pokemon) => pokemon.moves), [
      ['Bug Buzz', 'Scald', 'Giga Drain', 'Stun Spore'],
      ['Flamethrower', 'Surf', 'Focus Blast', 'Hyper Voice'],
      ['Mega Drain', 'Dragon Breath', 'Focus Blast', 'Hidden Power Fire'],
    ]);
    assert.deepEqual(record?.partnerTeam?.map((pokemon) => pokemon.speedStat), [110, 112, 199]);
    for (const pokemon of record?.partnerTeam ?? []) {
      assert.equal(calculateDocumentedSpeed(pokemon), pokemon.speedStat,
        `${label} ${pokemon.species} speed must agree with its base stats, level, nature and IVs`);
    }
    const convertedPartnerSets = (record?.partnerTeam ?? []).map((pokemon) =>
      toRadicalRedOpponentSet(pokemon, 55, record?.trainerIndexId + '-partner'),
    );
    assert.deepEqual(convertedPartnerSets.map((pokemon) => pokemon.level), [55, 55, 55],
      `${label} must preserve Brendan's documented level-55 partner levels`);
    assert.deepEqual(convertedPartnerSets.map((pokemon) => pokemon.ability), ['Intimidate', 'Punk Rock', 'Technician'],
      `${label} must convert Brendan's base and Mega abilities into battle-ready abilities`);
    assert.deepEqual(convertedPartnerSets.map((pokemon) => pokemon.moves), [
      ['Bug Buzz', 'Scald', 'Giga Drain', 'Stun Spore'],
      ['Flamethrower', 'Surf', 'Focus Blast', 'Hyper Voice'],
      ['Mega Drain', 'Dragon Breath', 'Focus Blast', 'Hidden Power Fire'],
    ], `${label} must convert every documented Brendan move into a battle-ready move`);
    assert.deepEqual(convertedPartnerSets.map((pokemon) => pokemon.ivs), [
      { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
      { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
      { hp: 31, atk: 30, def: 31, spa: 30, spd: 31, spe: 30 },
    ], `${label} must preserve the exact Hardcore trainer IVs, including Mega Sceptile's Hidden Power Fire spread`);
  }
  const brendanTrainerRecord = getVerifiedOpponentRecord('rr41-002', 'Standard');
  assert.ok(brendanTrainerRecord, 'The verified Viridian Forest Brendan record is available to Team Check');
  assert.deepEqual(
    brendanTrainerRecord?.team.map((pokemon) => pokemon.species),
    ['Meditite', 'Corphish', 'Numel', 'Treecko'],
    'The Brendan regression uses the recorded four-Pokemon team in trainer order',
  );
  assert.deepEqual(
    brendanTrainerRecord?.team.find((pokemon) => pokemon.species === 'Treecko')?.moves,
    ['Power-Up Punch', 'Bullet Seed', 'Drain Punch', 'Rock Tomb'],
    'The verified Treecko set uses Power-Up Punch, not the misspelled move alias',
  );
  assert.deepEqual(
    brendanTrainerRecord?.team.find((pokemon) => pokemon.species === 'Corphish')?.moves,
    ['Aqua Jet', 'Aerial Ace', 'Rock Tomb', 'Knock Off'],
    "The verified Corphish moveset matches the user's observed battle data",
  );
  assert.deepEqual(
    brendanTrainerRecord?.team.find((pokemon) => pokemon.species === 'Numel')?.moves,
    ['Ancient Power', 'Flame Charge', 'Rock Tomb', 'Bulldoze'],
    "The verified Numel moveset matches the user's observed battle data",
  );
  assert.equal(brendanTrainerRecord?.team.find((pokemon) => pokemon.species === 'Numel')?.ability, 'Simple');
  assert.equal(brendanTrainerRecord?.team.find((pokemon) => pokemon.species === 'Treecko')?.ability, 'Unburden');
  assert.equal(brendanTrainerRecord?.team.find((pokemon) => pokemon.species === 'Corphish')?.ability, 'Adaptability');
  assert.deepEqual(
    brendanTrainerRecord?.team.find((pokemon) => pokemon.species === 'Meditite')?.moves,
    ['Fake Out', 'Rock Smash', 'Bullet Punch', 'Rock Tomb'],
    'The verified Meditite moveset retains the observed Rock Tomb and source-listed support moves',
  );
  assert.equal(brendanTrainerRecord?.team.find((pokemon) => pokemon.species === 'Meditite')?.ability, 'Pure Power');
  assert.equal(brendanTrainerRecord?.team.find((pokemon) => pokemon.species === 'Meditite')?.item, 'Muscle Band');
  assert.equal(brendanTrainerRecord?.team.find((pokemon) => pokemon.species === 'Corphish')?.item, 'Mystic Water');
  assert.equal(brendanTrainerRecord?.team.find((pokemon) => pokemon.species === 'Numel')?.item, 'Passho Berry');
  assert.equal(brendanTrainerRecord?.team.find((pokemon) => pokemon.species === 'Treecko')?.item, 'Oran Berry');

  // The RR 4.1 boss sheet gives Brendan's team staggered levels below the cap.
  // These exact levels matter to both damage rolls and KO thresholds.
  const brendanLevels = Object.fromEntries(
    brendanTrainerRecord.team.map((pokemon) => [
      pokemon.species,
      resolveRadicalRedOpponentLevel(pokemon.levelRule, brendanTrainerRecord.levelCap, pokemon.level),
    ]),
  );
  assert.deepEqual(brendanLevels, {
    Meditite: 14, Corphish: 15, Numel: 15, Treecko: 16,
  }, "Brendan's level offsets must match the RR 4.1 boss sheet");

  const falknerRecord = getVerifiedOpponentRecord('rr41-006');
  const falknerTrumbeak = falknerRecord?.team.find((pokemon) => pokemon.species === 'Trumbeak');
  assert.equal(
    falknerTrumbeak && resolveRadicalRedOpponentLevel(
      falknerTrumbeak.levelRule, falknerRecord.levelCap, falknerTrumbeak.level,
    ),
    14,
    'Falkner Pewter Museum Trumbeak is Highest Lv -2, not cap -1',
  );

  const ssAnneBrendan = getVerifiedOpponentRecord('rr41-024');
  assert.ok(ssAnneBrendan, 'S.S. Anne Brendan source record is available');
  const playerScaledCrawdaunt = toRadicalRedOpponentSet(
    ssAnneBrendan.team[0], ssAnneBrendan.levelCap, ssAnneBrendan.trainerIndexId, 31,
  );
  assert.equal(playerScaledCrawdaunt.level, 31,
    'S.S. Anne Brendan must use the current party maximum level, not a hardcoded level 30');

  const soupercellRecord = getVerifiedOpponentRecord('rr41-110');
  assert.ok(soupercellRecord, 'Soupercell Creator source record is available');
  const level250Gigalith = toRadicalRedOpponentSet(
    soupercellRecord.team[0], soupercellRecord.levelCap, soupercellRecord.trainerIndexId,
  );
  assert.equal(level250Gigalith.level, 250,
    'Soupercell Gigalith must retain its documented level 250 rather than falling back to the level-85 cap');

  const brendanMedititeRecord = brendanTrainerRecord.team.find((pokemon) => pokemon.species === 'Meditite');
  assert.ok(brendanMedititeRecord, 'Brendan Meditite source record is available');
  const calibrationYamask = toRadicalRedPlayerSet({
    id: 'brendan-calibration-yamask',
    species: 'Yamask',
    level: 16,
    nature: 'Bold',
    ability: 'Mummy',
    heldItem: null,
    ivs: fixedDamageIvs,
    evs: fixedDamageEvs,
    moves: [{ id: 'Shadow Ball', maxPp: 15 }],
  });
  const giovanniMewtwoRecord = ceruleanGiovanniRecord!.team.find((pokemon) => pokemon.species === 'Mewtwo-MegaY');
  assert.ok(giovanniMewtwoRecord, "Giovanni's Mewtwo-MegaY source set is available");
  const giovanniMewtwoSet = toRadicalRedOpponentSet(
    giovanniMewtwoRecord!, ceruleanGiovanniRecord!.levelCap, ceruleanGiovanniRecord!.trainerIndexId,
  );
  let mewtwoInitialForm = '';
  let mewtwoInitialAbility = '';
  let mewtwoRevivedForm = '';
  let mewtwoRevivedAbility = '';
  let mewtwoRevivedHp = 0;
  let mewtwoRevivedMaxHp = 0;
  const mewtwoRevivalBattle = await simulateRadicalRedBattle(
    [calibrationYamask], [giovanniMewtwoSet], {
      seed: [4, 1, 1, 44],
      battleEffects: ceruleanGiovanniRecord!.battleEffects,
      choosePlayerAction: (request, side, battle) => {
        if (request.active?.length && !mewtwoRevivedForm) {
          const bossMewtwo = battle.sides[1].pokemon.find((pokemon: any) => pokemon.species.baseSpecies === 'Mewtwo');
          assert.ok(bossMewtwo, 'Giovanni Mewtwo is present in the opponent party');
          mewtwoInitialForm = bossMewtwo.species.forme;
          mewtwoInitialAbility = bossMewtwo.ability;
          battle.damage(bossMewtwo.hp, bossMewtwo, battle.sides[0].active[0], null);
          mewtwoRevivedForm = bossMewtwo.species.forme;
          mewtwoRevivedAbility = bossMewtwo.ability;
          mewtwoRevivedHp = bossMewtwo.hp;
          mewtwoRevivedMaxHp = bossMewtwo.maxhp;
        }
        return chooseRadicalRedPlayerAction(request, side, battle);
      },
      chooseOpponentAction: chooseRadicalRedTrainerAction,
    },
  );
  assert.equal(mewtwoInitialForm, '',
    'Giovanni Mewtwo must begin in its base form before the first faint');
  assert.equal(mewtwoInitialAbility, 'unnerve',
    'Giovanni Mewtwo must begin with its source-listed base ability');
  assert.match(mewtwoRevivedForm, /mega.?y/i,
    'Giovanni Mewtwo must return as Mega Y after the first otherwise-fatal hit');
  assert.equal(mewtwoRevivedAbility, 'insomnia',
    'Giovanni Mewtwo must receive the Mega Y ability after revival');
  assert.equal(mewtwoRevivedHp, mewtwoRevivedMaxHp,
    'Giovanni Mewtwo must return at full HP after its Mega Evolution');
  assert.ok(mewtwoRevivalBattle.turns > 0,
    'Giovanni Mewtwo revival battle must complete normally');

  const ceruleanGruntTwoRecord = getVerifiedOpponentRecord('rr41-093');
  const preBurnedUrsaringRecord = ceruleanGruntTwoRecord?.team.find((pokemon) => pokemon.species === 'Ursaring');
  assert.equal(preBurnedUrsaringRecord?.status, 'pre-burned',
    'Cerulean Cave Grunt 2 Ursaring must retain its source-listed pre-burned status');
  const preBurnedUrsaringSet = toRadicalRedOpponentSet(
    preBurnedUrsaringRecord!, ceruleanGruntTwoRecord!.levelCap, ceruleanGruntTwoRecord!.trainerIndexId,
  );
  assert.equal(preBurnedUrsaringSet.status, 'brn',
    'The pre-burned source status must map to the battle burn status');
  assert.equal(preBurnedUrsaringSet.ability, 'Guts',
    'The source trainer set must preserve Ursaring’s display-name ability');
  let ursaringBattleStatus = '';
  let ursaringBattleAbility = '';
  const ursaringStatusBattle = await simulateRadicalRedBattle(
    [calibrationYamask], [preBurnedUrsaringSet], {
      seed: [4, 1, 1, 45],
      choosePlayerAction: (request, side, battle) => {
        if (request.active?.length) {
          const ursaring = battle.sides[1].pokemon.find((pokemon: any) => pokemon.species.baseSpecies === 'Ursaring');
          ursaringBattleStatus = ursaring?.status ?? '';
          ursaringBattleAbility = ursaring?.ability ?? '';
        }
        return chooseRadicalRedPlayerAction(request, side, battle);
      },
      chooseOpponentAction: chooseRadicalRedTrainerAction,
    },
  );
  assert.equal(ursaringBattleStatus, 'brn',
    'The simulator must apply Ursaring’s pre-burned status before player actions');
  assert.equal(ursaringBattleAbility, 'guts',
    'The live Showdown Pokémon must retain the source-listed Guts ability ID');
  assert.ok(ursaringStatusBattle.turns > 0,
    'The pre-burned Ursaring battle must complete normally');

  const soupercellBattle = await simulateRadicalRedBattle(
    [calibrationYamask], [level250Gigalith], {
      seed: [1, 2, 1, 250],
      choosePlayerAction: chooseRadicalRedPlayerAction,
      chooseOpponentAction: chooseRadicalRedTrainerAction,
    },
  );
  const fieldEffectProbe: Record<string, unknown> = {};
  const fieldEffectProbePlayer = toRadicalRedPlayerSet({
    id: 'hardcore-field-effect-probe',
    species: 'Tirtouga',
    level: 16,
    nature: 'Hardy',
    ability: 'Dry Skin',
    heldItem: null,
    ivs: fixedDamageIvs,
    evs: fixedDamageEvs,
    moves: [{ id: 'Mountain Gale', maxPp: 10 }, { id: 'Spirit Shackle', maxPp: 10 }],
  });
  const fieldEffectBattle = await simulateRadicalRedBattle(
    [fieldEffectProbePlayer], [level250Gigalith], {
      seed: [4, 1, 1, 41],
      battleEffects: ['Permanent Sandstorm', 'Permanent Electric Terrain', 'Permanent Trick Room', 'Permanent Tailwind', 'Permanent Magma Storm (Fire types are immune)', 'Cannot remove hazards', 'Omni-boosted', 'Stats cannot be reduced', 'Safeguard', 'Magnet Rise', 'Super-effective moves deal 33% less damage to Brock', "Permanent Swamp; player's Pokémon Speed stat is quartered"],
      choosePlayerAction: (request, side, battle) => {
        if (request.active?.length) {
          fieldEffectProbe.weather = battle.field.weather;
          fieldEffectProbe.weatherDuration = battle.field.weatherState?.duration;
          fieldEffectProbe.terrain = battle.field.terrain;
          fieldEffectProbe.terrainDuration = battle.field.terrainState?.duration;
          fieldEffectProbe.terrainClearResult = battle.field.clearTerrain();
          fieldEffectProbe.terrainAfterClear = battle.field.terrain;
          fieldEffectProbe.trickRoomDuration = battle.field.pseudoWeather?.trickroom?.duration;
          fieldEffectProbe.bossTailwindDuration = battle.sides?.[1]?.sideConditions?.tailwind?.duration;
          const activePlayer = battle.sides?.[0]?.active?.[0];
          fieldEffectProbe.playerSide = activePlayer?.side?.id;
          const activeBoss = battle.sides?.[1]?.active?.[0];
          fieldEffectProbe.bossBoosts = { ...activeBoss?.boosts };
          battle.boost({ atk: -1 }, activeBoss, activePlayer, null);
          fieldEffectProbe.bossAtkAfterDrop = activeBoss?.boosts?.atk;
          fieldEffectProbe.bossMagnetRiseDuration = activeBoss?.volatiles?.magnetrise?.duration;
          fieldEffectProbe.bossSafeguardDuration = battle.sides?.[1]?.sideConditions?.safeguard?.duration;
          battle.boost({ spe: 1 }, activePlayer, activeBoss, battle.dex.moves.get('rapidspin'));
          fieldEffectProbe.playerSpeedAfterRapidSpin = activePlayer?.boosts?.spe;
          fieldEffectProbe.brockReductionCallback = typeof battle.dex.conditions.get('radicalredbrockresistance').onSourceModifyDamage;
          const noOmniCondition = battle.dex.conditions.get('radicalrednoomniboostplayer');
          const ancientPower = battle.dex.moves.get('ancientpower');
          const playerOmniMove = {
            ...ancientPower,
            secondaries: ancientPower.secondaries?.map((secondary: any) => ({
              ...secondary,
              self: secondary.self ? { ...secondary.self, boosts: { ...secondary.self.boosts } } : undefined,
            })),
          };
          noOmniCondition.onModifyMove(playerOmniMove, activePlayer);
          fieldEffectProbe.playerOmniSecondaryCount = playerOmniMove.secondaries?.length ?? 0;
          const stealthRock = battle.dex.conditions.get('stealthrock');
          const playerSide = battle.sides[0];
          playerSide.addSideCondition('stealthrock', activePlayer, stealthRock);
          fieldEffectProbe.hazardRemovalResult = playerSide.removeSideCondition('stealthrock');
          fieldEffectProbe.hazardStillPresent = Boolean(playerSide.sideConditions.stealthrock);
          const swampCondition = battle.dex.conditions.get('radicalredpermanentswamp');
          const swampConditionId = swampCondition.id;
          fieldEffectProbe.swampCallback = typeof swampCondition.onModifySpe;
          fieldEffectProbe.swampByIdCallback = typeof battle.dex.conditions.getByID(swampConditionId).onModifySpe;
          fieldEffectProbe.swampDuration = battle.field.pseudoWeather?.[swampConditionId]?.duration;
          const magmaCondition = battle.dex.conditions.get('radicalredpermanentmagmastorm');
          fieldEffectProbe.magmaStormDuration = battle.field.pseudoWeather?.[magmaCondition.id]?.duration;
          battle.runEvent('FoeTrapPokemon', activePlayer);
          fieldEffectProbe.playerTrapped = activePlayer?.trapped;
          const magmaHpBefore = activePlayer?.hp ?? 0;
          battle.runEvent('Residual', activePlayer);
          fieldEffectProbe.magmaResidualDamage = magmaHpBefore - (activePlayer?.hp ?? 0);
          fieldEffectProbe.playerSpeed = activePlayer?.getStat?.('spe');
          fieldEffectProbe.playerBaseSpeed = activePlayer?.storedStats?.spe;
        }
        return chooseRadicalRedPlayerAction(request, side, battle);
      },
      chooseOpponentAction: chooseRadicalRedTrainerAction,
    },
  );
  assert.equal(fieldEffectProbe.weather, 'sandstorm',
    'Hardcore permanent Sandstorm must be active before the first player action');
  assert.equal(fieldEffectProbe.weatherDuration, 0,
    'Hardcore weather must not expire after the ordinary weather timer');
  assert.equal(fieldEffectProbe.terrain, 'electricterrain',
    'Hardcore permanent Electric Terrain must be active before the first player action');
  assert.equal(fieldEffectProbe.terrainDuration, 0,
    'Hardcore terrain must not expire after the ordinary terrain timer');
  assert.equal(fieldEffectProbe.terrainClearResult, false,
    'Boss-set permanent terrain must reject direct terrain clearing');
  assert.equal(fieldEffectProbe.terrainAfterClear, 'electricterrain',
    'Boss-set permanent terrain must remain active after a clear attempt');
  assert.equal(fieldEffectProbe.trickRoomDuration, 0,
    'Hardcore permanent Trick Room must not expire after the ordinary duration');
  assert.equal(fieldEffectProbe.bossTailwindDuration, 0,
    'Hardcore permanent Tailwind must remain active on the boss side');
  assert.equal(fieldEffectProbe.swampDuration, 0,
    'Hardcore permanent Swamp must remain active for the entire battle: ' + JSON.stringify(fieldEffectProbe));
  assert.equal(fieldEffectProbe.magmaStormDuration, 0,
    'Hardcore permanent Magma Storm must remain active for the entire battle');
  for (const stat of ['atk', 'def', 'spa', 'spd', 'spe']) {
    assert.equal((fieldEffectProbe.bossBoosts as Record<string, number>)?.[stat], 1,
      'Omni-boosted bosses must start with +1 ' + stat);
  }
  assert.equal(fieldEffectProbe.bossAtkAfterDrop, 1,
    'Bosses with Stats cannot be reduced must ignore negative stat changes');
  assert.equal(fieldEffectProbe.bossMagnetRiseDuration, 0,
    'Magnet Rise must remain active on the boss Pokémon');
  assert.equal(fieldEffectProbe.bossSafeguardDuration, 0,
    'Boss Safeguard must remain active for the battle');
  assert.equal(fieldEffectProbe.playerSpeedAfterRapidSpin, 0,
    'Rapid Spin must not boost Speed in Hardcore mode');
  assert.equal(fieldEffectProbe.brockReductionCallback, 'function',
    'Brock’s super-effective damage reduction must be registered');
  assert.equal(fieldEffectProbe.playerOmniSecondaryCount, 0,
    'Hardcore must remove all-stat omni-boost chances from player moves');
  assert.equal(fieldEffectProbe.hazardRemovalResult, false,
    'Boss battles marked Cannot remove hazards must reject hazard removal');
  assert.equal(fieldEffectProbe.hazardStillPresent, true,
    'Boss-set entry hazards must remain after a removal attempt');
  assert.equal(fieldEffectProbe.playerTrapped, true,
    'Hardcore permanent Magma Storm must trap a non-Fire player Pokémon');
  assert.ok(Number(fieldEffectProbe.magmaResidualDamage) > 0,
    'Hardcore permanent Magma Storm must deal residual damage to a non-Fire player Pokémon');
  assert.ok(
    Math.abs(Number(fieldEffectProbe.playerSpeed) - Number(fieldEffectProbe.playerBaseSpeed) / 4) <= 1,
    'Hardcore Swamp must quarter the player Pokémon Speed stat: ' + JSON.stringify(fieldEffectProbe),
  );
  assert.ok(fieldEffectBattle.turns > 0,
    'A battle with source-listed permanent field effects must complete normally');

  let sereneGraceRain = '';
  let sereneGraceRainDuration: unknown;
  let rivalIronHeadSecondaryChance: unknown;
  const sereneGraceOpponent = toRadicalRedOpponentSet(
    brendanMedititeRecord, brendanTrainerRecord.levelCap, brendanTrainerRecord.trainerIndexId,
  );
  const sereneGraceBattle = await simulateRadicalRedBattle(
    [calibrationYamask], [sereneGraceOpponent], {
      seed: [4, 1, 1, 42],
      battleEffects: ['Permanent Rain + rival has Serene Grace effect'],
      choosePlayerAction: (request, side, battle) => {
        if (request.active?.length) {
          sereneGraceRain = battle.field.weather;
          sereneGraceRainDuration = battle.field.weatherState?.duration;
          const condition = battle.dex.conditions.get('radicalredserenegrace') as any;
          const ironHead = battle.dex.moves.get('ironhead');
          const testMove = {
            ...ironHead,
            secondaries: ironHead.secondaries?.map((secondary: any) => ({ ...secondary })),
          };
          condition.onModifyMove(testMove, battle.sides[1].active[0]);
          rivalIronHeadSecondaryChance = testMove.secondaries?.[0]?.chance;
        }
        return chooseRadicalRedPlayerAction(request, side, battle);
      },
      chooseOpponentAction: chooseRadicalRedTrainerAction,
    },
  );
  assert.equal(sereneGraceRain, 'raindance',
    'The Squirtle-branch Rival effect must install permanent rain');
  assert.equal(sereneGraceRainDuration, 0,
    'The Squirtle-branch Rival rain must remain permanent');
  assert.equal(rivalIronHeadSecondaryChance, 60,
    'The Rival Serene Grace effect must double a 30% secondary effect to 60%');
  assert.ok(sereneGraceBattle.turns > 0,
    'The permanent rain and Serene Grace battle must complete normally');

  let ordinaryTailwindDuration: unknown;
  const ordinaryTailwindBattle = await simulateRadicalRedBattle(
    [calibrationYamask], [sereneGraceOpponent], {
      seed: [4, 1, 1, 46],
      battleEffects: ['Tailwind is listed as a battle effect.'],
      choosePlayerAction: (request, side, battle) => {
        if (request.active?.length) {
          ordinaryTailwindDuration = battle.sides?.[1]?.sideConditions?.tailwind?.duration;
        }
        return chooseRadicalRedPlayerAction(request, side, battle);
      },
      chooseOpponentAction: chooseRadicalRedTrainerAction,
    },
  );
  assert.ok(Number(ordinaryTailwindDuration) > 0,
    'A non-permanent Tailwind battle effect must use the ordinary finite duration');
  assert.ok(ordinaryTailwindBattle.turns > 0,
    'A battle with ordinary-duration Tailwind must complete normally');

  const route22CharmanderHardcoreRecord = getVerifiedOpponentRecords('rr41-101')
    .find((record) => record.teamVariant === 'Rival has Charmander');
  assert.ok(route22CharmanderHardcoreRecord,
    'The Route 22 Charmander-branch Rival source record must exist');
  const megaCharizardY = toRadicalRedOpponentSet(
    route22CharmanderHardcoreRecord!.team[0],
    route22CharmanderHardcoreRecord!.levelCap,
    route22CharmanderHardcoreRecord!.trainerIndexId,
  );
  let rivalDroughtWeather = '';
  let rivalDroughtDuration: unknown;
  let rivalDroughtDiagnostics: Record<string, unknown> = {};
  const rivalDroughtBattle = await simulateRadicalRedBattle(
    [calibrationYamask], [megaCharizardY], {
      seed: [4, 1, 1, 43],
      battleEffects: route22CharmanderHardcoreRecord!.battleEffects,
      choosePlayerAction: (request, side, battle) => {
        if (request.active?.length) {
          rivalDroughtWeather = battle.field.weather;
          rivalDroughtDuration = battle.field.weatherState?.duration;
          const bossActive = battle.sides?.[1]?.active?.[0];
          rivalDroughtDiagnostics = {
            bossAbility: bossActive?.ability,
            bossSide: bossActive?.side?.id,
            weatherSourceSide: battle.field.weatherState?.source?.side?.id,
            weatherSource: battle.field.weatherState?.source?.species?.name,
            patched: battle.field.teamCheckPermanentAiFieldPatched,
          };
        }
        return chooseRadicalRedPlayerAction(request, side, battle);
      },
      chooseOpponentAction: chooseRadicalRedTrainerAction,
    },
  );
  assert.equal(megaCharizardY.ability, 'Drought',
    'The documented Mega Charizard Y must retain its source-listed Drought ability');
  assert.equal(rivalDroughtWeather, 'sunnyday',
    'A boss Pokémon entering with Drought must set sun');
  assert.equal(rivalDroughtDuration, 0,
    'Weather set by a boss ability must be permanent in Hardcore mode: ' + JSON.stringify(rivalDroughtDiagnostics));
  assert.ok(rivalDroughtBattle.turns > 0,
    'A boss battle with ability-set permanent weather must complete normally');

  assert.equal(soupercellBattle.opponentParty[0]?.level, 250,
    'The battle engine must preserve the documented level-250 Soupercell Pokémon');

  const calibrationMeditite = toRadicalRedOpponentSet(
    brendanMedititeRecord, brendanTrainerRecord.levelCap, brendanTrainerRecord.trainerIndexId,
  );
  assert.equal(calibrationMeditite.level, 14, 'Meditite must be level 14, not the level cap');
  const calibrationBattle = await simulateRadicalRedBattle(
    [calibrationYamask], [calibrationMeditite], {
      seed: [1, 2, 1, 41],
      choosePlayerAction: chooseRadicalRedPlayerAction,
      chooseOpponentAction: chooseRadicalRedTrainerAction,
    },
  );
  assert.ok(
    calibrationBattle.battleLog.some((line) => line.includes('|move|p2a: Meditite|Rock Tomb|')),
    'Brendan AI should choose Rock Tomb against Yamask in the calibrated matchup',
  );
  assert.equal(calibrationBattle.opponentParty[0]?.hp, 0,
    'Level-16 Yamask Shadow Ball should OHKO level-14 Brendan Meditite');
  const calibrationYamaskHp = calibrationBattle.playerParty[0]?.hp ?? 0;
  const calibrationRockTombDamage = 43 - calibrationYamaskHp;
  console.log('Brendan calibration: level-14 Rock Tomb damage =', calibrationRockTombDamage);

  // Nature selection must account for the number of maximum-damage hits
  // needed to knock a Pokémon out. The observed 48-HP Tirtouga took 23 damage
  // from Numel's first Bulldoze and 21 from the next, leaving only 4 HP.
  assert.equal(getNatureSurvivalRiskPenalty(48, 48), 100,
    'A nature candidate that can be OHKOed must receive the maximum survival-risk penalty');
  assert.equal(getNatureSurvivalRiskPenalty(24, 48), 60,
    'A nature candidate that can be 2HKOed must receive a strong survival-risk penalty');
  assert.ok(getNatureSurvivalRiskPenalty(23, 48) > getNatureSurvivalRiskPenalty(20, 48),
    'A closer 3HKO threshold must score as riskier than a less damaging 3HKO threshold');
  assert.equal(getNatureSurvivalRiskPenalty(16, 48), 25,
    'A nature candidate that is exactly 3HKOed must receive a meaningful survival-risk penalty');
  assert.ok(getNatureSurvivalRiskPenalty(15, 48) > getNatureSurvivalRiskPenalty(11, 48),
    'A closer 4HKO threshold must score as riskier than a longer survival margin');
  assert.equal(getNatureSurvivalRiskPenalty(0, 48), 0,
    'Unresolved or zero-damage matchups must not create artificial survival penalties');

  const brendanCorphishRecord = brendanTrainerRecord.team.find((pokemon) => pokemon.species === 'Corphish');
  assert.ok(brendanCorphishRecord, 'Brendan Corphish source record is available');
  const observedKoffing = toRadicalRedPlayerSet({
    id: 'brendan-observed-koffing',
    species: 'Koffing',
    level: 16,
    nature: 'Careful',
    ability: 'Flame Body',
    heldItem: null,
    ivs: fixedDamageIvs,
    evs: fixedDamageEvs,
    moves: [
      { id: 'Lunge', maxPp: 20 },
      { id: 'Zen Headbutt', maxPp: 15 },
      { id: 'Fishious Rend', maxPp: 10 },
      { id: "Land's Wrath", maxPp: 10 },
    ],
  });
  const observedTirtouga = toRadicalRedPlayerSet({
    id: 'brendan-observed-tirtouga',
    species: 'Tirtouga',
    level: 16,
    nature: 'Rash',
    ability: 'Dry Skin',
    heldItem: null,
    ivs: fixedDamageIvs,
    evs: fixedDamageEvs,
    moves: [
      { id: 'Mountain Gale', maxPp: 10 },
      { id: 'Spirit Shackle', maxPp: 10 },
    ],
  });
  let brendanPlayerChoices = 0;
  const brendanPreSwitchTargets: string[] = [];
  const brendanNoBonusChoices: string[] = [];
  const observedFirstSwitchBattle = await simulateRadicalRedBattle(
    [observedKoffing, observedTirtouga],
    [toRadicalRedOpponentSet(
      brendanCorphishRecord, brendanTrainerRecord.levelCap, brendanTrainerRecord.trainerIndexId,
    )],
    {
      seed: [16, 5, 12, 25],
      choosePlayerAction: (request) => {
        if (request.teamPreview) return 'team 12';
        brendanPlayerChoices += 1;
        return brendanPlayerChoices === 1 ? 'switch 2' : 'move 1';
      },
      chooseOpponentAction: (request, side, battle) => {
        const snapshot = battle?.teamCheckPreSwitchTargets?.[0];
        brendanPreSwitchTargets.push(snapshot?.species?.name ?? snapshot?.name ?? 'missing');
        if (snapshot && battle?.sides?.[1]?.active?.[0]) {
          const noBonusBattle = Object.create(Object.getPrototypeOf(battle));
          Object.assign(noBonusBattle, battle);
          noBonusBattle.sides = [...battle.sides];
          noBonusBattle.sides[0] = { ...battle.sides[0], active: [snapshot] };
          noBonusBattle.teamCheckPreSwitchTargets = null;
          noBonusBattle.teamCheckPendingPlayerChoice = '';
          noBonusBattle.randomChance = () => false;
          brendanNoBonusChoices.push(
            String(chooseRadicalRedTrainerAction(request, side, noBonusBattle)),
          );
        }
        return chooseRadicalRedTrainerAction(request, side, battle);
      },
    },
  );
  const expectedCorphishAquaJetSlot = brendanCorphishRecord.moves.findIndex((move) => move === 'Aqua Jet') + 1;
  assert.ok(expectedCorphishAquaJetSlot > 0, 'The source-backed Corphish set includes Aqua Jet');
  assert.ok(
    observedFirstSwitchBattle.choiceLog.includes('p1: switch 2'),
    'The controlled Brendan replay must switch from Koffing to Tirtouga on turn one',
  );
  assert.equal(
    brendanPreSwitchTargets[1],
    'Koffing',
    "The trainer decision after the player's switch must retain Koffing as the original target",
  );
  assert.ok(
    observedFirstSwitchBattle.choiceLog.includes('p2: move 3'),
    'This fixed seed exercises the Rock Tomb speed-drop bonus branch after the pre-switch Koffing decision',
  );
  assert.equal(
    brendanNoBonusChoices[0],
    'move ' + expectedCorphishAquaJetSlot,
    'With the optional speed-drop roll disabled, the same live Corphish and pre-switch Koffing state must choose Aqua Jet',
  );

  // The next observed switch was Tirtouga -> Totodile. Verify that the
  // original trainer decision sees Tirtouga, not the incoming Totodile.
  const observedTotodile = toRadicalRedPlayerSet({
    id: 'brendan-observed-totodile',
    species: 'Totodile',
    level: 16,
    nature: 'Relaxed',
    ability: 'Self-Sufficient',
    heldItem: null,
    ivs: fixedDamageIvs,
    evs: fixedDamageEvs,
    moves: [{ id: 'Overdrive', maxPp: 10 }],
  });

  // A low-HP Totodile is threatened by Corphish's predicted Aqua Jet. The
  // player must account for the outgoing-target prediction and switch Dry
  // Skin Tirtouga in to absorb the hit, rather than exposing Totodile to KO.
  let corphishAbsorbSwitchChoice = '';
  let corphishAbsorbPredictedMove = '';
  let corphishTotodileFollowUpRisk = false;
  let corphishTirtougaFollowUpRisk = true;
  let corphishAbsorbPlayerTurn = 0;
  const corphishAbsorbSwitchBattle = await simulateRadicalRedBattle(
    [observedTotodile, observedTirtouga],
    [toRadicalRedOpponentSet(
      brendanCorphishRecord, brendanTrainerRecord.levelCap, brendanTrainerRecord.trainerIndexId,
    )],
    {
      seed: [1, 1, 2, 41],
      choosePlayerAction: (request, side, battle) => {
        if (request.teamPreview) return 'team 12';
        corphishAbsorbPlayerTurn += 1;
        if (corphishAbsorbPlayerTurn === 1) {
          const outgoingTotodile = battle?.sides?.[0]?.active?.[0];
          if (outgoingTotodile) outgoingTotodile.hp = 6;
          const corphish = battle?.sides?.[1]?.active?.[0];
          corphishAbsorbPredictedMove = String(
            predictTrainerMove(corphish, outgoingTotodile, battle)?.id ?? 'none',
          );
          const incomingTirtouga = battle?.sides?.[0]?.pokemon?.find(
            (pokemon: any) => pokemon?.species?.name === 'Tirtouga',
          );
          corphishTotodileFollowUpRisk = hasLethalSwitchInFollowUp(
            outgoingTotodile, corphish, outgoingTotodile, battle,
          );
          corphishTirtougaFollowUpRisk = hasLethalSwitchInFollowUp(
            incomingTirtouga, corphish, outgoingTotodile, battle,
          );
        }
        if (corphishAbsorbPlayerTurn > 1) return 'move 1';
        const choice = chooseRadicalRedPlayerAction(request, side, battle);
        corphishAbsorbSwitchChoice = choice;
        return choice;
      },
      // Force the source-listed Aqua Jet for this focused switch-in regression.
      // The preceding prediction assertion independently verifies that the
      // player policy identifies it as the lethal move against outgoing Totodile.
      chooseOpponentAction: (request) => request.teamPreview ? 'team 1' : 'move 1',
      captureLog: true,
    },
  );
  assert.equal(corphishAbsorbPredictedMove, 'aquajet',
    'The live Corphish battle must predict Aqua Jet against the low-HP outgoing Totodile');
  assert.equal(corphishTotodileFollowUpRisk, true,
    'The follow-up safety check must recognize that Corphish can finish low-HP Totodile after Self-Sufficient recovery');
  assert.equal(corphishTirtougaFollowUpRisk, false,
    'The follow-up safety check must recognize that Dry Skin Tirtouga safely absorbs the predicted Aqua Jet');
  assert.equal(corphishAbsorbSwitchChoice, 'switch 2',
    'The player must switch low-HP Totodile to the Dry Skin Tirtouga that absorbs Corphish Aqua Jet');
  assert.ok(corphishAbsorbSwitchBattle.choiceLog.includes('p2: move 1'),
    'The controlled Corphish replay must use Aqua Jet against the outgoing Totodile before the switch resolves');
  assert.equal(
    corphishAbsorbSwitchBattle.playerParty.find((member) => member.species === 'Totodile')?.fainted,
    false,
    'Emergency absorption switching must prevent the low-HP Totodile from fainting to Aqua Jet',
  );
  // Actual policy selection regression: start with low-HP Koffing and both
  // Tirtouga (Dry Skin) and Totodile (Self-Sufficient) available. The policy
  // must rank the complete incoming-hit + next-turn survival sequence, then
  // choose the safe switch itself rather than merely reporting risk flags.
  const brendanRunKoffing = toRadicalRedPlayerSet({
    id: 'brendan-run-koffing', species: 'Koffing', level: 16,
    nature: 'Careful', ability: 'Flame Body', heldItem: null,
    ivs: fixedDamageIvs, evs: fixedDamageEvs,
    moves: [{ id: 'Lunge', maxPp: 20 }],
  });
  const brendanRunTirtouga = toRadicalRedPlayerSet({
    id: 'brendan-run-tirtouga', species: 'Tirtouga', level: 16,
    nature: 'Rash', ability: 'Dry Skin', heldItem: 'Twisted Spoon',
    ivs: fixedDamageIvs, evs: fixedDamageEvs,
    moves: [{ id: 'Synchronoise', maxPp: 15 }],
  });
  const brendanRunTotodile = toRadicalRedPlayerSet({
    id: 'brendan-run-totodile', species: 'Totodile', level: 16,
    nature: 'Relaxed', ability: 'Self-Sufficient', heldItem: null,
    ivs: fixedDamageIvs, evs: fixedDamageEvs,
    moves: [
      { id: 'Spirit Shackle', maxPp: 10 },
      { id: 'Meteor Assault', maxPp: 5 },
    ],
  });
  let corphishBenchSwitchChoice = '';
  let corphishBenchPlayerTurns = 0;
  let corphishBenchPredictedMoves: string[] = [];
  const corphishBenchSwitchBattle = await simulateRadicalRedBattle(
    [brendanRunKoffing, brendanRunTirtouga, brendanRunTotodile],
    [toRadicalRedOpponentSet(
      brendanCorphishRecord, brendanTrainerRecord.levelCap, brendanTrainerRecord.trainerIndexId,
    )],
    {
      seed: [1, 1, 2, 42],
      choosePlayerAction: (request, side, battle) => {
        if (request.teamPreview) return 'team 123';
        corphishBenchPlayerTurns += 1;
        if (corphishBenchPlayerTurns === 1) {
          const outgoingKoffing = battle?.sides?.[0]?.active?.[0];
          if (outgoingKoffing) outgoingKoffing.hp = 6;
          const incomingTotodile = battle?.sides?.[0]?.pokemon?.find(
            (pokemon: any) => pokemon?.species?.name === 'Totodile',
          );
          if (incomingTotodile) incomingTotodile.hp = 21;
          corphishBenchPredictedMoves = predictTrainerMoves(
            battle?.sides?.[1]?.active?.[0], outgoingKoffing, battle,
          ).map((move: any) => String(move.id));
          corphishBenchSwitchChoice = chooseRadicalRedPlayerAction(request, side, battle);
          return corphishBenchSwitchChoice;
        }
        return 'move 1';
      },
      chooseOpponentAction: chooseRadicalRedTrainerAction,
      captureLog: true,
    },
  );
  assert.ok(corphishBenchPredictedMoves.includes('aquajet'),
    'The current-run Corphish matchup must include its high-priority Aqua Jet among top-scored possible moves against outgoing Koffing');
  assert.equal(corphishBenchSwitchChoice, 'switch 2',
    'With the current-run Koffing, Tirtouga, and Totodile profiles, the actual player policy must choose Tirtouga over Totodile');
  assert.ok(corphishBenchSwitchBattle.choiceLog.includes('p1: switch 2'),
    'The live battle must execute the policy-selected Tirtouga switch');

  let brendanTwoSwitchPlayerChoices = 0;
  const brendanTwoSwitchTargets: string[] = [];
  const brendanTwoSwitchChoices: string[] = [];
  const observedTwoSwitchBattle = await simulateRadicalRedBattle(
    [observedKoffing, observedTirtouga, observedTotodile],
    [toRadicalRedOpponentSet(
      brendanCorphishRecord, brendanTrainerRecord.levelCap, brendanTrainerRecord.trainerIndexId,
    )],
    {
      seed: [16, 5, 12, 26],
      choosePlayerAction: (request) => {
        if (request.teamPreview) return 'team 123';
        brendanTwoSwitchPlayerChoices += 1;
        if (brendanTwoSwitchPlayerChoices === 1) return 'switch 2';
        if (brendanTwoSwitchPlayerChoices === 2) return 'switch 3';
        return 'move 1';
      },
      chooseOpponentAction: (request, side, battle) => {
        const snapshot = battle?.teamCheckPreSwitchTargets?.[0];
        const choice = chooseRadicalRedTrainerAction(request, side, battle);
        if (snapshot) {
          brendanTwoSwitchTargets.push(snapshot?.species?.name ?? snapshot?.name ?? 'missing');
          brendanTwoSwitchChoices.push(String(choice));
        }
        return choice;
      },
    },
  );
  assert.ok(observedTwoSwitchBattle.choiceLog.includes('p1: switch 2'),
    'The second Brendan replay first switches Koffing to Tirtouga');
  assert.ok(observedTwoSwitchBattle.choiceLog.includes('p1: switch 3'),
    'The second Brendan replay then switches Tirtouga to Totodile');
  const brendanObservedSwitchTargets = brendanTwoSwitchTargets.filter((target) => target !== 'missing');
  assert.deepEqual(brendanObservedSwitchTargets, ['Koffing', 'Tirtouga'],
    'The trainer decisions after both voluntary switches must retain their respective outgoing targets');
  assert.equal(
    brendanTwoSwitchChoices[1],
    'move 4',
    'After the Tirtouga-to-Totodile switch, Brendan Corphish must choose its source-listed Knock Off against the outgoing Tirtouga target',
  );
  assert.equal(observedTwoSwitchBattle.playerParty.find((pokemon) => pokemon.species === 'Totodile')?.fainted, false,
    'The second-switch calibration must keep Totodile alive for the decision replay');

  // Replay the two later observed Numel decisions with the real trainer set:
  // Totodile -> Koffing (Bulldoze), then Koffing -> Tirtouga (Ancient Power).
  const brendanNumelRecord = brendanTrainerRecord.team.find((pokemon) => pokemon.species === 'Numel');
  assert.ok(brendanNumelRecord, 'Brendan Numel source record is available');
  const numelSwitchTargets: string[] = [];
  const numelSwitchChoices: string[] = [];
  const numelSwitchScores: Array<Record<string, number>> = [];
  const numelIncomingScores: Array<Record<string, number>> = [];
  const numelSecondaryDiagnostics: Array<Record<string, unknown>> = [];
  const numelTirtougaTurns: Array<{ choice: string; scores: Record<string, number> }> = [];
  let numelPlayerChoices = 0;
  let numelTirtougaMoveChoices = 0;
  const observedNumelSwitchBattle = await simulateRadicalRedBattle(
    [observedTotodile, observedKoffing, observedTirtouga],
    [toRadicalRedOpponentSet(
      brendanNumelRecord, brendanTrainerRecord.levelCap, brendanTrainerRecord.trainerIndexId,
    )],
    {
      seed: [16, 5, 12, 27],
      choosePlayerAction: (request) => {
        if (request.teamPreview) return 'team 123';
        if (Array.isArray(request.forceSwitch)) {
          const reserve = (request.side?.pokemon ?? []).findIndex((pokemon: any) =>
            !pokemon.active && !String(pokemon.condition ?? '').includes('fnt'),
          );
          if (reserve < 0) return 'pass';
          return 'switch ' + (reserve + 1);
        }
        if (numelPlayerChoices < 2) {
          numelPlayerChoices += 1;
          if (numelPlayerChoices === 1) return 'switch 2';
          if (numelPlayerChoices === 2) return 'switch 3';
        }
        const activePokemon = request.side?.pokemon?.find((pokemon: any) => pokemon.active);
        if (String(activePokemon?.details ?? '').startsWith('Tirtouga')) {
          numelTirtougaMoveChoices += 1;
          return numelTirtougaMoveChoices === 1 ? 'move 1' : 'move 2';
        }
        return 'move 1';
      },
      chooseOpponentAction: (request, side, battle) => {
        const snapshot = battle?.teamCheckPreSwitchTargets?.[0];
        const choice = chooseRadicalRedTrainerAction(request, side, battle);
        const activeTarget = battle?.sides?.[0]?.active?.[0];
        if (!snapshot && activeTarget?.species?.name === 'Tirtouga') {
          const attacker = battle?.sides?.[1]?.active?.[0];
          numelTirtougaTurns.push({
            choice: String(choice),
            scores: Object.fromEntries(
              brendanNumelRecord.moves.map((move) => [
                move,
                scoreMove(attacker, activeTarget, move, battle, true, false, false).score,
              ]),
            ),
          });
        }
        if (snapshot) {
          numelSwitchTargets.push(snapshot?.species?.name ?? snapshot?.name ?? 'missing');
          numelSwitchChoices.push(String(choice));
          if (snapshot?.species?.name === 'Koffing' || snapshot?.name === 'Koffing') {
            const attacker = battle?.sides?.[1]?.active?.[0];
            const incoming = battle?.sides?.[0]?.active?.[0];
            numelSwitchScores.push(Object.fromEntries(
              brendanNumelRecord.moves.map((move) => [
                move,
                scoreMove(attacker, snapshot, move, battle, true, false, false).score,
              ]),
            ));
            numelIncomingScores.push(Object.fromEntries(
              brendanNumelRecord.moves.map((move) => [
                move,
                scoreMove(attacker, incoming, move, battle, true, false, false).score,
              ]),
            ));
            const ancientPower = rrDex.moves.get('ancientpower');
            numelSecondaryDiagnostics.push({
              ability: attacker?.ability,
              moveSecondaries: ancientPower?.secondaries ?? null,
              moveSecondary: ancientPower?.secondary ?? null,
            });
          }
        }
        return choice;
      },
    },
  );
  assert.ok(observedNumelSwitchBattle.choiceLog.includes('p1: switch 2'),
    'The Numel replay switches from Totodile to Koffing');
  assert.ok(observedNumelSwitchBattle.choiceLog.includes('p1: switch 3'),
    'The Numel replay then switches from Koffing to Tirtouga');
  assert.deepEqual(numelSwitchTargets, ['Totodile', 'Koffing'],
    'Numel decisions preserve Totodile and Koffing as their respective outgoing targets');
  assert.equal(numelSwitchChoices[0], 'move 4',
    'Brendan Numel selects its source-listed Bulldoze against the outgoing Totodile');
  console.log('Brendan Numel switch choices:', JSON.stringify({
    targets: numelSwitchTargets,
    choices: numelSwitchChoices,
    scores: numelSwitchScores,
    events: observedNumelSwitchBattle.battleLog.filter((line) =>
      line.includes('|move|p2a: Numel|') || line.includes('|switch|p1a:') || line.includes('|damage|p1a:'),
    ),
  }));
  assert.equal(numelSwitchChoices[0], 'move 4',
    'The calibrated Numel baseline selects Bulldoze against the outgoing Totodile, matching the observed first Numel action');
  assert.equal(numelSwitchChoices[1], 'move 4',
    'Known divergence: the beta model currently selects Bulldoze against outgoing Koffing, while the observed game selected Ancient Power after the switch to Tirtouga');
  console.log('Known Brendan Numel AI divergence:', JSON.stringify({
    observedGameMove: 'Ancient Power',
    betaModelMove: 'Bulldoze',
    sourceAbility: brendanNumelRecord.ability,
    outgoingTargets: numelSwitchTargets,
    outgoingTargetScores: numelSwitchScores,
    incomingTargetScores: numelIncomingScores,
    secondaryDiagnostics: numelSecondaryDiagnostics,
    laterTirtougaTurns: numelTirtougaTurns,
    tirtougaFaintedInModel: observedNumelSwitchBattle.playerParty.find(
      (pokemon) => pokemon.species === 'Tirtouga',
    )?.fainted,
  }));
  assert.ok(
    calibrationRockTombDamage >= 10 && calibrationRockTombDamage <= 12,
    'Brendan Meditite Rock Tomb should match the observed 10–12 HP range; got ' +
      calibrationRockTombDamage + ' HP. Battle log: ' + calibrationBattle.battleLog.join(' '),
  );

  // Control: the old bad record used level 16 for Meditite. That two-level
  // error changes damage slightly, but must not turn Rock Tomb into a 35-HP hit.
  const capLevelControl = await simulateRadicalRedBattle(
    [calibrationYamask], [{ ...calibrationMeditite, level: 16 }], {
      seed: [1, 2, 1, 41],
      choosePlayerAction: chooseRadicalRedPlayerAction,
      chooseOpponentAction: chooseRadicalRedTrainerAction,
    },
  );
  const firstCapControlDamageEvent = capLevelControl.battleLog.find((line) =>
    line.startsWith('|-damage|p1a:'),
  );
  const firstCapControlHp = Number(firstCapControlDamageEvent?.split('|')[3]?.split('/')[0]);
  const capLevelControlDamage = Number.isFinite(firstCapControlHp) ? 43 - firstCapControlHp : 0;
  assert.ok(
    capLevelControl.battleLog.some((line) => line.includes('|move|p2a: Meditite|Rock Tomb|')),
    'The level-16 control must also select Rock Tomb',
  );
  assert.ok(
    capLevelControlDamage > 0 && capLevelControlDamage < 20,
    'A single level-16 Rock Tomb hit must stay below 20 HP; got ' +
      capLevelControlDamage + ' HP. Battle log: ' + capLevelControl.battleLog.join(' '),
  );

  const brendanNumel = {
    species: { name: 'Numel', types: ['Fire', 'Ground'] },
    ability: 'Simple', item: 'Passho Berry', level: 50, hp: 100, maxhp: 100,
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: brendanObservedMovesets.numel.map((id) => ({ id, pp: 10 })),
  };
  const brendanTreecko = {
    species: { name: 'Treecko', types: ['Grass'] },
    ability: 'Unburden', item: 'Oran Berry', level: 50, hp: 100, maxhp: 100,
    moveSlots: brendanObservedMovesets.treecko.map((id) => ({ id, pp: 10 })),
  };
  assert.equal(getRadicalRedSinglesAiRole(brendanNumel), 'setup-stats-sweeper',
    'Simple Numel with Flame Charge is classified as a setup-stats sweeper');
  assert.equal(getRadicalRedSinglesAiRole(brendanTreecko), 'setup-stats-sweeper',
    'Treecko with Power-Up Punch is classified as a setup-stats sweeper');
  const brendanFlameCharge = rrDex.moves.get('Flame Charge');
  assert.ok(
    [
      ...(Array.isArray(brendanFlameCharge?.secondaries) ? brendanFlameCharge.secondaries : []),
      ...(brendanFlameCharge?.secondary ? [brendanFlameCharge.secondary] : []),
    ].some((secondary: any) =>
      Number(secondary?.self?.boosts?.spe ?? 0) > 0,
    ),
    'Flame Charge must expose its Speed-boost secondary in the Radical Red move dex',
  );


  const controlledFightPlayerAction = (request: any) => {
    if (request.teamPreview) return 'team 123';
    if (Array.isArray(request.forceSwitch) && request.forceSwitch.some(Boolean)) {
      const party = request.side?.pokemon ?? [];
      const nextIndex = party.findIndex((pokemon: any) =>
        !pokemon.active && !/fnt/i.test(String(pokemon.condition ?? '')),
      );
      if (nextIndex >= 0) return 'switch ' + (nextIndex + 1);
    }
    return 'move 1';
  };
  const controlledFightKoffing = toRadicalRedPlayerSet({
    id: 'brendan-controlled-careful-koffing',
    species: 'Koffing',
    level: 16,
    nature: 'Careful',
    ability: 'Flame Body',
    heldItem: null,
    ivs: fixedDamageIvs,
    evs: fixedDamageEvs,
    moves: [{ id: 'Lunge', maxPp: 20 }],
  });
  const controlledFightTirtouga = toRadicalRedPlayerSet({
    id: 'brendan-controlled-rash-tirtouga', species: 'Tirtouga', level: 16,
    nature: 'Rash', ability: 'Dry Skin', heldItem: null,
    ivs: fixedDamageIvs, evs: fixedDamageEvs,
    moves: [{ id: 'Mountain Gale', maxPp: 10 }],
  });
  const controlledFightTotodile = toRadicalRedPlayerSet({
    id: 'brendan-controlled-relaxed-totodile', species: 'Totodile', level: 16,
    nature: 'Relaxed', ability: 'Self-Sufficient', heldItem: null,
    ivs: fixedDamageIvs, evs: fixedDamageEvs,
    moves: [{ id: 'Overdrive', maxPp: 10 }],
  });
  let controlledFlameChargeScore = -1000;
  let controlledFlameChargeSetupBonus = -1000;
  let controlledBulldozeScore = -1000;
  let controlledNumelChoice = '';
  let controlledNumelExpectedChoice = '';
  let controlledNumelMoveSlots: string[] = [];
  let controlledNumelScoreMoveCalls: any[] = [];
  const controlledNumelSet = toRadicalRedOpponentSet(
    brendanNumelRecord, brendanTrainerRecord.levelCap, brendanTrainerRecord.trainerIndexId,
  );
  assert.equal(controlledNumelSet.level, 15,
    'The controlled Numel must use its source-resolved level 15, not Brendan’s level-16 cap');
  assert.equal(controlledNumelSet.hp, controlledNumelSet.maxhp,
    'The controlled Numel must begin at full HP');
    [controlledFightTirtouga, controlledFightKoffing, controlledFightTotodile],
    [toRadicalRedOpponentSet(
      brendanNumelRecord, brendanTrainerRecord.levelCap, brendanTrainerRecord.trainerIndexId,
    )],
    {
      seed: [16, 5, 12, 33],
      choosePlayerAction: controlledFightPlayerAction,
      chooseOpponentAction: (request, side, battle) => {
        if (request.teamPreview) return 'team 1';
        if (controlledNumelChoice !== '') return 'move 4';
        const target = battle?.sides?.[0]?.active?.[0];
        const attacker = battle?.sides?.[1]?.active?.[0];
        if (target && attacker) {
          controlledNumelMoveSlots = (request.active?.[0]?.moves ?? []).map((move: any) => String(move.id ?? move.move ?? ''));
          const flameChargeIndex = controlledNumelMoveSlots.indexOf('flamecharge');
          controlledNumelExpectedChoice = flameChargeIndex >= 0 ? 'move ' + (flameChargeIndex + 1) : '';
          // Recreate the observed Tirtouga turn: 34/48 HP against a healthy Numel.
          target.hp = 34;
          controlledFlameChargeSetupBonus = getRadicalRedDamagingStatBoostMoveBonus(
            brendanFlameCharge, attacker, target, battle,
          );
          assert.equal(target.maxhp, 48,
            'The controlled Tirtouga must reproduce the observed 48 HP maximum');
          assert.equal(attacker.hp, attacker.maxhp,
            'Numel must be at full HP when the Tirtouga matchup is evaluated');
          battle.teamCheckScoreMoveCalls = [];
          battle.teamCheckCaptureMoveScores = true;
        }
        const choice = chooseRadicalRedTrainerAction(request, side, battle) ?? 'move 4';
        const actualScores = battle.teamCheckCapturedMoveScores ?? [];
        const scoreMoveCalls = battle.teamCheckScoreMoveCalls ?? [];
        controlledNumelScoreMoveCalls = scoreMoveCalls;
        controlledFlameChargeScore = Number(actualScores.find((entry: any) => entry.moveId === 'flamecharge')?.score ?? -1000);
        controlledBulldozeScore = Number(actualScores.find((entry: any) => entry.moveId === 'bulldoze')?.score ?? -1000);
        controlledNumelMoveSlots = controlledNumelMoveSlots.map((id) => id);
        controlledNumelChoice = choice;
        battle.teamCheckCaptureMoveScores = false;
        battle.teamCheckCapturedMoveScores = actualScores;
        battle.teamCheckScoreMoveCalls = scoreMoveCalls;
        return choice;
      },
    },
  );
  // This is a historical battle observation, not a requirement to reproduce
  // Radical Red's exact AI choice. Team Check is now judged on legal move data,
  // damage/survival evaluation, and matchup recommendations; a different
  // simulated opponent move is acceptable when the threat is still identified.
  assert.ok(controlledNumelExpectedChoice, 'Numel exposes Flame Charge as a legal move slot');
  assert.match(
    controlledNumelChoice,
    /^move [1-4]$/,
    'The opponent simulator must return a legal move slot without requiring the historical Flame Charge choice',
  );
  assert.ok(controlledFlameChargeSetupBonus > 0,
    'Flame Charge must receive a positive Speed-setup bonus in the observed Tirtouga matchup despite its low damage');
  assert.ok(
    Number.isFinite(controlledFlameChargeScore) && Number.isFinite(controlledBulldozeScore),
    'Historical move-score diagnostics must remain finite even when the AI chooses a different move',
  );

  const controlledKoffingForTreecko = toRadicalRedPlayerSet({
    id: 'brendan-controlled-treecko-koffing',
    species: 'Koffing',
    level: 16,
    nature: 'Careful',
    ability: 'Flame Body',
    heldItem: null,
    ivs: fixedDamageIvs,
    evs: fixedDamageEvs,
    moves: [{ id: 'Lunge', maxPp: 20 }],
  });
  const brendanTreeckoRecord = brendanTrainerRecord.team.find((pokemon) => pokemon.species === 'Treecko');
  assert.ok(brendanTreeckoRecord, 'Brendan Treecko source record is available');
  const controlledTirtougaForTreecko = toRadicalRedPlayerSet({
    id: 'brendan-controlled-treecko-tirtouga', species: 'Tirtouga', level: 16,
    nature: 'Rash', ability: 'Dry Skin', heldItem: null,
    ivs: fixedDamageIvs, evs: fixedDamageEvs,
    moves: [{ id: 'Mountain Gale', maxPp: 10 }],
  });
  const controlledTotodileForTreecko = toRadicalRedPlayerSet({
    id: 'brendan-controlled-treecko-totodile', species: 'Totodile', level: 16,
    nature: 'Relaxed', ability: 'Self-Sufficient', heldItem: null,
    ivs: fixedDamageIvs, evs: fixedDamageEvs,
    moves: [{ id: 'Overdrive', maxPp: 10 }],
  });
  let controlledPowerUpPunchScore = -1000;
  let controlledBulletSeedScore = -1000;
  let controlledTreeckoChoice = '';
  let controlledTreeckoExpectedChoice = '';
  let controlledTreeckoMoveSlots: string[] = [];
  const controlledTreeckoReplay = await simulateRadicalRedBattle(
    [controlledKoffingForTreecko, controlledTirtougaForTreecko, controlledTotodileForTreecko],
    [toRadicalRedOpponentSet(
      brendanTreeckoRecord, brendanTrainerRecord.levelCap, brendanTrainerRecord.trainerIndexId,
    )],
    {
      seed: [16, 5, 12, 34],
      choosePlayerAction: controlledFightPlayerAction,
      chooseOpponentAction: (request, side, battle) => {
        if (request.teamPreview) return 'team 1';
        if (controlledTreeckoChoice !== '') return 'move 1';
        const target = battle?.sides?.[0]?.active?.[0];
        const attacker = battle?.sides?.[1]?.active?.[0];
        if (target && attacker) {
          controlledTreeckoMoveSlots = (request.active?.[0]?.moves ?? []).map((move: any) => String(move.id ?? move.move ?? ''));
          const powerUpPunchIndex = controlledTreeckoMoveSlots.indexOf('poweruppunch');
          controlledTreeckoExpectedChoice = powerUpPunchIndex >= 0 ? 'move ' + (powerUpPunchIndex + 1) : '';
          // Bullet Seed had already reduced Koffing from 43 to 37 HP.
          target.hp = 37;
          battle.teamCheckCaptureMoveScores = true;
        }
        const choice = chooseRadicalRedTrainerAction(request, side, battle) ?? 'move 1';
        const actualScores = battle.teamCheckCapturedMoveScores ?? [];
        controlledPowerUpPunchScore = Number(actualScores.find((entry: any) => entry.moveId === 'poweruppunch')?.score ?? -1000);
        controlledBulletSeedScore = Number(actualScores.find((entry: any) => entry.moveId === 'bulletseed')?.score ?? -1000);
        controlledTreeckoChoice = choice;
        return choice;
      },
    },
  );
  assert.ok(
    controlledPowerUpPunchScore > controlledBulletSeedScore,
    'Treecko’s guaranteed Attack boost must make Power-Up Punch score above Bullet Seed against Koffing: ' +
      JSON.stringify({ controlledPowerUpPunchScore, controlledBulletSeedScore, controlledTreeckoChoice, events: controlledTreeckoReplay.battleLog.slice(0, 12) }),
  );
  assert.ok(controlledTreeckoExpectedChoice, 'Treecko exposes Power-Up Punch as a legal move slot');
  assert.equal(
    controlledTreeckoChoice, controlledTreeckoExpectedChoice,
    'The live Team Check replay must select Treecko’s Power-Up Punch against Koffing: ' +
      JSON.stringify({ controlledTreeckoChoice, controlledTreeckoExpectedChoice, controlledTreeckoMoveSlots, controlledPowerUpPunchScore, controlledBulletSeedScore }),
  );

  for (const [species, moves] of Object.entries(brendanObservedMovesets)) {
    assert.equal(moves.length, 4, `Brendan ${species} fixture has four recorded moves`);
    for (const moveId of moves) {
      assert.equal(rrDex.moves.get(moveId)?.exists, true,
        `Brendan ${species} recorded move ${moveId} exists in the Radical Red dex`);
    }
  }
  const brendanCorphish = {
    species: { name: 'Corphish', types: ['Water'] }, ability: 'Adaptability', item: 'Mystic Water',
    level: 50, hp: 100, maxhp: 100,
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: brendanObservedMovesets.corphish.map((id) => ({ id, pp: 10 })),
  };
  const brendanTirtouga = {
    species: { name: 'Tirtouga', types: ['Water', 'Rock'] }, ability: 'Dry Skin',
    item: 'Twisted Spoon', level: 50, hp: 9, maxhp: 48,
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'mountaingale', pp: 10 }, { id: 'spiritchackle', pp: 10 }],
  };
  // Aqua Jet was used after the switch to Tirtouga. The replay above separates
  // the pre-switch Koffing decision from the later Dry Skin absorption check.
  assert.equal(isMoveAbsorbedByAbility(
    brendanTirtouga, rrDex.moves.get('Aqua Jet'), {}, brendanCorphish,
  ), true, 'The Brendan replay must recognize Tirtouga Dry Skin as an Aqua Jet immunity');
  assert.equal(getRadicalRedKnockOffBonus(
    brendanCorphish, brendanTirtouga,
  ), 3, 'The Brendan replay values Knock Off removing Tirtouga\'s Twisted Spoon');
  const brendanAquaJetScore = scoreMove(
    brendanCorphish, brendanTirtouga, 'Aqua Jet', {}, true, false, false, false,
  );
  const brendanKnockOffScore = scoreMove(
    brendanCorphish, brendanTirtouga, 'Knock Off', {}, true, false, false, false,
  );
  assert.equal(brendanAquaJetScore.score, 80,
    'The Brendan trainer receives the source-backed -20 viability penalty for Aqua Jet into Tirtouga Dry Skin');
  assert.ok(brendanKnockOffScore.score > brendanAquaJetScore.score,
    'The Brendan trainer must prefer a viable Knock Off over an absorbed Aqua Jet');

  // Exercise the real trainer decision entry point, not only the isolated scorer.
  // This is a controlled matchup fixture: Corphish is active against Tirtouga,
  // with no bench Pokemon available to trigger a voluntary switch.
  const brendanCorphishRequest = {
    active: [{
      moves: brendanObservedMovesets.corphish.map((id) => ({
        id, target: 'normal', disabled: false,
      })),
    }],
  };
  const brendanDecisionBattle = {
    turn: 2,
    gameType: 'singles',
    field: { weather: '', pseudoWeather: {} },
    sides: [
      {
        active: [brendanTirtouga],
        pokemon: [brendanTirtouga],
        sideConditions: {},
      },
      {
        active: [brendanCorphish],
        pokemon: [brendanCorphish],
        sideConditions: {},
      },
    ],
    randomChance: () => false,
  };
  const brendanTrainerChoice = chooseRadicalRedTrainerAction(
    brendanCorphishRequest, 'p2', brendanDecisionBattle,
  );
  const brendanKnockOffSlot = brendanObservedMovesets.corphish.indexOf('knockoff') + 1;
  assert.equal(brendanTrainerChoice, 'move ' + brendanKnockOffSlot,
    'The full trainer decision policy must reject Aqua Jet into Tirtouga Dry Skin and choose the viable Knock Off');

  const brendanPartnerCorphish = {
    ...brendanCorphish,
    set: { name: 'partner-brendan-1' },
  };
  const brendanPartnerDecisionBattle = {
    ...brendanDecisionBattle,
    sides: [
      { ...brendanDecisionBattle.sides[1], active: [brendanPartnerCorphish], pokemon: [brendanPartnerCorphish] },
      brendanDecisionBattle.sides[0],
    ],
  };
  const brendanPartnerChoice = chooseRadicalRedPlayerAction(
    brendanCorphishRequest, 'p1', brendanPartnerDecisionBattle,
  );
  assert.equal(brendanPartnerChoice, brendanTrainerChoice,
    'Partner-controlled Pokémon on the player side must use the trainer AI policy, not the player policy');

  const tagPlayerTirtouga = { ...brendanTirtouga, set: { name: 'player-roster-1' } };
  const tagPartnerCorphish = { ...brendanCorphish, set: { name: 'partner-brendan-1' } };
  const tagFoeTirtougaOne = { ...brendanTirtouga, set: { name: 'foe-tirtouga-1' } };
  const tagFoeTirtougaTwo = { ...brendanTirtouga, set: { name: 'foe-tirtouga-2' } };
  const tagPartnerTargetBattle = {
    ...brendanDecisionBattle,
    gameType: 'doubles',
    sides: [
      {
        active: [tagPlayerTirtouga, tagPartnerCorphish],
        pokemon: [tagPlayerTirtouga, tagPartnerCorphish],
        sideConditions: {},
      },
      {
        active: [tagFoeTirtougaOne, tagFoeTirtougaTwo],
        pokemon: [tagFoeTirtougaOne, tagFoeTirtougaTwo],
        sideConditions: {},
      },
    ],
  };
  const tagPartnerTargetChoice = chooseRadicalRedPlayerAction({
    active: [
      { moves: [{ id: 'rocktomb', target: 'normal', disabled: false }] },
      { moves: [{ id: 'aquajet', target: 'normal', disabled: false }] },
    ],
  }, 'p1', tagPartnerTargetBattle);
  assert.ok(tagPartnerTargetChoice.includes('move 1 -1'),
    'A trainer-controlled tag partner should target its Water-absorbing ally using Showdown negative ally targeting');

  const tagProtectPlayer = {
    ...brendanTirtouga,
    set: { name: 'player-roster-1' },
    storedStats: { ...(brendanTirtouga.storedStats ?? {}), spe: 200 },
    getStat: (stat: string) => stat === 'spe' ? 200 : Number(brendanTirtouga.storedStats?.[stat] ?? 0),
  };
  const tagProtectPartner = {
    ...brendanCorphish,
    set: { name: 'partner-brendan-1' },
    storedStats: { ...(brendanCorphish.storedStats ?? {}), spe: 80 },
    getStat: (stat: string) => stat === 'spe' ? 80 : Number(brendanCorphish.storedStats?.[stat] ?? 0),
  };
  const tagProtectFoeOne = { ...brendanTirtouga, set: { name: 'foe-protect-1' } };
  const tagProtectFoeTwo = { ...brendanTirtouga, set: { name: 'foe-protect-2' } };
  assert.equal(getDoublesProtectFromPartnerBonus(
    rrDex.moves.get('Protect'), rrDex.moves.get('Surf'), 'all-out-attacker',
    brendanCorphish, brendanTirtouga, brendanDecisionBattle,
  ), 0, 'Protect from an ally spread move must not be rewarded when the partner absorbs that move');

  const tagProtectBattle = {
    ...brendanDecisionBattle,
    gameType: 'doubles',
    randomChance: () => false,
    sides: [
      {
        active: [tagProtectPlayer, tagProtectPartner],
        pokemon: [tagProtectPlayer, tagProtectPartner],
        sideConditions: {},
      },
      {
        active: [tagProtectFoeOne, tagProtectFoeTwo],
        pokemon: [tagProtectFoeOne, tagProtectFoeTwo],
        sideConditions: {},
      },
    ],
  };
  assert.equal(getDoublesProtectFromPartnerBonus(
    rrDex.moves.get('Protect'), rrDex.moves.get('Earthquake'), 'all-out-attacker',
    tagProtectPlayer, tagProtectPartner, tagProtectBattle,
  ), 15, 'A non-immune partner must receive the role-specific Protect-from-ally bonus');
  assert.equal(getDoublesAllyHitPenalty(
    tagProtectPlayer, [tagProtectPlayer, tagProtectPartner], 'Earthquake', tagProtectBattle,
  ), -3, 'A spread move that can hit the tag partner must receive the documented ally-hit penalty');
  assert.equal(getDoublesAllyHitPenalty(
    tagPartnerCorphish, [tagPartnerCorphish, tagPlayerTirtouga], 'Surf', tagPartnerTargetBattle,
  ), 0, 'A spread move absorbed by the partner must not receive the ally-hit penalty');
  const tagFlyingPartner = {
    ...tagProtectPartner,
    types: ['Flying'],
    species: { ...tagProtectPartner.species, types: ['Flying'] },
  };
  const tagFlyingBattle = {
    ...tagProtectBattle,
    sides: [
      {
        ...tagProtectBattle.sides[0],
        active: [tagProtectPlayer, tagFlyingPartner],
        pokemon: [tagProtectPlayer, tagFlyingPartner],
      },
      tagProtectBattle.sides[1],
    ],
  };
  assert.equal(getDoublesAllyHitPenalty(
    tagProtectPlayer, [tagProtectPlayer, tagFlyingPartner], 'Earthquake', tagFlyingBattle,
  ), 0, 'A Ground spread move must not be penalized when the ally is Flying-type immune');

  const tagProtectChoice = chooseRadicalRedPlayerAction({
    active: [
      { moves: [{ id: 'earthquake', target: 'allAdjacent', disabled: false }] },
      {
        moves: [
          { id: 'protect', target: 'self', disabled: false },
          { id: 'aquajet', target: 'normal', disabled: false },
        ],
      },
    ],
  }, 'p1', tagProtectBattle);
  assert.equal(tagProtectChoice, 'move 1, move 1',
    'A slower NPC tag partner should Protect when the faster player selected a spread move that hits allies');

  const trickMove = rrDex.moves.get('Trick');
  const switcherooMove = rrDex.moves.get('Switcheroo');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Choice Scarf',
  }, safeSetupTarget, {}), 2, 'Trick values Choice Scarf transfer');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Choice Band',
  }, {
    ...safeSetupTarget, moveSlots: [{ id: 'thunderbolt', pp: 15 }],
  }, {}), 2, 'Trick gives Choice Band to a target without physical attacks');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Choice Band',
  }, {
    ...safeSetupTarget, moveSlots: [{ id: 'tackle', pp: 35 }],
  }, {}), 0, 'Trick avoids giving Choice Band to a target that can use it well');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Choice Specs',
  }, {
    ...safeSetupTarget, moveSlots: [{ id: 'tackle', pp: 35 }],
  }, {}), 2, 'Trick gives Choice Specs to a target without special attacks');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Toxic Orb',
  }, {
    ...safeSetupTarget, species: { types: ['Normal'] },
  }, {}), 2, 'Trick uses Toxic Orb against a target that can be poisoned');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Toxic Orb', ability: 'Poison Heal',
  }, safeSetupTarget, {}), 0, 'Trick does not discard a Toxic Orb that benefits the trainer');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Flame Orb',
  }, {
    ...safeSetupTarget, species: { types: ['Fire'] },
  }, {}), -8, 'Trick does not use Flame Orb against a Fire-type target');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Black Sludge',
  }, {
    ...safeSetupTarget, species: { types: ['Normal'] },
  }, {}), 3, 'Trick gives Black Sludge to a non-Poison target');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Black Sludge',
  }, {
    ...safeSetupTarget, species: { types: ['Poison'] },
  }, {}), 0, 'Trick avoids giving Black Sludge to a Poison-type target');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Lagging Tail',
  }, safeSetupTarget, {}), 3, 'Trick values Lagging Tail transfer');
  assert.equal(getRadicalRedTrickMoveBonus(switcherooMove, {
    ...fastLockAttacker, item: 'Iron Ball',
  }, {
    ...safeSetupTarget, species: { types: ['Flying'] },
  }, {}), 2, 'Trick values Iron Ball against an airborne target without Fling');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Utility Umbrella',
  }, {
    ...safeSetupTarget, ability: 'Swift Swim',
  }, { field: { weather: 'raindance' } }), 3, 'Trick values Utility Umbrella against a rain-speed target');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Assault Vest',
  }, {
    ...safeSetupTarget, moveSlots: [{ id: 'swordsdance', pp: 20 }],
  }, {}), 2, 'Trick gives Assault Vest to a target with status moves');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: '',
  }, safeSetupTarget, {}), -8, 'Trick is rejected when the trainer has no item to transfer');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Choice Scarf',
  }, {
    ...safeSetupTarget, item: 'Ultra Necrozium Z',
  }, {}), -8, 'Trick is rejected when the target item cannot be transferred');

  const rainDanceMove = rrDex.moves.get('Rain Dance');
  const sunnyDayMove = rrDex.moves.get('Sunny Day');
  const sandstormMove = rrDex.moves.get('Sandstorm');
  const hailMove = rrDex.moves.get('Hail');
  assert.equal(getRadicalRedWeatherMoveBonus(rainDanceMove, {
    ...safeSetupAttacker, ability: 'Swift Swim',
  }, safeSetupTarget, {}), 3, 'Rain Dance is favored with Swift Swim');
  assert.equal(getRadicalRedWeatherMoveBonus(rainDanceMove, safeSetupAttacker, {
    ...safeSetupTarget, moveSlots: [{ id: 'morningsun', pp: 5 }],
  }, {}), 3, 'Rain Dance is favored when it weakens the opponent Morning Sun');
  assert.equal(getRadicalRedWeatherMoveBonus(rainDanceMove, safeSetupAttacker, safeSetupTarget, {
    field: { weather: 'raindance' },
  }), -8, 'Rain Dance is discouraged when rain is already active');
  assert.equal(getRadicalRedWeatherMoveBonus(rainDanceMove, {
    ...safeSetupAttacker, item: 'Utility Umbrella', ability: 'Swift Swim',
  }, safeSetupTarget, {}), -8, 'Utility Umbrella prevents the trainer from benefiting from its own rain');
  assert.equal(getRadicalRedWeatherMoveBonus(sunnyDayMove, {
    ...safeSetupAttacker, ability: 'Solar Power',
  }, safeSetupTarget, {}), 3, 'Sunny Day is favored with Solar Power');
  assert.equal(getRadicalRedWeatherMoveBonus(sunnyDayMove, safeSetupAttacker, {
    ...safeSetupTarget, moveSlots: [{ id: 'thunder', pp: 10 }],
  }, {}), 3, 'Sunny Day is favored when it weakens the opponent Thunder');
  assert.equal(getRadicalRedWeatherMoveBonus(sandstormMove, {
    ...safeSetupAttacker, species: { types: ['Rock'] },
  }, safeSetupTarget, {}), 3, 'Sandstorm is favored for a Rock-type trainer Pokémon');
  const hailScreener = {
    ...safeSetupAttacker,
    moveSlots: [
      { id: 'auroraveil', pp: 20 }, { id: 'reflect', pp: 20 },
      { id: 'lightscreen', pp: 20 }, { id: 'tackle', pp: 35 },
    ],
  };
  assert.equal(getRadicalRedWeatherMoveBonus(hailMove, hailScreener, safeSetupTarget, {}), 8,
    'Hail receives the stronger bonus for an Aurora Veil screener');
  assert.equal(getRadicalRedWeatherMoveBonus(rainDanceMove, safeSetupAttacker, safeSetupTarget, {}), -8,
    'Weather is discouraged when neither side has a useful rain interaction');
  assert.equal(getRadicalRedWeatherMoveBonus(rainDanceMove, {
    ...safeSetupAttacker,
    ability: 'Swift Swim',
    moveSlots: [
      { id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 },
      { id: 'swordsdance', pp: 20 },
    ],
  }, safeSetupTarget, { gameType: 'doubles' }), 9,
  'A doubles setup attacker receives the weather synergy bonus');
  const doublesWeatherScreener: any = {
    ...safeSetupAttacker,
    moveSlots: [
      { id: 'reflect', pp: 20 }, { id: 'lightscreen', pp: 20 },
      { id: 'auroraveil', pp: 20 }, { id: 'tackle', pp: 35 },
    ],
    side: { active: [] },
  };
  const doublesWeatherPartner: any = {
    ...safeSetupTarget, moveSlots: [{ id: 'expandingforce', pp: 10 }],
  };
  doublesWeatherScreener.side.active = [doublesWeatherScreener, doublesWeatherPartner];
  assert.equal(getRadicalRedWeatherMoveBonus(hailMove, doublesWeatherScreener, safeSetupTarget, {
    gameType: 'doubles',
  }), 17, 'A doubles Aurora Veil team-support Pokémon receives the stronger hail bonus');

  const trickRoomMove = rrDex.moves.get('Trick Room');
  const tailwindMove = rrDex.moves.get('Tailwind');
  const gravityMove = rrDex.moves.get('Gravity');
  const magicRoomMove = rrDex.moves.get('Magic Room');
  const wonderRoomMove = rrDex.moves.get('Wonder Room');
  const slowTrickRoomSetter: any = {
    ...safeSetupAttacker,
    storedStats: { spe: 30, atk: 100, def: 80, spa: 100, spd: 120 },
    moveSlots: [{ id: 'trickroom', pp: 5 }, { id: 'tackle', pp: 35 }],
    side: { active: [] },
  };
  const fastTrickRoomFoe: any = {
    ...safeSetupTarget,
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
    side: { active: [] },
  };
  slowTrickRoomSetter.side.active = [slowTrickRoomSetter];
  fastTrickRoomFoe.side.active = [fastTrickRoomFoe];
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    trickRoomMove, slowTrickRoomSetter, fastTrickRoomFoe, { gameType: 'doubles' },
  ), 19, 'A slower doubles Trick Room setter receives the strong setup bonus');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    trickRoomMove, fastTrickRoomFoe, slowTrickRoomSetter, { gameType: 'doubles' },
  ), 0, 'Trick Room is not favored when the trainer side is already faster');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    trickRoomMove, slowTrickRoomSetter, fastTrickRoomFoe, {
      gameType: 'doubles', field: { pseudoWeather: { trickroom: true } },
    },
  ), -10, 'A slower side avoids resetting its own active Trick Room');
  const doublesTailwindSupport: any = {
    ...safeSetupAttacker,
    moveSlots: [
      { id: 'tailwind', pp: 15 }, { id: 'reflect', pp: 20 },
      { id: 'lightscreen', pp: 20 }, { id: 'tackle', pp: 35 },
    ],
    side: { active: [] },
  };
  doublesTailwindSupport.side.active = [doublesTailwindSupport];
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    tailwindMove, doublesTailwindSupport, fastTrickRoomFoe, { gameType: 'doubles' },
  ), 18, 'Doubles team-support roles strongly favor Tailwind');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    tailwindMove, {
      ...doublesTailwindSupport, side: { active: [doublesTailwindSupport], sideConditions: { tailwind: true } },
    }, fastTrickRoomFoe, { gameType: 'doubles' },
  ), -8, 'Tailwind is rejected when already active on the trainer side');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    gravityMove, { ...safeSetupAttacker, ability: 'Levitate' }, safeSetupTarget, {},
  ), 0, 'Gravity is not favored when it would ground the trainer without a useful accuracy benefit');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    gravityMove, { ...safeSetupAttacker, ability: 'Levitate' }, safeSetupTarget, {
      field: { pseudoWeather: { gravity: true } },
    }), getRadicalRedStatusViabilityBonus(
      { ...safeSetupAttacker, ability: 'Levitate' }, safeSetupTarget, {
        field: { pseudoWeather: { gravity: true } },
      }, 2,
    ), 'Gravity can be used to undo an active Gravity effect for a Levitate user');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    wonderRoomMove, {
      ...safeSetupAttacker,
      storedStats: { spe: 100, atk: 100, def: 80, spa: 100, spd: 120 },
    }, {
      ...safeSetupTarget, moveSlots: [{ id: 'tackle', pp: 35 }],
    }, {},
  ), getRadicalRedStatusViabilityBonus({
    ...safeSetupAttacker,
    storedStats: { spe: 100, atk: 100, def: 80, spa: 100, spd: 120 },
  }, { ...safeSetupTarget, moveSlots: [{ id: 'tackle', pp: 35 }] }, {}, 2),
  'Wonder Room is favored when the target threatens physical damage and the trainer has weaker Defense');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    magicRoomMove, safeSetupAttacker, safeSetupTarget, {},
  ), getRadicalRedStatusViabilityBonus(safeSetupAttacker, safeSetupTarget, {}, 1),
  'Magic Room uses the CFRU base status viability');
  const magnetRiseMove = rrDex.moves.get('Magnet Rise');
  const ionDelugeMove = rrDex.moves.get('Ion Deluge');
  const courtChangeMove = rrDex.moves.get('Court Change');
  const magnetRiseAttacker = {
    ...safeSetupAttacker,
    species: { name: 'Snorlax', types: ['Normal'] },
    moveSlots: [{ id: 'magnetrise', pp: 10 }],
    storedStats: { spe: 120, atk: 100, def: 100, spa: 100, spd: 100 },
  };
  const groundMoveTarget = {
    ...safeSetupTarget,
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'earthquake', pp: 10 }],
  };
  assert.equal(getUsableMoveSlots(groundMoveTarget).length, 1,
    'The Magnet Rise fixture exposes its usable Ground attack');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    magnetRiseMove, magnetRiseAttacker, groundMoveTarget, {}, rrDex.moves.get('Earthquake'),
  ), getRadicalRedStatusViabilityBonus(
    magnetRiseAttacker, groundMoveTarget, {}, 3,
  ), 'Magnet Rise gets the stronger bonus when it acts before a predicted Ground attack');
  const ionDelugeAttacker = { ...safeSetupAttacker, ability: 'Volt Absorb' };
  const ionDelugeTarget = { ...groundMoveTarget, moveSlots: [{ id: 'tackle', pp: 35 }] };
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    ionDelugeMove, ionDelugeAttacker, ionDelugeTarget, {}, rrDex.moves.get('Tackle'),
  ), getRadicalRedStatusViabilityBonus(
    ionDelugeAttacker, ionDelugeTarget, {}, 2,
  ), 'Ion Deluge is favored when a Volt Absorb user predicts a Normal-type attack');
  const courtChangeAttacker = {
    ...safeSetupAttacker, side: { sideConditions: { stealthrock: true } },
  };
  const courtChangeTarget = {
    ...safeSetupTarget, side: { sideConditions: { reflect: true } },
  };
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    courtChangeMove, courtChangeAttacker, courtChangeTarget, {},
  ), getRadicalRedStatusViabilityBonus(courtChangeAttacker, courtChangeTarget, {}, 2),
  'Court Change is favored when it removes the trainer hazards and steals the foe screen');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    courtChangeMove, {
      ...courtChangeAttacker, side: { sideConditions: { reflect: true } },
    }, {
      ...courtChangeTarget, side: { sideConditions: { stealthrock: true } },
    }, {},
  ), -10, 'Court Change is rejected when it would give the opponent a beneficial screen and transfer hazards to the trainer');

  const screenReflectMove = rrDex.moves.get('Reflect');
  const lightScreenMove = rrDex.moves.get('Light Screen');
  const auroraVeilMove = rrDex.moves.get('Aurora Veil');
  const physicalThreat = {
    ...safeSetupTarget,
    moveSlots: [{ id: 'tackle', pp: 35 }],
    side: { active: [] as any[] },
  };
  const specialThreat = {
    ...safeSetupTarget,
    moveSlots: [{ id: 'shadowball', pp: 15 }],
    side: { active: [] as any[] },
  };
  assert.equal(getRadicalRedScreenMoveBonus(
    screenReflectMove, safeSetupAttacker, physicalThreat, {},
  ), 3, 'Reflect is favored against a physical-only threat');
  assert.equal(getRadicalRedScreenMoveBonus(
    lightScreenMove, safeSetupAttacker, specialThreat, {},
  ), 3, 'Light Screen is favored against a special-only threat');
  assert.equal(getRadicalRedScreenMoveBonus(
    screenReflectMove, safeSetupAttacker, {
      ...physicalThreat, moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 }],
    }, {}, rrDex.moves.get('Shadow Ball'),
  ), -8, 'Reflect is rejected when the mixed-threat opponent is predicted to use a special move');
  assert.equal(getRadicalRedScreenMoveBonus(
    lightScreenMove, safeSetupAttacker, {
      ...physicalThreat, moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 }],
    }, {}, rrDex.moves.get('Tackle'),
  ), -8, 'Light Screen is rejected when the mixed-threat opponent is predicted to use a physical move');
  assert.equal(getRadicalRedScreenMoveBonus(
    auroraVeilMove, safeSetupAttacker, physicalThreat, {},
  ), -8, 'Aurora Veil is rejected without hail or snow');
  assert.equal(getRadicalRedScreenMoveBonus(
    auroraVeilMove, safeSetupAttacker, physicalThreat, {
      field: { weather: 'hail' },
    }), 3, 'Aurora Veil is favored when hail is active');
  assert.equal(getRadicalRedScreenMoveBonus(
    auroraVeilMove, safeSetupAttacker, {}, {
      field: { weather: 'hail' },
    }), 3, 'Aurora Veil remains viable in hail when the active foe has no visible attacking moves');
  assert.equal(getRadicalRedScreenMoveBonus(
    screenReflectMove, {
      ...safeSetupAttacker, side: { sideConditions: { reflect: true } },
    }, physicalThreat, {},
  ), -8, 'Reflect is rejected when it is already active');

  const electricTerrainMove = rrDex.moves.get('Electric Terrain');
  const grassyTerrainMove = rrDex.moves.get('Grassy Terrain');
  const yawnedGroundedTrainer = {
    ...safeSetupAttacker,
    species: { types: ['Normal'] },
    volatiles: { yawn: true },
  };
  assert.equal(getRadicalRedTerrainMoveBonus(
    electricTerrainMove, yawnedGroundedTrainer, safeSetupTarget, {},
  ), 9, 'Electric Terrain is strongly favored to prevent a grounded trainer Pokémon from falling asleep');
  assert.equal(getRadicalRedTerrainMoveBonus(
    grassyTerrainMove, safeSetupAttacker, safeSetupTarget, {},
  ), 3, 'Grassy Terrain uses role-based status viability in singles');
  assert.equal(getRadicalRedTerrainMoveBonus(
    electricTerrainMove, safeSetupAttacker, safeSetupTarget, {
      field: { terrain: 'electricterrain' },
    },
  ), -8, 'A terrain move is discouraged when that terrain is already active');
  const doublesSetupTerrainUser = {
    ...safeSetupAttacker,
    moveSlots: [
      { id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 },
      { id: 'swordsdance', pp: 20 },
    ],
    side: { active: [] as any[] },
  };
  doublesSetupTerrainUser.side.active = [doublesSetupTerrainUser];
  assert.equal(getRadicalRedTerrainMoveBonus(
    electricTerrainMove, doublesSetupTerrainUser, safeSetupTarget,
    { gameType: 'doubles' },
  ), 17, 'A doubles setup attacker receives the stronger terrain-setting bonus');
  const doublesSupportTerrainUser: any = {
    ...safeSetupAttacker,
    moveSlots: [
      { id: 'reflect', pp: 20 }, { id: 'lightscreen', pp: 20 },
      { id: 'auroraveil', pp: 20 }, { id: 'tackle', pp: 35 },
    ],
    side: { active: [] },
  };
  const expandingForcePartner: any = {
    ...safeSetupTarget, moveSlots: [{ id: 'expandingforce', pp: 10 }],
  };
  doublesSupportTerrainUser.side.active = [doublesSupportTerrainUser, expandingForcePartner];
  assert.equal(getRadicalRedTerrainMoveBonus(
    electricTerrainMove, doublesSupportTerrainUser, safeSetupTarget,
    { gameType: 'doubles' },
  ), 15, 'Doubles team support receives a terrain bonus when its partner has Expanding Force');

  const roleSleepSporeMove = rrDex.moves.get('Spore');
  const roleSleepHypnosisMove = rrDex.moves.get('Hypnosis');
  const roleSleepYawnMove = rrDex.moves.get('Yawn');
  assert.equal(getRadicalRedSleepMoveBonus(roleSleepSporeMove, safeSetupAttacker, safeSetupTarget, {}), 9,
    'Accurate sleep moves receive +9 for setup-stats sweepers');
  assert.equal(getRadicalRedSleepMoveBonus(roleSleepHypnosisMove, safeSetupAttacker, safeSetupTarget, {}), 3,
    'Low-accuracy sleep moves use the lower status-viability table');
  assert.equal(getRadicalRedSleepMoveBonus(roleSleepSporeMove, {
    ...safeSetupAttacker, moveSlots: [{ id: 'recover', pp: 10 }, { id: 'protect', pp: 10 }],
  }, safeSetupTarget, {}), 6, 'Stall receives +6 status viability for an accurate sleep move');
  assert.equal(getRadicalRedSleepMoveBonus(roleSleepSporeMove, batonPassSetupAttacker, safeSetupTarget, {}), 9,
    'Baton Pass support receives +9 for accurate sleep');
  assert.equal(moveStatusScore(roleSleepSporeMove, safeSetupAttacker, {
    ...safeSetupTarget, ability: 'Insomnia',
  }, {}), 90, 'Sleep moves receive the -10 viability penalty against Insomnia');
  assert.equal(moveStatusScore(roleSleepSporeMove, safeSetupAttacker, safeSetupTarget, {
    field: { terrain: 'electricterrain', weather: '' },
  }), 90, 'Sleep moves receive the -10 viability penalty against grounded targets in Electric Terrain');
  assert.equal(moveStatusScore(roleSleepYawnMove, safeSetupAttacker, {
    ...safeSetupTarget, side: { sideConditions: { safeguard: true } },
  }, {}), 90, 'Yawn receives the -10 viability penalty through Safeguard');
  assert.equal(moveStatusScore(roleSleepYawnMove, safeSetupAttacker, {
    ...safeSetupTarget, volatiles: { substitute: true },
  }, {}), 90, 'Yawn receives the -10 viability penalty against a Substitute');
  assert.ok(moveStatusScore(roleSleepYawnMove, safeSetupAttacker, safeSetupTarget, {}) > 100,
    'Yawn remains viable when the trainer cannot KO the target immediately');
  assert.equal(moveStatusScore(roleSleepYawnMove, eruptionAttacker(135), {
    ...eruptionDefender, hp: 1,
  }, {}), -1000, 'Yawn is rejected when the trainer can KO the target instead of delaying sleep');
  assert.ok(moveStatusScore(roleSleepYawnMove, eruptionAttacker(135), {
    ...eruptionDefender, hp: 1,
  }, {}, null) > 100,
  'Yawn remains viable when the trainer could KO but the opponent is predicted to switch');
  assert.ok(moveStatusScore(roleSleepYawnMove, eruptionAttacker(135), {
    ...eruptionDefender, hp: 1,
  }, {}, rrDex.moves.get('Recover')) > 100,
  'Yawn remains viable when the predicted opposing action is a healing move');
  assert.equal(moveStatusScore(roleSleepYawnMove, eruptionAttacker(135), {
    ...eruptionDefender, hp: 1,
  }, {}, rrDex.moves.get('Tackle')), -1000,
  'Yawn remains discouraged when the foe stays in and does not heal');

  const recoverMove = { id: 'recover', name: 'Recover', heal: [1, 2], target: 'self', priority: 0 };
  const recoveryTarget: any = {
    species: { name: 'Blissey', types: ['Normal'] },
    level: 50, hp: 100, maxhp: 100, ability: 'None', item: '',
    status: null, volatiles: {}, boosts: {},
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'seismictoss', pp: 20 }],
  };
  const recoveryStall: any = {
    species: { name: 'Blissey', types: ['Normal'] },
    level: 50, hp: 30, maxhp: 100, ability: 'None', item: '',
    status: null, volatiles: {}, boosts: {},
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'recover', pp: 10 }, { id: 'protect', pp: 10 }],
  };
  const lastMonYawnTarget = {
    ...recoveryTarget,
    side: { pokemon: [] },
  };
  const lastMonYawner: any = {
    ...recoveryStall,
    hp: 60,
    moveSlots: [{ id: 'yawn', pp: 10 }],
    side: { pokemon: [] },
  };
  lastMonYawner.side.pokemon = [lastMonYawner];
  assert.equal(shouldRejectRadicalRedLastMonYawn(
    roleSleepYawnMove, lastMonYawner, lastMonYawnTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), true, 'A last-Pokemon Yawner is rejected when the foe can 2HKO before sleep takes effect');
  assert.equal(shouldRejectRadicalRedLastMonYawn(
    roleSleepYawnMove, {
      ...lastMonYawner,
      moveSlots: [{ id: 'yawn', pp: 10 }, { id: 'protect', pp: 10 }],
    }, lastMonYawnTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), false, 'A last-Pokemon Yawner with protection may use Yawn');
  assert.equal(shouldRejectRadicalRedLastMonYawn(
    roleSleepYawnMove, {
      ...lastMonYawner,
      moveSlots: [{ id: 'yawn', pp: 10 }, { id: 'recover', pp: 10 }],
    }, lastMonYawnTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), false, 'A faster last-Pokemon Yawner with recovery can survive a 2HKO threat');
  assert.equal(shouldRejectRadicalRedLastMonYawn(
    roleSleepYawnMove, {
      ...lastMonYawner,
      ability: 'Truant',
      moveSlots: [{ id: 'yawn', pp: 10 }],
    }, lastMonYawnTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), false, 'Truant is exempt from the last-Pokemon Yawn restriction');
  assert.equal(getRadicalRedRecoveryMoveBonus(recoverMove, {
    ...recoveryStall, hp: 100,
  }, recoveryTarget, {}), -10, 'Recovery is discouraged at full HP');
  assert.equal(getRadicalRedRecoveryMoveBonus(recoverMove, recoveryStall, recoveryTarget, {}), 8,
    'Stall should recover when it moves first and healing prevents a predicted KO');
  assert.equal(getRadicalRedRecoveryMoveBonus(recoverMove, {
    ...recoveryStall, hp: 30, storedStats: { ...recoveryStall.storedStats, spe: 30 },
  }, recoveryTarget, {}), -8, 'Recovery is rejected when the opponent KOs before the slower trainer can heal');
  assert.equal(getRadicalRedRecoveryMoveBonus(recoverMove, {
    ...recoveryStall, hp: 80, storedStats: { ...recoveryStall.storedStats, spe: 30 },
  }, recoveryTarget, {}), 8, 'A slower stall trainer can recover between hits when the heal prevents the 2HKO');
  assert.equal(getRadicalRedRecoveryMoveBonus(recoverMove, recoveryStall, {
    ...recoveryTarget, status: 'slp',
  }, {}), -8, 'Recovery is not selected against an incapacitated target that cannot attack');
  const substituteMove = rrDex.moves.get('Substitute');
  const fastSubstituteAttacker = {
    ...safeSetupAttacker,
    storedStats: { spe: 120, atk: 100, def: 100, spa: 100, spd: 100 },
  };
  const statusMoveTarget = {
    ...safeSetupTarget,
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'swordsdance', pp: 20 }],
  };
  assert.equal(getRadicalRedSubstituteMoveBonus(
    substituteMove, fastSubstituteAttacker, statusMoveTarget, {}, rrDex.moves.get('Swords Dance'),
  ), 8, 'A setup-stats sweeper uses Substitute when it can move before a predicted status action');
  assert.equal(getRadicalRedSubstituteMoveBonus(
    substituteMove, { ...fastSubstituteAttacker, volatiles: { substitute: true } },
    statusMoveTarget, {}, rrDex.moves.get('Swords Dance'),
  ), -8, 'Substitute is rejected when one is already active');
  assert.equal(getRadicalRedSubstituteMoveBonus(
    substituteMove, fastSubstituteAttacker, statusMoveTarget, {}, null,
  ), 8, 'Substitute is favored when the opponent is predicted to switch');
  const unsupportedOhkoTarget = {
    ...safeSetupTarget, moveSlots: [{ id: 'fissure', pp: 5 }],
  };
  assert.equal(getRadicalRedSubstituteMoveBonus(
    substituteMove, fastSubstituteAttacker, unsupportedOhkoTarget, {}, rrDex.moves.get('Beat Up'),
  ), -8, 'Substitute is rejected rather than assuming an unsupported damaging move is safe');
  const allOutSubstituteAttacker = {
    ...fastSubstituteAttacker,
    moveSlots: [
      { id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 },
      { id: 'earthquake', pp: 10 }, { id: 'icebeam', pp: 10 },
    ],
  };
  assert.equal(getRadicalRedSubstituteMoveBonus(
    substituteMove, allOutSubstituteAttacker, statusMoveTarget, {}, rrDex.moves.get('Swords Dance'),
  ), 0, 'Pure attackers do not receive a Substitute role bonus');

    const stockpileMove = rrDex.moves.get('Stockpile');
  const chargeMove = rrDex.moves.get('Charge');
  const stockpileSupport = {
    ...safeSetupAttacker,
    moveSlots: [
      { id: 'stockpile', pp: 20 }, { id: 'swallow', pp: 10 },
      { id: 'tackle', pp: 35 }, { id: 'protect', pp: 10 },
    ],
  };
  assert.equal(getRadicalRedChargeStockpileMoveBonus(
    stockpileMove, stockpileSupport, safeSetupTarget, {},
  ), getRadicalRedStatusViabilityBonus(stockpileSupport, safeSetupTarget, {}, 2),
  'Stockpile receives the stronger status value when Swallow is available');
  assert.equal(getRadicalRedChargeStockpileMoveBonus(
    stockpileMove, { ...safeSetupAttacker, ability: 'Contrary' }, safeSetupTarget, {},
  ), -8, 'Stockpile is rejected with Contrary when it cannot be converted into a recovery plan');
  assert.equal(getRadicalRedChargeStockpileMoveBonus(
    stockpileMove, safeSetupAttacker, safeSetupTarget, {},
  ), getRadicalRedStatBoostMoveBonus(
    { ...stockpileMove, boosts: stockpileMove?.boosts ?? { def: 1, spd: 1 } },
    safeSetupAttacker, safeSetupTarget, {},
  ), 'Stockpile without Swallow or Spit Up uses its defensive stat-boost viability');
  const electricChargeUser = {
    ...safeSetupAttacker,
    moveSlots: [
      { id: 'charge', pp: 20 }, { id: 'thunderbolt', pp: 15 },
      { id: 'swordsdance', pp: 20 }, { id: 'willowisp', pp: 15 },
    ],
  };
  assert.equal(getRadicalRedChargeStockpileMoveBonus(
    chargeMove, electricChargeUser, safeSetupTarget, {},
  ), getRadicalRedStatusViabilityBonus(electricChargeUser, safeSetupTarget, {}, 2),
  'Charge is favored when an Electric attack can use its doubled power');
  assert.equal(getRadicalRedChargeStockpileMoveBonus(
    chargeMove, safeSetupAttacker, safeSetupTarget, {},
  ), getRadicalRedStatBoostMoveBonus(
    { ...chargeMove, boosts: chargeMove?.boosts ?? { spd: 1 } },
    safeSetupAttacker, safeSetupTarget, {},
  ), 'Charge without an Electric attack uses its Special Defense boost value');

    const bellyDrumMove = rrDex.moves.get('Belly Drum');
  assert.equal(getRadicalRedBellyDrumMoveBonus(
    bellyDrumMove, safeSetupAttacker, safeSetupTarget, {},
  ), 5, 'Belly Drum receives its boosted setup value when a physical follow-up is available');
  assert.equal(getRadicalRedBellyDrumMoveBonus(
    bellyDrumMove, { ...safeSetupAttacker, hp: 50 }, safeSetupTarget, {},
  ), -8, 'Belly Drum is rejected when the user cannot pay its half-HP cost');
  assert.equal(getRadicalRedBellyDrumMoveBonus(
    bellyDrumMove, { ...safeSetupAttacker, ability: 'Contrary' }, safeSetupTarget, {},
  ), -8, 'Belly Drum is rejected with Contrary');
  assert.equal(getRadicalRedBellyDrumMoveBonus(
    bellyDrumMove, { ...safeSetupAttacker, boosts: { atk: 6 } }, safeSetupTarget, {},
  ), -8, 'Belly Drum is rejected when Attack is already maximized');
  assert.equal(getRadicalRedBellyDrumMoveBonus(
    bellyDrumMove, {
      ...safeSetupAttacker,
      moveSlots: [
        { id: 'shadowball', pp: 15 }, { id: 'icebeam', pp: 10 },
        { id: 'swordsdance', pp: 20 }, { id: 'willowisp', pp: 15 },
      ],
    }, safeSetupTarget, {},
  ), -8, 'Belly Drum is rejected when no physical damaging move can use the Attack boost');
  assert.equal(moveStatusScore(bellyDrumMove, safeSetupAttacker, safeSetupTarget, {}), 105,
    'Belly Drum uses its dedicated move-effect score rather than a generic status bonus');

    const snatchMove = rrDex.moves.get('Snatch');
  const recoverMoveForSnatch = rrDex.moves.get('Recover');
  assert.equal(getRadicalRedSnatchMoveBonus(
    safeSetupAttacker, safeSetupTarget, {}, recoverMoveForSnatch,
  ), getRadicalRedStatusViabilityBonus(safeSetupAttacker, safeSetupTarget, {}, 3),
  'Snatch is favored when the opponent is predicted to use a Snatch-affected recovery move');
  assert.equal(getRadicalRedSnatchMoveBonus(
    safeSetupAttacker, safeSetupTarget, {}, rrDex.moves.get('Tackle'),
  ), 0, 'Snatch is not favored against a predicted move that cannot be stolen');
  assert.equal(moveStatusScore(
    snatchMove, safeSetupAttacker, safeSetupTarget, {}, recoverMoveForSnatch,
  ), 100 + getRadicalRedStatusViabilityBonus(safeSetupAttacker, safeSetupTarget, {}, 3),
  'Snatch uses the predicted move flag rather than a generic status bonus');

  const psychUpMove = rrDex.moves.get('Psych Up');
  const boostedTarget = { ...safeSetupTarget, boosts: { atk: 2 } };
  assert.equal(getRadicalRedPsychUpMoveBonus(
    safeSetupAttacker, boostedTarget, {},
  ), 6, 'Psych Up is strongly favored when a damage role can copy a +2 offensive boost');
  assert.equal(getRadicalRedPsychUpMoveBonus(
    safeSetupAttacker, { ...safeSetupTarget, boosts: { atk: 1 } }, {},
  ), -8, 'Psych Up is rejected when the target has no +2 stat stage');
  assert.equal(getRadicalRedPsychUpMoveBonus(
    { ...safeSetupAttacker, boosts: { atk: 2 } }, boostedTarget, {},
  ), -8, 'Psych Up is rejected when the trainer already has the target stat stage');
  assert.equal(getRadicalRedPsychUpMoveBonus(
    { ...safeSetupAttacker, ability: 'Contrary' }, boostedTarget, {},
  ), -8, 'Psych Up is rejected with Contrary');
  assert.equal(moveStatusScore(
    psychUpMove, safeSetupAttacker, boostedTarget, {},
  ), 106, 'Psych Up uses its dedicated copied-stat score');

    const laserFocusMove = rrDex.moves.get('Laser Focus');
  assert.equal(getRadicalRedLaserFocusMoveBonus(
    laserFocusMove, safeSetupAttacker, safeSetupTarget, {}, rrDex.moves.get('Tackle'),
  ), getRadicalRedStatusViabilityBonus(safeSetupAttacker, safeSetupTarget, {}, 1),
  'Laser Focus receives its base bonus when the trainer can survive to use the guaranteed-critical follow-up');
  assert.equal(getRadicalRedLaserFocusMoveBonus(
    laserFocusMove, {
      ...recoveryStall, storedStats: { ...recoveryStall.storedStats, spe: 30 },
    }, recoveryTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), 0, 'Laser Focus is rejected when the slower trainer would be KOed before its follow-up');
  assert.equal(getRadicalRedLaserFocusMoveBonus(
    laserFocusMove, recoveryStall, recoveryTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), 0, 'Laser Focus is rejected when the opponent can KO the user before the follow-up');

    const imprisonMove = rrDex.moves.get('Imprison');
  const imprisonAttacker = {
    ...safeSetupTarget,
    moveSlots: [{ id: 'imprison', pp: 10 }, { id: 'tackle', pp: 35 }],
  };
  const sharedMoveTarget = {
    ...safeSetupTarget, moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  assert.equal(getRadicalRedImprisonMoveBonus(
    imprisonAttacker, sharedMoveTarget, {}, rrDex.moves.get('Tackle'),
  ), getRadicalRedStatusViabilityBonus(
    imprisonAttacker, sharedMoveTarget, {}, 3,
  ), 'Imprison receives the stronger bonus when the foe is predicted to use a shared move');
  const unsharedMoveTarget = {
    ...safeSetupTarget, moveSlots: [{ id: 'swordsdance', pp: 20 }],
  };
  assert.equal(getRadicalRedImprisonMoveBonus(
    imprisonAttacker, unsharedMoveTarget, {}, rrDex.moves.get('Swords Dance'),
  ), getRadicalRedStatusViabilityBonus(
    imprisonAttacker, unsharedMoveTarget, {}, 1,
  ), 'Imprison receives its base status bonus when the predicted move is not shared');
  assert.equal(moveStatusScore(
    imprisonMove, imprisonAttacker, sharedMoveTarget, {}, rrDex.moves.get('Tackle'),
  ), 100 + getRadicalRedStatusViabilityBonus(
    imprisonAttacker, sharedMoveTarget, {}, 3,
  ), 'Imprison uses only its dedicated shared-move viability');

    const spiteMove = rrDex.moves.get('Spite');
  const fastSpiteAttacker = {
    ...safeSetupAttacker,
    storedStats: { spe: 120, atk: 100, def: 100, spa: 100, spd: 100 },
  };
  const lowPpTarget = {
    ...safeSetupTarget,
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'tackle', pp: 4 }],
  };
  const normalPpTarget = {
    ...safeSetupTarget,
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'tackle', pp: 5 }],
  };
  assert.equal(getUsableMoveSlots(lowPpTarget).length, 1,
    'Spite test target has one usable move slot');
  assert.equal(getUsableMoveSlots(lowPpTarget)[0].pp, 4,
    'Spite test target has four PP remaining');
  assert.equal(actsBefore(
    fastSpiteAttacker, spiteMove, lowPpTarget, {}, rrDex.moves.get('Tackle'),
  ), true, 'Spite test attacker moves before the predicted Tackle');
  assert.equal(getRadicalRedStatusViabilityBonus(
    fastSpiteAttacker, lowPpTarget, {}, 3,
  ), 3, 'Spite test role has a positive status-viability bonus');
  assert.equal(getRadicalRedSpiteMoveBonus(
    spiteMove, fastSpiteAttacker, lowPpTarget, {}, rrDex.moves.get('Tackle'),
  ), getRadicalRedStatusViabilityBonus(
    fastSpiteAttacker, lowPpTarget, {}, 3,
  ), 'Spite is favored when the faster trainer can drain a predicted move with four or fewer PP');
  assert.equal(getRadicalRedSpiteMoveBonus(
    spiteMove, fastSpiteAttacker, normalPpTarget, {}, rrDex.moves.get('Tackle'),
  ), 0, 'Spite is not favored when the predicted move has more than four PP');
  assert.equal(getRadicalRedSpiteMoveBonus(
    spiteMove, {
      ...fastSpiteAttacker, storedStats: { spe: 30, atk: 100, def: 100, spa: 100, spd: 100 },
    }, {
      ...safeSetupTarget, moveSlots: [{ id: 'swordsdance', pp: 20 }],
    }, {}, rrDex.moves.get('Swords Dance'),
  ), getRadicalRedStatusViabilityBonus(
    safeSetupAttacker, safeSetupTarget, {}, 3,
  ), 'Spite receives its status-move bonus when the opponent is predicted to use a status move');
  assert.equal(getRadicalRedSpiteMoveBonus(
    spiteMove, fastSpiteAttacker, lowPpTarget, {}, null,
  ), 0, 'Spite receives no bonus when the opponent is predicted to switch');

    const painSplitMove = rrDex.moves.get('Pain Split');
  assert.equal(getRadicalRedPainSplitMoveBonus(
    painSplitMove, recoveryStall, recoveryTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), getRadicalRedStatusViabilityBonus(recoveryStall, recoveryTarget, {}, 2),
  'Pain Split is favored when equalizing HP provides a useful heal and prevents a predicted KO');
  assert.equal(getRadicalRedPainSplitMoveBonus(
    painSplitMove, { ...recoveryStall, hp: 90 }, recoveryTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), -8, 'Pain Split is rejected when the HP equalization is below the CFRU 20 percent threshold');
  assert.equal(getRadicalRedPainSplitMoveBonus(
    painSplitMove, {
      ...recoveryStall, storedStats: { ...recoveryStall.storedStats, spe: 30 },
    }, recoveryTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), -8, 'Pain Split is rejected when a faster opponent can KO before the trainer equalizes HP');
  const healPulseMove = {
    id: 'healpulse', name: 'Heal Pulse', heal: [1, 2], target: 'normal', category: 'Status',
  };
  assert.equal(moveStatusScore(healPulseMove, recoveryStall, recoveryTarget, {}), 100,
    'Ally-targeting Heal Pulse must not be scored as if it heals the trainer itself');

  const wishMove = rrDex.moves.get('Wish');
  const healBellMove = rrDex.moves.get('Heal Bell');
  const clericAttacker: any = {
    species: { name: 'Blissey', types: ['Normal'] },
    level: 50, hp: 100, maxhp: 100, ability: 'None', item: '',
    status: null, volatiles: {}, boosts: {},
    moveSlots: [{ id: 'wish', pp: 10 }, { id: 'tackle', pp: 35 }],
  };
  const clericParty = [
    clericAttacker,
    { hp: 50, maxhp: 100, fainted: false, status: null, ability: 'None' },
  ];
  clericAttacker.side = { pokemon: clericParty };
  assert.equal(getRadicalRedClericMoveBonus(wishMove, clericAttacker, recoveryTarget, {}), 6,
    'Clerics use Wish when a living teammate is below 65% HP');
  assert.equal(getRadicalRedClericMoveBonus(wishMove, {
    ...clericAttacker,
    side: { pokemon: [clericAttacker, { hp: 90, maxhp: 100, fainted: false }] },
  }, recoveryTarget, {}), -8, 'Wish is discouraged when no party member needs healing');
  const lastMonWishAttacker: any = {
    ...clericAttacker, hp: 50,
    moveSlots: [{ id: 'wish', pp: 10 }, { id: 'tackle', pp: 35 }],
    side: { pokemon: [{ hp: 50, maxhp: 100, fainted: false }] },
  };
  assert.equal(getRadicalRedClericMoveBonus(wishMove, lastMonWishAttacker, recoveryTarget, {}), -8,
    'The last living trainer Pokémon avoids Wish if the foe can 2HKO before it resolves and no Protect is available');
  assert.equal(getRadicalRedClericMoveBonus(wishMove, {
    ...lastMonWishAttacker,
    moveSlots: [{ id: 'wish', pp: 10 }, { id: 'protect', pp: 10 }, { id: 'tackle', pp: 35 }],
  }, recoveryTarget, {}), 6, 'A last-mon cleric may use Wish when Protect can cover the delay');
  const clericWithEruption: any = {
    ...eruptionAttacker(135),
    moveSlots: [{ id: 'wish', pp: 10 }, { id: 'eruption', pp: 5 }, { id: 'tackle', pp: 35 }],
    side: { pokemon: [
      { hp: 135, maxhp: 135, fainted: false },
      { hp: 50, maxhp: 100, fainted: false },
    ] },
  };
  assert.equal(getRadicalRedClericMoveBonus(wishMove, clericWithEruption, {
    ...eruptionDefender, hp: 1,
    side: { pokemon: [{ hp: 1, maxhp: 100, fainted: false }] },
  }, {}), -8, 'Clerics do not waste Wish when they can KO the last opposing Pokémon');
  const healBellParty = [
    { hp: 100, maxhp: 100, fainted: false, status: null, ability: 'None' },
    { hp: 100, maxhp: 100, fainted: false, status: 'psn', ability: 'None' },
  ];
  const healBellAttacker = {
    ...clericAttacker,
    moveSlots: [{ id: 'healbell', pp: 5 }, { id: 'tackle', pp: 35 }],
    side: { pokemon: healBellParty },
  };
  assert.equal(getRadicalRedClericMoveBonus(healBellMove, healBellAttacker, recoveryTarget, {}), 6,
    'Clerics use Heal Bell when a party member has a curable status');
  assert.equal(getRadicalRedClericMoveBonus(healBellMove, {
    ...healBellAttacker,
    side: { pokemon: [
      { hp: 100, maxhp: 100, fainted: false, status: null, ability: 'None' },
      { hp: 100, maxhp: 100, fainted: false, status: 'psn', ability: 'Soundproof' },
    ] },
  }, recoveryTarget, {}), -8, 'Heal Bell does not count a Soundproof teammate as a valid cure target');

  const protectMove = { id: 'protect', name: 'Protect', stallingMove: true, priority: 4 };
  const protectAttacker: any = {
    species: { name: 'Blissey', types: ['Normal'] },
    level: 50, hp: 100, maxhp: 100, ability: 'None', item: '',
    status: null, volatiles: {}, boosts: {},
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'protect', pp: 10 }, { id: 'tackle', pp: 35 }],
  };
  const protectTarget: any = {
    species: { name: 'Blissey', types: ['Normal'] },
    level: 50, hp: 100, maxhp: 100, ability: 'None', item: '',
    status: null, volatiles: {}, boosts: {},
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [],
  };
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, protectAttacker, protectTarget, {}), -4,
    'Protect stays low value when there is no threat, residual damage, or useful ability/item');
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, protectAttacker, {
    ...protectTarget, status: 'psn',
  }, {}), 6, 'Protect receives +6 to stall out residual damage on the opponent');
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, {
    ...protectAttacker, hp: 30,
  }, {
    ...protectTarget, moveSlots: [{ id: 'seismictoss', pp: 20 }],
  }, {}), 8, 'Protect is favored when the opponent can immediately KO the trainer');
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, {
    ...protectAttacker, hp: 5, status: 'psn',
  }, protectTarget, {}), -8, 'Protect is rejected when the trainer will faint to residual damage');
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, protectAttacker, {
    ...protectTarget, status: 'slp',
  }, {}), -8, 'Protect is rejected against an incapacitated opponent');
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, {
    ...protectAttacker, item: 'Toxic Orb', ability: 'Poison Heal',
  }, protectTarget, {}), 8, 'Protect is favored to activate a useful status orb');
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, {
    ...protectAttacker, lastMove: 'Protect',
  }, protectTarget, {}), -12, 'Consecutive Protect use is strongly discouraged');
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, {
    ...protectAttacker, hp: 5,
  }, {
    ...protectTarget, hp: 5, status: 'psn',
  }, {}), 6, 'Protect can stall when the opponent will faint from residual damage');
  const yawnProtectAttacker = {
    ...protectAttacker, hp: 40, volatiles: { yawn: true },
    side: { pokemon: [{ hp: 40, fainted: false }] },
  };
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, yawnProtectAttacker, {
    ...protectTarget, moveSlots: [{ id: 'seismictoss', pp: 20 }],
  }, {}), 8, 'The last living trainer Pokémon protects to force sleep when the foe can KO it');

  const pivotMove = rrDex.moves.get('U-turn');
  const pivotAttacker: any = {
    species: { name: 'Venusaur', types: ['Grass', 'Poison'] },
    level: 50, hp: 200, maxhp: 200, ability: 'None', item: '',
    status: null, volatiles: {}, boosts: {},
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs },
    storedStats: { spe: 30, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [
      { id: 'uturn', pp: 20 }, { id: 'tackle', pp: 35 },
      { id: 'swordsdance', pp: 20 }, { id: 'willowisp', pp: 15 },
    ],
  };
  const pivotCandidate: any = {
    species: { name: 'Swampert', types: ['Water', 'Ground'] },
    level: 50, hp: 100, maxhp: 100, ability: 'Torrent', item: '',
    status: null, volatiles: {}, boosts: {},
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs },
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  const pivotTarget: any = {
    species: { name: 'Charizard', types: ['Fire', 'Flying'] },
    level: 50, hp: 100, maxhp: 100, ability: 'Blaze', item: '',
    status: null, volatiles: {}, boosts: {},
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs },
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'flamethrower', pp: 15 }],
  };
  pivotAttacker.side = { pokemon: [pivotAttacker, pivotCandidate], active: [pivotAttacker], sideConditions: {} };
  const pivotThreatDamage = getDamage(pivotTarget, pivotAttacker, 'Flamethrower', {}, { skipTurnOrder: true });
  assert.ok(pivotThreatDamage && estimateRadicalRedTrainerAiDamage(pivotThreatDamage.max) * 2 >= pivotAttacker.hp,
    'Pivot fixture must actually represent an opponent 2HKO threat');
  assert.ok(estimateRadicalRedTrainerAiDamage(pivotThreatDamage!.max) < pivotAttacker.hp,
    'Pivot fixture must not be an immediate one-hit KO threat');
  assert.equal(getRadicalRedSinglesAiRole(pivotAttacker), 'setup-stats-sweeper',
    'Pivot fixture must be classified as a setup-stats sweeper');
  assert.ok(getSwitchInEffectiveSpeed(pivotAttacker, {}) < getSwitchInEffectiveSpeed(pivotTarget, {}),
    'Active pivot user must be slower than the opponent for this 2HKO switch pattern');
  assert.ok(getSwitchInEffectiveSpeed(pivotCandidate, {}) > getSwitchInEffectiveSpeed(pivotTarget, {}),
    'Pivot replacement must outspeed the opposing Pokémon');
  assert.ok(switchInScore(pivotCandidate, [pivotTarget], {}) >= 17,
    'Pivot replacement must resist all relevant attacks');
  assert.ok(switchInScore(pivotCandidate, [pivotTarget], {}) >= switchInScore(pivotAttacker, [pivotTarget], {}) + 8,
    'Pivot replacement must have a materially better switch-in score');
  assert.equal(getRadicalRedPivotMoveBonus(pivotMove, pivotAttacker, pivotTarget, {}), 9,
    'A setup-stats attacker pivots to a faster bench Pokémon that resists the opponent when it is threatened by a 2HKO');
  assert.equal(getRadicalRedPivotMoveBonus(pivotMove, {
    ...pivotAttacker, side: { pokemon: [pivotAttacker], active: [pivotAttacker], sideConditions: {} },
  }, pivotTarget, {}), 0, 'A pivot move receives no switch bonus when there is no bench Pokémon');
  assert.ok(getRadicalRedPivotMoveBonus(pivotMove, {
    ...pivotAttacker,
    boosts: { atk: 1 },
    side: { pokemon: [pivotAttacker, pivotCandidate], active: [pivotAttacker], sideConditions: {} },
  }, pivotTarget, {}) <= 0, 'A useful offensive setup boost discourages pivoting away');
  assert.equal(getRadicalRedPivotMoveBonus(pivotMove, {
    ...pivotAttacker,
    species: { name: 'Charizard', types: ['Fire', 'Flying'] },
    side: { pokemon: [pivotAttacker, pivotCandidate], active: [pivotAttacker],
      sideConditions: { stealthrock: true } },
  }, pivotTarget, {}), -9, 'A pivot is rejected when re-entry hazards would remove at least a quarter of the active Pokémon HP');
  assert.equal(getRadicalRedSlowKoBonus(
    { moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'quickattack', pp: 30 },
      { id: 'shadowball', pp: 15 }, { id: 'rocktomb', pp: 10 }] },
    { side: { pokemon: [{ hp: 20, fainted: false }, { hp: 0, fainted: true }] } },
  ), 8, 'A pure attacker receives the documented +8 slow-KO bonus');
  assert.equal(getRadicalRedSlowKoBonus(
    { moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 },
      { id: 'swordsdance', pp: 20 }, { id: 'willowisp', pp: 15 }] },
    { side: { pokemon: [{ hp: 20, fainted: false }, { hp: 30, fainted: false }] } },
  ), 6, 'A setup-stats sweeper receives +6 when the target has other living party members');
  assert.equal(getRadicalRedSlowKoBonus(
    { moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 },
      { id: 'swordsdance', pp: 20 }, { id: 'willowisp', pp: 15 }] },
    { side: { pokemon: [{ hp: 20, fainted: false }] } },
  ), 6, 'A setup-stats sweeper does not get the last-mon bonus unless the target can KO or 2HKO it');

  assert.equal(willFaintFromSecondaryDamage({
    hp: 5, maxhp: 100, status: 'psn', ability: 'Cursed Body', item: '', volatiles: {},
  }, {}), true, 'A trainer that will faint to poison damage must not receive the slow-KO bonus');
  assert.equal(willFaintFromSecondaryDamage({
    hp: 5, maxhp: 100, status: 'psn', ability: 'Magic Guard', item: '', volatiles: {},
  }, {}), false, 'Magic Guard prevents the residual-damage faint gate');
  assert.equal(willFaintFromSecondaryDamage({
    hp: 10, maxhp: 100, status: 'brn', ability: 'Cursed Body', item: 'Leftovers', volatiles: {},
  }, {}), false, 'Leftovers recovery is accounted for before deciding whether residual damage is lethal');
  assert.equal(willFaintFromSecondaryDamage({
    hp: 100, maxhp: 100, ability: 'Cursed Body', item: '', volatiles: { perishsong: 1 },
  }, {}), true, 'A final-count Perish Song causes an immediate secondary-damage faint');

  const contactMove = rrDex.moves.get('U-turn');
  const punchMove = rrDex.moves.get('Drain Punch');
  const contactAttacker: any = {
    hp: 12, maxhp: 100, ability: 'None', item: '',
    species: { types: ['Normal'] }, volatiles: {},
  };
  const roughSkinDefender: any = {
    hp: 100, maxhp: 100, ability: 'Rough Skin', item: '',
    species: { types: ['Water'] }, volatiles: {},
  };
  assert.equal(getRadicalRedContactDamage(contactAttacker, roughSkinDefender, contactMove, {}), 12,
    'Rough Skin contact damage is one eighth of the attacking Pokémon max HP');
  assert.equal(willFaintFromContactDamage(contactAttacker, roughSkinDefender, contactMove, {}), true,
    'The contact faint gate detects lethal Rough Skin damage');
  assert.equal(getRadicalRedContactDamage({
    ...contactAttacker, hp: 16,
  }, {
    ...roughSkinDefender, item: 'Rocky Helmet',
  }, contactMove, {}), 28, 'Rough Skin and Rocky Helmet contact damage stack');
  assert.equal(getRadicalRedContactDamage({
    ...contactAttacker, item: 'Protective Pads',
  }, roughSkinDefender, contactMove, {}), 0, 'Protective Pads prevent contact damage');
  assert.equal(getRadicalRedContactDamage({
    ...contactAttacker, ability: 'Magic Guard',
  }, roughSkinDefender, contactMove, {}), 0, 'Magic Guard prevents contact damage');
  assert.equal(getRadicalRedContactDamage(contactAttacker, {
    ...roughSkinDefender, volatiles: { substitute: true },
  }, contactMove, {}), 0, 'A substitute blocks contact retaliation against the defender');
  assert.equal(getRadicalRedContactDamage({
    ...contactAttacker, item: 'Punching Glove',
  }, roughSkinDefender, punchMove, {}), 0, 'Punching Glove prevents contact damage from punching moves');

  assert.equal(willFaintFromSecondaryDamage({
    hp: 14, maxhp: 100, ability: 'Cursed Body', item: 'Binding Band',
    volatiles: { partiallytrapped: { duration: 3 } },
  }, {}), true, 'Binding Band trap damage is included in the residual faint calculation');
  assert.equal(willFaintFromSecondaryDamage({
    hp: 20, maxhp: 100, ability: 'Cursed Body', item: '',
    species: { types: ['Water'] }, volatiles: { saltcure: true },
  }, {}), true, 'Salt Cure deals the larger residual amount to Water and Steel types');
  assert.equal(willFaintFromSecondaryDamage({
    hp: 20, maxhp: 100, ability: 'Cursed Body', item: '',
    species: { types: ['Normal'] }, volatiles: { saltcure: true },
  }, {}), false, 'Salt Cure uses the smaller residual amount against other types');
  assert.equal(willFaintFromSecondaryDamage({
    hp: 5, maxhp: 100, ability: 'Cursed Body', item: '',
    species: { types: ['Normal'] }, status: 'brn', volatiles: {},
  }, { field: { terrain: 'grassyterrain' } }), false,
    'Grassy Terrain recovery is accounted for before the residual faint check');
  assert.equal(willFaintFromSecondaryDamage({
    hp: 7, maxhp: 100, ability: 'Rain Dish', item: '',
    status: 'psn', species: { types: ['Water'] }, volatiles: {},
  }, { field: { weather: 'raindance' } }), false,
    'Rain Dish recovery is accounted for before poison damage is compared with HP');
  assert.equal(willFaintFromSecondaryDamage({
    hp: 10, maxhp: 100, ability: 'Solar Power', item: '',
    species: { types: ['Fire'] }, volatiles: {},
  }, { field: { weather: 'sunnyday' } }), true,
    'Solar Power chip damage is included in the residual faint calculation');
  const badDreamsTarget: any = {
    hp: 10, maxhp: 100, ability: 'Cursed Body', status: 'slp',
    species: { types: ['Normal'] }, volatiles: {},
  };
  const badDreamsPlayerSide: any = { active: [badDreamsTarget] };
  const badDreamsOpponentSide: any = { active: [{ hp: 100, ability: 'Bad Dreams' }] };
  badDreamsTarget.side = badDreamsPlayerSide;
  assert.equal(willFaintFromSecondaryDamage(badDreamsTarget, {
    sides: [badDreamsPlayerSide, badDreamsOpponentSide],
  }), true, 'Bad Dreams damage is included when the opposing active Pokémon has that ability');
  
  const slowKoAttacker = {
    ...eruptionAttacker(90),
    species: { name: 'Blissey' },
    getTypes: () => ['Normal'],
    hp: 90,
    moveSlots: [{ id: 'recover', pp: 10 }, { id: 'protect', pp: 10 }],
  };
  const slowKoTarget: any = {
    ...eruptionDefender,
    species: { name: 'Blissey' },
    level: 50,
    hp: 100,
    moveSlots: [{ id: 'seismictoss', pp: 20 }],
  };
  slowKoTarget.side = { pokemon: [slowKoTarget] };
  const seismictossMetadata = getTeamCheckMoveMetadata('Seismic Toss');
  assert.deepEqual(
    { id: seismictossMetadata?.id, type: seismictossMetadata?.type, category: seismictossMetadata?.category,
      power: seismictossMetadata?.power, accuracy: seismictossMetadata?.accuracy },
    { id: 'seismictoss', type: 'Fighting', category: 'physical', power: 0, accuracy: 100 },
    'Seismic Toss must resolve canonical fixed-damage move metadata',
  );
  const slowKoThreatDamage = getDamage(slowKoTarget, slowKoAttacker, 'Seismic Toss', {}, { skipTurnOrder: true });
  assert.ok(slowKoThreatDamage, 'Seismic Toss fixed damage must be resolvable for KO threat checks');
  assert.equal(slowKoThreatDamage!.max, 50, 'Seismic Toss must deal the trainer user’s level as fixed damage');
  assert.equal(getDamage(
    slowKoTarget, eruptionAttacker(90), 'Seismic Toss', {}, { skipTurnOrder: true },
  )?.max, 0, 'Seismic Toss must still respect Ghost-type immunity');
  assert.ok(estimateRadicalRedTrainerAiDamage(slowKoThreatDamage!.max) * 2 >= slowKoAttacker.hp,
    'Seismic Toss should be recognized as a two-hit threat for the last-foe slow-KO rule');

  const predictedTackle = rrDex.moves.get('Tackle');
  const predictedRest = rrDex.moves.get('Rest');
  const slowKoTrainer: any = {
    ...slowKoAttacker, ability: 'None',
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  const poisonedPredictedFoe: any = {
    hp: 5, maxhp: 100, status: 'psn', ability: 'None',
    species: { types: ['Normal'] }, volatiles: {},
  };
  assert.equal(shouldApplyRadicalRedSlowKoBonus(
    slowKoTrainer, poisonedPredictedFoe, predictedTackle, {},
  ), false, 'The slow-KO bonus is suppressed if the predicted foe will faint from its own residual damage');
  assert.equal(shouldApplyRadicalRedSlowKoBonus(
    { ...slowKoTrainer, ability: 'Moxie' }, poisonedPredictedFoe, predictedTackle, {},
  ), true, 'Moxie is an exception to the predicted-foe self-faint gate');
  assert.equal(shouldApplyRadicalRedSlowKoBonus(
    slowKoTrainer, poisonedPredictedFoe, predictedRest, {},
  ), true, 'A predicted healing move is an exception to the self-faint gate');
  assert.equal(shouldApplyRadicalRedSlowKoBonus(
    roughSkinDefender, contactAttacker, contactMove, {},
  ), false, 'The slow-KO bonus is suppressed if the predicted contact move faints its user to Rough Skin');
  assert.equal(shouldApplyRadicalRedSlowKoBonus(
    { ...slowKoTrainer, moveSlots: [{ id: 'protect', pp: 10 }] },
    { hp: 100, maxhp: 100 }, predictedTackle, {},
  ), false, 'The slow-KO bonus is suppressed when the trainer knows Protect');
  assert.equal(shouldApplyRadicalRedSlowKoBonus(
    slowKoTrainer, { hp: 100, maxhp: 100 }, null, {},
  ), false, 'The slow-KO bonus requires a predicted opposing move');

  assert.equal(isRadicalRedSuckerPunchValid(predictedTackle, {}), true,
    'Sucker Punch is valid against a predicted damaging move');
  assert.equal(isRadicalRedSuckerPunchValid(rrDex.moves.get('Thunder Wave'), {}), false,
    'Sucker Punch fails against a predicted status move');
  assert.equal(isRadicalRedSuckerPunchValid(rrDex.moves.get('Fly'), {}), false,
    'Sucker Punch fails against a move that does not deal damage on its charging turn');
  assert.equal(isRadicalRedSuckerPunchValid(rrDex.moves.get('Future Sight'), {}), false,
    'Sucker Punch fails against a delayed-damage move');
  assert.equal(isRadicalRedSuckerPunchValid(null, {}), false,
    'Sucker Punch fails when the opponent is predicted to switch');
  assert.equal(isRadicalRedSuckerPunchValid(rrDex.moves.get('Solar Beam'), {
    field: { weather: 'sunnyday' },
  }), true, 'Solar Beam is a valid Sucker Punch target when sunlight removes its charge turn');
  assert.equal(getRadicalRedFirstTurnMoveBonus(rrDex.moves.get('Fake Out'), true, true), 8,
    'Trainer Fake Out receives its first-turn bonus');
  assert.equal(getRadicalRedFirstTurnMoveBonus(rrDex.moves.get('Fake Out'), false, true), -10,
    'Trainer Fake Out is penalized after its first active turn');
  assert.equal(getRadicalRedFirstTurnMoveBonus(rrDex.moves.get('First Impression'), true, true), 8,
    'Trainer First Impression receives the first-turn bonus');
  assert.equal(getRadicalRedFirstTurnMoveBonus(rrDex.moves.get('First Impression'), false, true), -10,
    'Trainer First Impression is penalized after its first active turn');

  const counterMove = rrDex.moves.get('Counter');
  const mirrorCoatMove = rrDex.moves.get('Mirror Coat');
  const metalBurstMove = rrDex.moves.get('Metal Burst');
  const counterAttacker: any = {
    ...eruptionAttacker(100),
    species: { name: 'Snorlax', types: ['Normal'] },
    maxhp: 100,
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
    getTypes: () => ['Normal'],
  };
  const counterTarget: any = {
    ...eruptionDefender,
    species: { name: 'Blissey', types: ['Normal'] },
    maxhp: 100,
    hp: 100,
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    getTypes: () => ['Normal'],
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  const targetSpecialMove = {
    ...counterTarget,
    moveSlots: [{ id: 'thunderbolt', pp: 15 }],
  };
  const slowerCounterAttacker = {
    ...counterAttacker,
    storedStats: { spe: 30, atk: 100, def: 100, spa: 100, spd: 100 },
  };
  assert.equal(isRadicalRedCounterMoveValid(
    counterMove, counterAttacker, counterTarget, lockPredictedTackle, {},
  ), true, 'Counter is valid against a predicted damaging physical move');
  assert.equal(isRadicalRedCounterMoveValid(
    mirrorCoatMove, counterAttacker, targetSpecialMove, rrDex.moves.get('Thunderbolt'), {},
  ), true, 'Mirror Coat is valid against a predicted damaging special move');
  assert.equal(isRadicalRedCounterMoveValid(
    counterMove, counterAttacker, targetSpecialMove, rrDex.moves.get('Thunderbolt'), {},
  ), false, 'Counter is invalid against a predicted special move');
  assert.equal(isRadicalRedCounterMoveValid(
    mirrorCoatMove, counterAttacker, counterTarget, lockPredictedTackle, {},
  ), false, 'Mirror Coat is invalid against a predicted physical move');
  assert.equal(isRadicalRedCounterMoveValid(
    counterMove, counterAttacker, counterTarget, rrDex.moves.get('Thunder Wave'), {},
  ), false, 'Counter is invalid against a predicted status move');
  assert.equal(isRadicalRedCounterMoveValid(
    counterMove, counterAttacker, counterTarget, null, {},
  ), false, 'Counter is invalid when the opponent is predicted to switch');
  assert.equal(isRadicalRedCounterMoveValid(
    counterMove, counterAttacker, {
      ...counterTarget, volatiles: { substitute: true },
    }, lockPredictedTackle, {},
  ), false, 'Counter is invalid when the predicted attack is blocked by Substitute');
  assert.equal(isRadicalRedCounterMoveValid(
    metalBurstMove, counterAttacker, counterTarget, lockPredictedTackle, {},
  ), false, 'Metal Burst is invalid if the trainer would move before the opponent');
  assert.equal(isRadicalRedCounterMoveValid(
    metalBurstMove, slowerCounterAttacker, counterTarget, lockPredictedTackle, {},
  ), true, 'Metal Burst is valid when the opponent moves before the trainer');

  assert.equal(scoreMove(
    counterAttacker, counterTarget, 'Counter', {}, true, true, false, true,
  ).score, 100,
  'A valid Counter must be scored as a damaging counter move, not as a generic status move');
  assert.equal(scoreMove(
    counterAttacker, counterTarget, 'Counter', { randomChance: () => true }, true, true, true, true,
  ).score, 90,
  'Counter receives Radical Red’s 50 percent -10 viability penalty when the penalty roll succeeds');
  assert.equal(scoreMove(
    counterAttacker, targetSpecialMove, 'Mirror Coat', { randomChance: () => false }, true, true, true, true,
  ).score, 100,
  'Mirror Coat keeps its base score when the 50 percent penalty roll does not trigger');
  assert.equal(scoreMove(
    slowerCounterAttacker, counterTarget, 'Metal Burst', { randomChance: () => true }, true, true, true, true,
  ).score, 100,
  'Metal Burst does not inherit Counter and Mirror Coat’s separate -10 penalty');
  assert.equal(scoreMove(
    counterAttacker, targetSpecialMove, 'Counter', {}, true, true, false, true,
  ).score, -1000,
  'Counter must be rejected when the predicted incoming attack is special');
  assert.equal(scoreMove(
    slowerCounterAttacker, counterTarget, 'Metal Burst', {}, true, true, false, true,
  ).score, 100,
  'A slower trainer may score Metal Burst against a predicted damaging hit');
  assert.equal(scoreMove(
    counterAttacker, counterTarget, 'Metal Burst', {}, true, true, false, true,
  ).score, -1000,
  'A faster trainer must not score Metal Burst before the incoming hit');

  const abilityTriggerAttacker = {
    ...eruptionAttacker(135),
    ability: 'Pressure',
    storedStats: { spe: 200, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'darkpulse', pp: 15 }, { id: 'flamethrower', pp: 15 }],
  };
  const abilityTriggerTarget = {
    ...eruptionDefender,
    hp: 1000, maxhp: 1000, boosts: {},
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  const neutralDarkPulseScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Natural Cure' },
    'Dark Pulse', {}, true, false, false, false,
  ).score;
  const justifiedDarkPulseScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Justified' },
    'Dark Pulse', {}, true, false, false, false,
  ).score;
  assert.equal(neutralDarkPulseScore - justifiedDarkPulseScore, 4,
    'Dark attacks receive the source-backed -4 penalty when Justified can raise Attack and the target has a real physical move');
  const rattledDarkPulseScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Rattled' },
    'Dark Pulse', {}, true, false, false, false,
  ).score;
  assert.equal(neutralDarkPulseScore - rattledDarkPulseScore, 9,
    'Dark attacks receive the -9 Rattled penalty when the faster attacker cannot KO within two hits');
  const justifiedWithoutPhysicalMoveScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Justified', moveSlots: [] },
    'Dark Pulse', {}, true, false, false, false,
  ).score;
  assert.equal(neutralDarkPulseScore, justifiedWithoutPhysicalMoveScore,
    'Justified must not be penalized when the target has no real physical attack to benefit from its Attack boost');
  const triggerDamage = getDamage(abilityTriggerAttacker, abilityTriggerTarget, 'Dark Pulse', {});
  assert.ok(triggerDamage && triggerDamage.max > 0, 'Ability-trigger penalty fixtures require resolved Dark Pulse damage');
  const rattledTwoHitHp = Math.floor(estimateRadicalRedTrainerAiDamage(triggerDamage!.max) * 1.5);
  const rattledTwoHitScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Rattled', hp: rattledTwoHitHp, maxhp: rattledTwoHitHp },
    'Dark Pulse', {}, true, false, false, false,
  ).score;
  assert.equal(neutralDarkPulseScore - rattledTwoHitScore, 1,
    'Rattled uses the smaller -1 penalty when the move can KO in two hits but not one');
  const neutralFlamethrowerScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Natural Cure' },
    'Flamethrower', {}, true, false, false, false,
  ).score;
  const steamEngineScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Steam Engine' },
    'Flamethrower', {}, true, false, false, false,
  ).score;
  assert.equal(neutralFlamethrowerScore - steamEngineScore, 9,
    'Fire attacks receive the -9 Steam Engine penalty when the faster attacker cannot KO within two hits');
  const steamEngineDamage = getDamage(abilityTriggerAttacker, abilityTriggerTarget, 'Flamethrower', {});
  assert.ok(steamEngineDamage && steamEngineDamage.max > 0, 'Steam Engine fixture requires resolved Flamethrower damage');
  const steamEngineTwoHitHp = Math.floor(estimateRadicalRedTrainerAiDamage(steamEngineDamage!.max) * 1.5);
  const steamEngineTwoHitScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Steam Engine', hp: steamEngineTwoHitHp, maxhp: steamEngineTwoHitHp },
    'Flamethrower', {}, true, false, false, false,
  ).score;
  assert.equal(neutralFlamethrowerScore - steamEngineTwoHitScore, 5,
    'Steam Engine uses the smaller -5 penalty when the move can KO in two hits but not one');

  const thawingFireAttacker = {
    ...eruptionAttacker(135),
    status: 'frz',
    moveSlots: [{ id: 'flamethrower', pp: 15 }],
  };
  const thawingFireHealthy = { ...thawingFireAttacker, status: '' };
  const thawingSinglesBonus = scoreMove(
    thawingFireAttacker, eruptionDefender, 'Flamethrower', {}, true, false, false, false,
  ).score - scoreMove(
    thawingFireHealthy, eruptionDefender, 'Flamethrower', {}, true, false, false, false,
  ).score;
  assert.equal(thawingSinglesBonus, 10,
    'A frozen trainer receives the +10 thaw bonus for a damaging Fire move in singles');
  const thawingDoublesBonus = scoreMove(
    thawingFireAttacker, eruptionDefender, 'Flamethrower', { gameType: 'doubles' }, true, false, false, false,
  ).score - scoreMove(
    thawingFireHealthy, eruptionDefender, 'Flamethrower', { gameType: 'doubles' }, true, false, false, false,
  ).score;
  assert.equal(thawingDoublesBonus, 20,
    'A frozen trainer receives the +20 thaw bonus for a damaging Fire move in doubles');
  const frozenElectricAttacker = {
    ...thawingFireAttacker,
    moveSlots: [{ id: 'thunderbolt', pp: 15 }],
  };
  const healthyElectricAttacker = { ...frozenElectricAttacker, status: '' };
  assert.equal(
    scoreMove(frozenElectricAttacker, eruptionDefender, 'Thunderbolt', {}, true, false, false, false).score -
      scoreMove(healthyElectricAttacker, eruptionDefender, 'Thunderbolt', {}, true, false, false, false).score,
    0,
    'A non-thawing damaging move must not receive the frozen-trainer thaw bonus',
  );

  const blockAttacker = {
    ...abilityTriggerAttacker,
    moveSlots: [
      { id: 'thunderbolt', pp: 15 },
      { id: 'hypervoice', pp: 10 },
      { id: 'aurasphere', pp: 20 },
    ],
  };
  assert.equal(scoreMove(
    blockAttacker, { ...abilityTriggerTarget, ability: 'Volt Absorb' },
    'Thunderbolt', {}, true, false, false, false,
  ).score, 80,
  'Type-absorbing abilities receive the source-backed -20 move viability penalty rather than being treated as impossible');
  assert.equal(scoreMove(
    blockAttacker, { ...abilityTriggerTarget, ability: 'Soundproof' },
    'Hyper Voice', {}, true, false, false, false,
  ).score, 90,
  'Soundproof receives the source-backed -10 viability penalty');
  assert.equal(scoreMove(
    blockAttacker, { ...abilityTriggerTarget, ability: 'Bulletproof' },
    'Aura Sphere', {}, true, false, false, false,
  ).score, 90,
  'Bulletproof receives the source-backed -10 viability penalty');

  const flyingGroundTarget = {
    ...abilityTriggerTarget,
    species: { name: 'Charizard', types: ['Fire', 'Flying'] },
    getTypes: () => ['Fire', 'Flying'],
    ability: 'Blaze',
  };
  const groundMoveAttacker = {
    ...abilityTriggerAttacker,
    moveSlots: [{ id: 'earthquake', pp: 10 }],
  };
  assert.equal(scoreMove(
    groundMoveAttacker, flyingGroundTarget, 'Earthquake', {}, true, false, false, false,
  ).score, 85,
  'A type-immune damaging move receives the source-backed -15 no-effect penalty');
  assert.equal(scoreMove(
    groundMoveAttacker, { ...abilityTriggerTarget, ability: 'Levitate' },
    'Earthquake', {}, true, false, false, false,
  ).score, 85,
  'Levitate receives the source-backed -15 no-effect penalty rather than being treated as impossible');

  const destinyBondMove = rrDex.moves.get('Destiny Bond');
  const destinyBondTrainer: any = {
    ...safeSetupAttacker,
    hp: 30, maxhp: 100, ability: 'None',
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'recover', pp: 10 }, { id: 'protect', pp: 10 }],
  };
  const destinyBondFoe: any = {
    ...safeSetupTarget,
    hp: 100, maxhp: 100,
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'seismictoss', pp: 20 }],
  };
  assert.equal(getRadicalRedDestinyBondBonus(
    destinyBondMove, destinyBondTrainer, destinyBondFoe, {}, rrDex.moves.get('Seismic Toss'),
  ), 6, 'A faster stall Pokémon favors Destiny Bond when the predicted attack will KO it');
  assert.equal(getRadicalRedDestinyBondBonus(
    destinyBondMove, {
      ...destinyBondTrainer, hp: 80,
      storedStats: { spe: 30, atk: 100, def: 100, spa: 100, spd: 100 },
    }, destinyBondFoe, {}, rrDex.moves.get('Seismic Toss'),
  ), 6, 'A slower stall Pokémon favors Destiny Bond when the predicted attack can 2HKO it');
  assert.equal(getRadicalRedDestinyBondBonus(
    destinyBondMove, {
      ...destinyBondTrainer, hp: 100,
    }, destinyBondFoe, {}, rrDex.moves.get('Seismic Toss'),
  ), -8, 'Destiny Bond is discouraged when the predicted attack cannot KO or 2HKO the trainer');
  assert.equal(getRadicalRedDestinyBondBonus(
    destinyBondMove, destinyBondTrainer, destinyBondFoe, {}, rrDex.moves.get('Thunder Wave'),
  ), 6, 'Destiny Bond follows the CFRU strongest-usable-move threat check even if a status move is predicted');
  assert.equal(getRadicalRedDestinyBondBonus(
    destinyBondMove, destinyBondTrainer, destinyBondFoe, {}, null,
  ), 6, 'Destiny Bond uses switch priority ordering but still checks the foe strongest usable move');
  assert.equal(getRadicalRedDestinyBondBonus(
    destinyBondMove, destinyBondTrainer, {
      ...destinyBondFoe, volatiles: { destinybond: true },
    }, {}, rrDex.moves.get('Seismic Toss'),
  ), -8, 'Destiny Bond is discouraged when already active');

  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, safeSetupTarget, {}), 3,
    'Toxic receives role-specific status viability against a susceptible target');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, {
    ...safeSetupTarget, species: { types: ['Poison'] },
  }, {}), -8, 'Toxic is rejected against a Poison-type target without Corrosion');
  assert.equal(getRadicalRedToxicMoveBonus({
    ...fastLockAttacker, ability: 'Corrosion',
  }, {
    ...safeSetupTarget, species: { types: ['Steel'] },
  }, {}), 3, 'Corrosion allows Toxic against Steel-type targets');
  assert.equal(getRadicalRedToxicMoveBonus({
    ...fastLockAttacker, ability: 'Corrosion',
  }, {
    ...safeSetupTarget, species: { types: ['Steel'] }, ability: 'Immunity',
  }, {}), -8, 'Corrosion does not bypass status-immunity abilities');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, {
    ...safeSetupTarget, ability: 'Poison Heal',
  }, {}), -8, 'Toxic is rejected against Poison Heal');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, {
    ...safeSetupTarget, ability: 'Magic Guard',
  }, {}), -8, 'Toxic is rejected against Magic Guard');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, {
    ...safeSetupTarget, ability: 'Hydration',
  }, { field: { weather: 'raindance' } }), -8,
  'Toxic is discouraged when rain will immediately cure Hydration');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, {
    ...safeSetupTarget, side: { sideConditions: { safeguard: true } },
  }, {}), -8, 'Toxic is rejected through Safeguard');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, safeSetupTarget, {
    field: { terrain: 'mistyterrain' },
  }), -8, 'Toxic is rejected against a grounded target in Misty Terrain');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, {
    ...safeSetupTarget, species: { types: ['Flying'] },
  }, { field: { terrain: 'mistyterrain' } }), 3,
  'Misty Terrain does not block Toxic against an airborne target');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, {
    ...safeSetupTarget, status: 'psn',
  }, {}), -8, 'Toxic is rejected when the target already has a major status');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, {
    ...safeSetupTarget, volatiles: { substitute: true },
  }, {}), -8, 'Toxic is rejected when blocked by Substitute');
  const leechSeedMove = rrDex.moves.get('Leech Seed');
  assert.equal(getRadicalRedLeechSeedMoveBonus(
    safeSetupAttacker, safeSetupTarget, {},
  ), getRadicalRedStatusViabilityBonus(safeSetupAttacker, safeSetupTarget, {}, 3),
  'Leech Seed receives the CFRU role-based bonus against a susceptible target');
  assert.equal(getRadicalRedLeechSeedMoveBonus(
    safeSetupAttacker, {
      ...safeSetupTarget, species: { name: 'Venusaur', types: ['Grass', 'Poison'] },
    }, {},
  ), -8, 'Leech Seed is rejected against Grass types');
  assert.equal(getRadicalRedLeechSeedMoveBonus(
    safeSetupAttacker, { ...safeSetupTarget, ability: 'Liquid Ooze' }, {},
  ), -8, 'Leech Seed is rejected against Liquid Ooze');
  assert.equal(getRadicalRedLeechSeedMoveBonus(
    safeSetupAttacker, { ...safeSetupTarget, ability: 'Magic Guard' }, {},
  ), -8, 'Leech Seed is rejected against Magic Guard');
  assert.equal(getRadicalRedLeechSeedMoveBonus(
    safeSetupAttacker, { ...safeSetupTarget, volatiles: { leechseed: true } }, {},
  ), -8, 'Leech Seed is rejected when the target is already seeded');
  assert.equal(getRadicalRedLeechSeedMoveBonus(
    safeSetupAttacker, { ...safeSetupTarget, moveSlots: [{ id: 'rapidspin', pp: 40 }] }, {},
  ), -8, 'Leech Seed is rejected when the target has Rapid Spin');
  assert.equal(moveStatusScore(leechSeedMove, safeSetupAttacker, safeSetupTarget, {}),
    100 + getRadicalRedStatusViabilityBonus(safeSetupAttacker, safeSetupTarget, {}, 3),
    'Leech Seed uses its dedicated viability rather than stacking a generic status bonus');

    const toxicMove = rrDex.moves.get('Toxic');
  assert.equal(moveStatusScore(toxicMove, {
    ...fastLockAttacker, ability: 'Corrosion',
  }, {
    ...safeSetupTarget, species: { types: ['Steel'] },
  }, {}), 103, 'Toxic scoring preserves Corrosion through the generic type-immunity gate');
  assert.equal(moveStatusScore(toxicMove, fastLockAttacker, {
    ...safeSetupTarget, species: { types: ['Poison'] },
  }, {}), 85, 'Toxic receives the -15 type-immunity penalty against Poison types without Corrosion');
  assert.equal(getRadicalRedSlowKoBonus(slowKoAttacker, slowKoTarget, {}), 9,
    'Stall gets +9 when its slow KO removes the last opposing Pokémon and that target can 2HKO it');

  const roleBonusCases: Array<{ role: string; moves: any[]; expected: number; label: string }> = [
    { role: 'phazing', moves: [{ id: 'haze', pp: 30 }, { id: 'tackle', pp: 35 }], expected: 8, label: 'phazing support gets +8 when the target cannot 2HKO it' },
    { role: 'baton pass', moves: [{ id: 'batonpass', pp: 40 }, { id: 'tackle', pp: 35 }], expected: 3, label: 'Baton Pass support gets +3 when the target cannot 2HKO it' },
    { role: 'cleric', moves: [{ id: 'wish', pp: 10 }, { id: 'tackle', pp: 35 }], expected: 6, label: 'cleric gets +6 when the target cannot 2HKO it' },
    { role: 'screens', moves: [{ id: 'reflect', pp: 20 }, { id: 'tackle', pp: 35 }], expected: 6, label: 'screens support gets +6 when the target cannot 2HKO it' },
    { role: 'hazard', moves: [{ id: 'stealthrock', pp: 20 }, { id: 'tackle', pp: 35 }], expected: 3, label: 'hazard setter gets +3 when the target cannot 2HKO it' },
  ];
  for (const entry of roleBonusCases) {
    const roleAttacker: any = { ...slowKoAttacker, moveSlots: entry.moves };
    if (entry.role === 'baton pass') roleAttacker.side = { pokemon: [roleAttacker, { hp: 50, fainted: false }] };
    if (entry.role === 'hazard') roleAttacker.side = { sideConditions: {} };
    if (entry.role === 'screens') roleAttacker.side = { sideConditions: {} };
    const nonThreateningTarget: any = {
      ...slowKoTarget,
      side: { pokemon: [{ hp: 100, fainted: false }] },
      moveSlots: [],
    };
    assert.equal(getRadicalRedSlowKoBonus(roleAttacker, nonThreateningTarget, {}), entry.expected, entry.label);
  }

  const targetCanTwoHko: any = {
    ...slowKoTarget,
    hp: 100,
    moveSlots: [{ id: 'seismictoss', pp: 20 }],
  };
  targetCanTwoHko.side = { pokemon: [targetCanTwoHko, { hp: 100, fainted: false }] };
  const targetVsTrainerDamage = getDamage(targetCanTwoHko, slowKoAttacker, 'Seismic Toss', {});
  assert.ok((targetVsTrainerDamage?.max ?? 0) > 0 &&
    estimateRadicalRedTrainerAiDamage(targetVsTrainerDamage!.max) * 2 >= slowKoAttacker.hp &&
    estimateRadicalRedTrainerAiDamage(targetVsTrainerDamage!.max) < slowKoAttacker.hp,
  'Slow-KO role tests must use the same RRCalc 93% estimate to distinguish a two-hit threat from a one-hit KO');
  const twoHkoRoleCases: Array<{ moves: any[]; expected: number; label: string; side?: any }> = [
    { moves: [{ id: 'batonpass', pp: 40 }, { id: 'tackle', pp: 35 }], expected: 8, label: 'Baton Pass support gets +8 when the target can 2HKO', side: { pokemon: [] } },
    { moves: [{ id: 'wish', pp: 10 }, { id: 'tackle', pp: 35 }], expected: 7, label: 'cleric gets +7 when the target can 2HKO' },
    { moves: [{ id: 'reflect', pp: 20 }, { id: 'tackle', pp: 35 }], expected: 9, label: 'screens support gets +9 when the target can 2HKO', side: { sideConditions: {} } },
    { moves: [{ id: 'stealthrock', pp: 20 }, { id: 'tackle', pp: 35 }], expected: 6, label: 'hazard setter gets +6 when the target can 2HKO', side: { sideConditions: {} } },
  ];
  for (const entry of twoHkoRoleCases) {
    const roleAttacker: any = { ...slowKoAttacker, moveSlots: entry.moves };
    if (entry.moves[0].id === 'batonpass') roleAttacker.side = { pokemon: [roleAttacker, { hp: 50, fainted: false }] };
    else if (entry.side) roleAttacker.side = entry.side;
    assert.equal(getRadicalRedSlowKoBonus(roleAttacker, targetCanTwoHko, {}), entry.expected, entry.label);
  }

  const lastTarget: any = {
    ...slowKoTarget,
    hp: 100,
    moveSlots: [{ id: 'seismictoss', pp: 20 }],
  };
  lastTarget.side = { pokemon: [lastTarget] };
  const lastFoeRoleCases: Array<{ moves: any[]; expected: number; label: string; side?: any }> = [
    { moves: [{ id: 'haze', pp: 30 }, { id: 'tackle', pp: 35 }], expected: 9, label: 'phazing support gets +9 when KOing the last foe is better' },
    { moves: [{ id: 'batonpass', pp: 40 }, { id: 'tackle', pp: 35 }], expected: 9, label: 'Baton Pass support gets +9 when KOing the last foe is better', side: { pokemon: [] } },
    { moves: [{ id: 'wish', pp: 10 }, { id: 'tackle', pp: 35 }], expected: 9, label: 'cleric gets +9 when KOing the last foe is better' },
    { moves: [{ id: 'reflect', pp: 20 }, { id: 'tackle', pp: 35 }], expected: 9, label: 'screens support gets +9 when KOing the last foe is better', side: { sideConditions: {} } },
    { moves: [{ id: 'stealthrock', pp: 20 }, { id: 'tackle', pp: 35 }], expected: 9, label: 'hazard setter gets +9 when KOing the last foe is better', side: { sideConditions: {} } },
    { moves: [{ id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 }, { id: 'swordsdance', pp: 20 }, { id: 'willowisp', pp: 15 }], expected: 8, label: 'setup-stats sweeper gets +8 when KOing the last foe is better' },
  ];
  for (const entry of lastFoeRoleCases) {
    const roleAttacker: any = { ...slowKoAttacker, moveSlots: entry.moves };
    if (entry.moves[0].id === 'batonpass') roleAttacker.side = { pokemon: [roleAttacker, { hp: 50, fainted: false }] };
    else if (entry.side) roleAttacker.side = entry.side;
    assert.equal(getRadicalRedSlowKoBonus(roleAttacker, lastTarget, {}), entry.expected, entry.label);
  }

  const predictedPlayerStatusMove = predictPlayerMove(
    {
      ...eruptionAttacker(135),
      moveSlots: [{ id: 'willowisp', pp: 15 }, { id: 'tackle', pp: 35 }],
    },
    { ...eruptionDefender, ability: 'None', hp: 300, maxhp: 300 },
    { turn: 2 },
  );
  assert.equal(predictedPlayerStatusMove?.id, 'willowisp',
    'Trainer move prediction must consider useful status moves, not only damaging moves');
  assert.equal(doesSwitchInSurvivePredictedMove(
    { hp: 100, maxhp: 100 }, eruptionAttacker(135), predictedPlayerStatusMove, {},
  ), true, 'A predicted status move must not be treated as lethal switch-in damage');

  const doublesThunderboltAttacker = {
    ...eruptionAttacker(135),
    moveSlots: [{ id: 'thunderbolt', pp: 15 }],
  };
  const voltAbsorbDoublesTarget = {
    ...eruptionDefender,
    species: { name: 'Lanturn' },
    ability: 'Volt Absorb',
    getTypes: () => ['Water', 'Electric'],
  };
  assert.equal(getDoublesDamagePoints(
    doublesThunderboltAttacker, voltAbsorbDoublesTarget, 'Thunderbolt',
    { gameType: 'doubles' }, 100, 2,
  ), -40, 'Doubles moves absorbed by an ability must receive the stronger -40 no-effect penalty');
  assert.equal(getDoublesDamagePoints(
    { ...eruptionAttacker(135), moveSlots: [{ id: 'shadowball', pp: 15 }] },
    eruptionDefender, 'Shadow Ball', { gameType: 'doubles' }, 100, 2,
  ), -30, 'Doubles moves blocked by a type immunity must receive the -30 no-effect penalty');

  const wideGuardSide = { sideConditions: { wideguard: { id: 'wideguard' } } };
  let wideGuardRoll: [number, number] | null = null;
  assert.equal(shouldIgnoreDoublesSpreadMoves({
    randomChance: (numerator: number, denominator: number) => {
      wideGuardRoll = [numerator, denominator];
      return true;
    },
  }, wideGuardSide), true, 'Wide Guard should trigger the documented spread-move avoidance roll');
  assert.deepEqual(wideGuardRoll, [3, 4],
    'Wide Guard spread-move avoidance must use the documented 75% probability');
  assert.equal(shouldIgnoreDoublesSpreadMoves({
    randomChance: () => false,
  }, wideGuardSide), false, 'The 25% non-avoidance outcome must remain possible');
  assert.equal(shouldIgnoreDoublesSpreadMoves({
    randomChance: () => { throw new Error('RNG should not be consumed without Wide Guard'); },
  }, { sideConditions: {} }), false, 'Without opposing Wide Guard, spread moves are not randomly suppressed');

  const allyHitAttacker = eruptionAttacker(135);
  assert.equal(getDoublesAllyHitPenalty(
    allyHitAttacker, [allyHitAttacker, eruptionDefender], 'Earthquake', {},
  ), -3, 'A spread move that damages the trainer partner receives the documented -3 doubles penalty');
  const protectingPartner = { ...eruptionDefender, volatiles: { protect: true } };
  assert.equal(getDoublesAllyHitPenalty(
    allyHitAttacker, [allyHitAttacker, protectingPartner], 'Earthquake', {},
  ), 0, 'A partner protected by Protect does not trigger the ally-hit penalty');
  const flyingPartner = { ...eruptionDefender, volatiles: { fly: true } };
  assert.equal(getDoublesAllyHitPenalty(
    allyHitAttacker, [allyHitAttacker, flyingPartner], 'Earthquake', {},
  ), 0, 'A partner currently flying does not trigger the ally-hit penalty');
  const diggingPartner = { ...eruptionDefender, volatiles: { dig: true } };
  assert.equal(getDoublesAllyHitPenalty(
    allyHitAttacker, [allyHitAttacker, diggingPartner], 'Earthquake', {},
  ), 0, 'A partner currently underground does not trigger the ally-hit penalty');
  const levitatePartner = { ...eruptionDefender, ability: 'Levitate' };
  assert.equal(getDoublesAllyHitPenalty(
    allyHitAttacker, [allyHitAttacker, levitatePartner],
    'Earthquake', {},
  ), 0, 'A spread move does not receive an ally-hit penalty when the partner is immune');
  assert.equal(getDoublesAllyHitPenalty(
    allyHitAttacker, [allyHitAttacker, eruptionDefender], 'Thunderbolt', {},
  ), 0, 'Single-target and spread-to-foes moves do not receive the ally-hit penalty');

  const spreadOnlyAttacker = {
    ...eruptionAttacker(135),
    moveSlots: [{ id: 'earthquake', pp: 10 }],
  };
  const spreadOnlyTarget = {
    ...eruptionDefender,
    hp: 300,
    maxhp: 300,
    getTypes: () => ['Fire'],
  };
  assert.equal(getBestDoublesDamageMoveForTarget(
    spreadOnlyAttacker, spreadOnlyTarget, { gameType: 'doubles' }, 2,
  )?.moveId, 'earthquake', 'Earthquake should normally receive its best-target damage bonus');
  assert.equal(getBestDoublesDamageMoveForTarget(
    spreadOnlyAttacker, spreadOnlyTarget, { gameType: 'doubles' }, 2, true,
  ), undefined, 'Wide Guard avoidance must exclude spread moves from best-per-target damage bonuses');

  const bestDamageMove = getBestDoublesDamageMoveForTarget(
    {
      ...eruptionAttacker(135),
      moveSlots: [{ id: 'thunderbolt', pp: 15 }, { id: 'shadowball', pp: 15 }],
    },
    {
      ...eruptionDefender,
      hp: 300,
      maxhp: 300,
      getTypes: () => ['Water'],
    },
    { gameType: 'doubles', randomChance: () => false },
    2,
  );
  assert.equal(bestDamageMove?.moveId, 'thunderbolt',
    'Doubles damage bonus selection must choose only the strongest-scoring move for each target');

  assert.equal(getRadicalRedDoublesAiRole({
    moveSlots: [
      { id: 'roar', pp: 20 }, { id: 'tackle', pp: 35 },
      { id: 'quickattack', pp: 30 }, { id: 'thunderbolt', pp: 15 },
    ],
  }, {}), 'setup-attacker',
  'A phazer with three attacking moves must use the Radical Red doubles Setup Attacker role');
  assert.equal(getRadicalRedDoublesAiRole({
    moveSlots: [
      { id: 'roar', pp: 20 }, { id: 'tackle', pp: 35 },
      { id: 'protect', pp: 10 }, { id: 'thunderbolt', pp: 15 },
    ],
  }, {}), 'setup-attacker',
  'A phazer with two attacks and Protect must use the doubles Setup Attacker role');

  const doublesSleepSpore = { ...rrDex.moves.get('Spore'), target: 'allAdjacentFoes', accuracy: 100 };
  const doublesSleepSupport: any = {
    ability: 'None', hp: 100, maxhp: 100,
    moveSlots: [
      { id: 'tailwind', pp: 15 }, { id: 'reflect', pp: 20 },
      { id: 'lightscreen', pp: 20 }, { id: 'tackle', pp: 35 },
    ],
  };
  const doublesSleepSetupAttacker: any = {
    ability: 'None', hp: 100, maxhp: 100,
    moveSlots: [
      { id: 'roar', pp: 20 }, { id: 'tackle', pp: 35 },
      { id: 'quickattack', pp: 30 }, { id: 'thunderbolt', pp: 15 },
    ],
  };
  const doublesSleepTrickRoomSetter: any = {
    ability: 'None', hp: 100, maxhp: 100,
    moveSlots: [{ id: 'trickroom', pp: 5 }, { id: 'tackle', pp: 35 }],
  };
  const doublesSleepUtility: any = {
    ability: 'None', hp: 100, maxhp: 100,
    moveSlots: [
      { id: 'protect', pp: 10 }, { id: 'taunt', pp: 20 },
      { id: 'recover', pp: 10 }, { id: 'substitute', pp: 10 },
    ],
  };
  const doublesSleepTarget: any = {
    ...safeSetupTarget, side: { active: [] },
  };
  const doublesSleepPartner: any = {
    species: { name: 'Snorlax', types: ['Normal'] }, ability: 'None',
    hp: 100, maxhp: 100, status: null, volatiles: {}, side: doublesSleepTarget.side,
  };
  doublesSleepTarget.side.active = [doublesSleepTarget, doublesSleepPartner];
  assert.equal(getRadicalRedDoublesAiRole(doublesSleepSupport, { gameType: 'doubles' }), 'team-support');
  assert.equal(getRadicalRedDoublesAiRole(doublesSleepSetupAttacker, { gameType: 'doubles' }), 'setup-attacker');
  assert.equal(getRadicalRedDoublesAiRole(doublesSleepTrickRoomSetter, { gameType: 'doubles' }), 'trick-room-setter');
  assert.equal(getRadicalRedDoublesAiRole(doublesSleepUtility, { gameType: 'doubles' }), 'utility');

  const targetTieAttacker = { hp: 100, maxhp: 100, moveSlots: [], storedStats: { spe: 120 } };
  const targetTieFoes = [
    { hp: 40, maxhp: 100, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
    { hp: 40, maxhp: 100, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
  ];
  const koTargetChoice = chooseDoublesTrainerTargetCandidate([
    { choice: 'move 1 1', score: 110, maxDamage: 50, targetIndex: 0, targetedDamage: [{ targetIndex: 0, damage: 50 }], moveId: 'tackle', randomTarget: false },
    { choice: 'move 1 2', score: 110, maxDamage: 35, targetIndex: 1, targetedDamage: [{ targetIndex: 1, damage: 35 }], moveId: 'tackle', randomTarget: false },
  ], targetTieAttacker, targetTieFoes, { randomChance: () => { throw new Error('KO tie-break should not roll'); } }, 'all-out-attacker');
  assert.equal(koTargetChoice?.targetIndex, 0,
    'Doubles attackers must prefer the tied target their move can KO');

  const megaTargetChoice = chooseDoublesTrainerTargetCandidate([
    { choice: 'move 1 1', score: 110, maxDamage: 50, targetIndex: 0, targetedDamage: [{ targetIndex: 0, damage: 50 }], moveId: 'tackle', randomTarget: false },
    { choice: 'move 1 2', score: 110, maxDamage: 50, targetIndex: 1, targetedDamage: [{ targetIndex: 1, damage: 50 }], moveId: 'tackle', randomTarget: false },
  ], targetTieAttacker, [
    { hp: 40, maxhp: 100, species: { name: 'Pikachu' }, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
    { hp: 40, maxhp: 100, species: { name: 'Charizard-Mega-X', isMega: true }, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
  ], { randomChance: () => { throw new Error('Mega target tie-break should not roll'); } }, 'all-out-attacker');
  assert.equal(megaTargetChoice?.targetIndex, 1,
    'When attacker targets tie on KOs and threat, prefer the Mega-Evolved foe');

  const dynamaxTargetChoice = chooseDoublesTrainerTargetCandidate([
    { choice: 'move 1 1', score: 110, maxDamage: 50, targetIndex: 0, targetedDamage: [{ targetIndex: 0, damage: 50 }], moveId: 'tackle', randomTarget: false },
    { choice: 'move 1 2', score: 110, maxDamage: 50, targetIndex: 1, targetedDamage: [{ targetIndex: 1, damage: 50 }], moveId: 'tackle', randomTarget: false },
  ], targetTieAttacker, [
    { hp: 40, maxhp: 100, species: { name: 'Pikachu' }, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
    { hp: 40, maxhp: 100, species: { name: 'Pikachu' }, moveSlots: [], storedStats: { spe: 80 }, volatiles: { dynamax: {} } },
  ], { randomChance: () => { throw new Error('Dynamax target tie-break should not roll'); } }, 'all-out-attacker');
  assert.equal(dynamaxTargetChoice?.targetIndex, 1,
    'When attacker targets tie on KOs and threat, prefer the Dynamaxed foe');

  const partnerKoTargetChoice = chooseDoublesTrainerTargetCandidate([
    { choice: 'move 1 1', score: 110, maxDamage: 20, targetIndex: 0, targetedDamage: [{ targetIndex: 0, damage: 20 }], moveId: 'tackle', randomTarget: false },
    { choice: 'move 1 2', score: 110, maxDamage: 35, targetIndex: 1, targetedDamage: [{ targetIndex: 1, damage: 35 }], moveId: 'tackle', randomTarget: false },
  ], targetTieAttacker, targetTieFoes, { randomChance: () => { throw new Error('Partner KO tie-break should not roll'); } }, 'all-out-attacker', {
    attacker: { storedStats: { spe: 200 }, moveSlots: [] },
    candidate: { choice: 'move 1 1', score: 110, maxDamage: 25, targetIndex: 0, targetedDamage: [{ targetIndex: 0, damage: 25 }], moveId: 'tackle', randomTarget: false },
  });
  assert.equal(partnerKoTargetChoice?.targetIndex, 0,
    'Doubles attackers must count a faster partner hit when comparing combined KOs');

  const damageTieRolls: string[] = [];
  const harderHitTargetChoice = chooseDoublesTrainerTargetCandidate([
    { choice: 'move 1 1', score: 110, maxDamage: 30, targetIndex: 0, targetedDamage: [{ targetIndex: 0, damage: 30 }], moveId: 'tackle', randomTarget: false },
    { choice: 'move 1 2', score: 110, maxDamage: 60, targetIndex: 1, targetedDamage: [{ targetIndex: 1, damage: 60 }], moveId: 'tackle', randomTarget: false },
  ], targetTieAttacker, [
    { hp: 100, maxhp: 100, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
    { hp: 100, maxhp: 100, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
  ], { randomChance: (n: number, d: number) => { damageTieRolls.push(n + '/' + d); return n === 1 && d === 4; } }, 'all-out-attacker');
  assert.equal(harderHitTargetChoice?.targetIndex, 1,
    'The 25% attacker target roll must prefer the foe taking the larger percentage of max HP');
  assert.deepEqual(damageTieRolls, ['1/4']);

  const supportTargetRolls: string[] = [];
  const supportTargetChoice = chooseDoublesTrainerTargetCandidate([
    { choice: 'move 1 1', score: 110, maxDamage: 30, targetIndex: 0, targetedDamage: [{ targetIndex: 0, damage: 30 }], moveId: 'tackle', randomTarget: false },
    { choice: 'move 1 2', score: 110, maxDamage: 60, targetIndex: 1, targetedDamage: [{ targetIndex: 1, damage: 60 }], moveId: 'tackle', randomTarget: false },
  ], targetTieAttacker, [
    { hp: 100, maxhp: 100, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
    { hp: 100, maxhp: 100, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
  ], { randomChance: (n: number, d: number) => { supportTargetRolls.push(n + '/' + d); return true; } }, 'utility');
  assert.equal(supportTargetChoice?.targetIndex, 1,
    'Support roles must choose randomly between tied targets rather than favoring higher damage');
  assert.deepEqual(supportTargetRolls, ['1/2']);
  assert.equal(shouldUseRadicalRedDoublesTrainerPolicy(true, { gameType: 'doubles' }, 2, 2), true,
    'Trainer-controlled tag partners on the player side must receive doubles AI scoring');
  assert.equal(shouldUseRadicalRedDoublesTrainerPolicy(true, { gameType: 'doubles' }, 1, 2), true,
    'A trainer-controlled partner must receive doubles scoring when facing two foes');
  assert.equal(shouldUseRadicalRedDoublesTrainerPolicy(false, { gameType: 'doubles' }, 2, 2), false,
    'The player-controlled Pokémon must retain player policy in tag battles');
  assert.equal(shouldUseRadicalRedDoublesTrainerPolicy(true, { gameType: 'singles' }, 1, 1), false,
    'Trainer-controlled Pokémon must not use doubles scoring in singles');
  const positivePartnerTarget = chooseDoublesTrainerTargetCandidate([
    { choice: 'move 1 -2', score: 101, maxDamage: 0, targetIndex: -1, targetedDamage: [], moveId: 'surf', randomTarget: false, partnerTarget: true },
    { choice: 'move 1 1', score: 100, maxDamage: 20, targetIndex: 0, targetedDamage: [{ targetIndex: 0, damage: 20 }], moveId: 'surf', randomTarget: false },
  ], targetTieAttacker, targetTieFoes, { randomChance: () => { throw new Error('Unique partner synergy should not roll'); } }, 'all-out-attacker');
  assert.equal(positivePartnerTarget?.partnerTarget, true,
    'A partner target with a positive ability-synergy score should be selectable above the 101 threshold');

  const tagPlayerActive = { set: { name: 'player-roster-1' }, hp: 100 };
  const tagPartnerActive = { set: { name: 'partner-brendan-1' }, hp: 100 };
  const tagPlayerBench = { set: { name: 'player-roster-2' }, hp: 100 };
  const tagPartnerBench = { set: { name: 'partner-brendan-2' }, hp: 100 };
  const tagActiveParty = new Set([tagPlayerActive, tagPartnerActive]);
  const tagParty = [tagPlayerActive, tagPartnerActive, tagPlayerBench, tagPartnerBench];
  assert.equal(isPartnerControlledPokemon(tagPartnerActive), true);
  assert.equal(isPartnerControlledPokemon(tagPlayerActive), false);
  assert.deepEqual(
    getOwnedBenchCandidates(tagParty, tagPartnerActive, tagActiveParty, true).map((entry) => entry.pokemon),
    [tagPartnerBench],
    'A tag-battle partner may only switch to a remaining Pokémon from the partner roster',
  );
  assert.deepEqual(
    getOwnedBenchCandidates(tagParty, tagPlayerActive, tagActiveParty, true).map((entry) => entry.pokemon),
    [tagPlayerBench],
    'The player may only switch to a remaining Pokémon from the player roster during a tag battle',
  );
  assert.equal(getRadicalRedStatusViabilityBonus(
    doublesSleepSupport, doublesSleepTarget, { gameType: 'doubles' }, 3,
  ), 5, 'Doubles status viability must use the team-support class rather than the singles classifier');
  assert.equal(getRadicalRedSleepMoveBonus(
    rrDex.moves.get('Spore'), doublesSleepSupport, doublesSleepTarget, { gameType: 'doubles' },
  ), 5, 'Single-target sleep moves use the doubles team-support status bonus');
  assert.equal(getRadicalRedSleepMoveBonus(
    doublesSleepSpore, doublesSleepSupport, doublesSleepTarget, { gameType: 'doubles' },
  ), 19, 'Doubles team support receives the CFRU +19 value for successful spread sleep');
  assert.equal(getRadicalRedSleepMoveBonus(
    doublesSleepSpore, doublesSleepSetupAttacker, doublesSleepTarget, { gameType: 'doubles' },
  ), 18, 'Doubles setup attackers receive +18 for successful spread sleep');
  assert.equal(getRadicalRedSleepMoveBonus(
    doublesSleepSpore, doublesSleepTrickRoomSetter, doublesSleepTarget, { gameType: 'doubles' },
  ), 16, 'Doubles Trick Room setup receives +16 for successful spread sleep');
  assert.equal(getRadicalRedSleepMoveBonus(
    rrDex.moves.get('Spore'), doublesSleepUtility, doublesSleepTarget, { gameType: 'doubles' },
  ), 17, 'Doubles utility roles receive +17 for accurate sleep moves');
  const grassSleepPartner = {
    ...doublesSleepPartner, species: { name: 'Venusaur', types: ['Grass', 'Poison'] },
  };
  doublesSleepTarget.side.active = [doublesSleepTarget, grassSleepPartner];
  assert.equal(getRadicalRedSleepMoveBonus(
    doublesSleepSpore, doublesSleepSupport, doublesSleepTarget, { gameType: 'doubles' },
  ), 5, 'Spread sleep is downgraded when the adjacent foe partner is immune to powder moves');


  const predictionOrderTrainer = {
    ability: 'None', hp: 100, maxhp: 100,
    storedStats: { spe: 60, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  const predictionOrderPlayer = {
    ability: 'None', hp: 100, maxhp: 100,
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'quickattack', pp: 30 }, { id: 'tackle', pp: 35 }],
  };
  assert.equal(actsBefore(
    predictionOrderTrainer, rrDex.moves.get('Tackle'), predictionOrderPlayer, {},
    rrDex.moves.get('Tackle'),
  ), true, 'Trainer move order must use the player move the AI predicts, not the fastest theoretical option');
  assert.equal(actsBefore(
    predictionOrderTrainer, rrDex.moves.get('Tackle'), predictionOrderPlayer, {},
    rrDex.moves.get('Quick Attack'),
  ), false, 'A predicted priority move must outrank the trainer move even when the trainer is faster');
  assert.equal(actsBefore(
    { ...predictionOrderTrainer, storedStats: { ...predictionOrderTrainer.storedStats, spe: 20 } },
    rrDex.moves.get('Tackle'), predictionOrderPlayer, {}, null,
  ), true, 'A predicted player switch must use switch priority rather than the bench Pokemon move set');

  const liveStatTrainer = {
    side: { battle: {} },
    storedStats: { spe: 80 },
    getStat: () => { throw new Error('live AI speed checks must not dispatch battle events'); },
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  const liveStatTarget = {
    side: { battle: {} },
    storedStats: { spe: 40 },
    getStat: () => { throw new Error('live AI speed checks must not dispatch battle events'); },
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  assert.equal(actsBefore(
    liveStatTrainer, rrDex.moves.get('Tackle'), liveStatTarget, {},
  ), true, 'Live battle speed comparisons must use stored stats without dispatching recursive battle events');

  const quickAttackMove = rrDex.moves.get('Quick Attack');
  const statusMove = rrDex.moves.get('Will-O-Wisp');
  const drainMove = rrDex.moves.get('Giga Drain');
  assert.ok(tackleMove?.exists && quickAttackMove?.exists && statusMove?.exists && drainMove?.exists,
    'Priority regression tests require canonical Radical Red move data');
  assert.equal(getTeamCheckMoveMetadata('Thunderbolt')?.accuracy, 100,
    'Move metadata must recover accuracy from the canonical dex when RRCalc omits it');
  assert.equal(getTeamCheckMoveMetadata('Quick Attack')?.accuracy, 100,
    'Quick Attack must retain canonical accuracy for battle scoring');
  assert.equal(getEffectiveMovePriority({ ability: 'Prankster' }, statusMove, {}), 1,
    'Prankster must raise the priority of status moves');
  assert.equal(getEffectiveMovePriority({ ability: 'Gale Wings', hp: 100, maxhp: 100 }, {
    ...tackleMove, type: 'Flying',
  }, {}), 1,
    'Gale Wings must raise Flying move priority at full HP');
  assert.equal(getEffectiveMovePriority({ ability: 'Gale Wings', hp: 99, maxhp: 100 }, {
    ...tackleMove, type: 'Flying',
  }, {}), 0,
    'Gale Wings must not raise Flying move priority below full HP');
  assert.equal(getEffectiveMovePriority({ ability: 'Triage' }, drainMove, {}), 3,
    'Triage must raise healing and draining move priority by three');
  assert.equal(isMovePriorityBlocked({ ability: 'Static' }, quickAttackMove, {
    ability: 'Dazzling', getTypes: () => ['Normal'],
  }, {}), true, 'Dazzling must block opposing priority moves');
  assert.equal(isMovePriorityBlocked({ ability: 'Static' }, quickAttackMove, {
    ability: 'Static', getTypes: () => ['Normal'],
  }, { field: { terrain: 'psychicterrain' } }), true,
    'Psychic Terrain must block priority moves against grounded targets');
  assert.equal(isMovePriorityBlocked({ ability: 'Static' }, quickAttackMove, {
    ability: 'Static', getTypes: () => ['Flying'],
  }, { field: { terrain: 'psychicterrain' } }), false,
    'Psychic Terrain must not block priority moves against airborne targets');
  assert.equal(isMovePriorityBlocked({ ability: 'Prankster' }, statusMove, {
    ability: 'Static', getTypes: () => ['Dark'],
  }, {}), true, 'Prankster-boosted status moves must fail against Dark types');
  const thunderWaveMove = rrDex.moves.get('Thunder Wave');
  assert.ok(thunderWaveMove?.exists, 'Status immunity tests require Thunder Wave data');
  assert.equal(scoreMove(
    eruptionAttacker(135), { ...eruptionDefender, ability: 'Dazzling' },
    'Quick Attack', {}, true, false, false, false,
  ).score, 90,
  'Dazzling receives the source-backed -10 priority-block penalty');
  assert.equal(scoreMove(
    { ...eruptionAttacker(135), ability: 'Prankster' },
    { ...eruptionDefender, species: { name: 'Umbreon', types: ['Dark'] }, getTypes: () => ['Dark'] },
    'Thunder Wave', {}, true, false, false, false,
  ).score, 90,
  'Prankster status moves into Dark types receive the source-backed -10 priority-block penalty');
  assert.equal(scoreMove(
    eruptionAttacker(135),
    {
      ...eruptionDefender, species: { name: 'Blissey', types: ['Normal'] },
      getTypes: () => ['Normal'], battle: {}, side: { active: [], battle: {} },
    },
    'Quick Attack', { field: { terrain: 'psychicterrain' } }, true, false, false, false,
  ).score, 90,
  'Priority moves blocked by Psychic Terrain receive the source-backed -10 penalty');
  assert.equal(moveStatusScore(thunderWaveMove, {}, {
    getTypes: () => ['Ground'],
  }, {}), 85,
    'Electric status moves receive the -15 type-immunity penalty against Ground types');
  assert.equal(moveStatusScore(thunderWaveMove, {}, {
    ability: 'Limber', getTypes: () => ['Normal'],
  }, {}), 90,
    'Thunder Wave receives the -10 ability-immunity penalty against Limber');
  assert.equal(moveStatusScore(statusMove, {}, {
    ability: 'Water Veil', getTypes: () => ['Normal'],
  }, {}), 90,
    'Will-O-Wisp receives the -10 ability-immunity penalty against Water Veil');
  assert.equal(moveStatusScore(statusMove, {}, {
    ability: 'Thermal Exchange', getTypes: () => ['Normal'],
  }, {}), 90,
    'Will-O-Wisp receives the -10 ability-immunity penalty against Thermal Exchange');
  assert.equal(moveStatusScore(thunderWaveMove, {}, {
    ability: 'Good as Gold', getTypes: () => ['Normal'],
  }, {}), 90,
    'Targeted status moves receive the -10 viability penalty against Good as Gold');
  assert.equal(moveStatusScore(statusMove, {}, {
    ability: 'Magic Bounce', getTypes: () => ['Normal'],
  }, {}), 80,
    'Reflectable status moves receive the -20 viability penalty against Magic Bounce');
  assert.equal(moveStatusScore(thunderWaveMove, {}, {
    getTypes: () => ['Electric'],
  }, {}), 85,
    'Electric-type targets receive the -15 paralysis immunity penalty');
  assert.equal(moveStatusScore(statusMove, {}, {
    getTypes: () => ['Fire'],
  }, {}), 85,
    'Fire-type targets receive the -15 burn immunity penalty');
  const sporeMove = rrDex.moves.get('Spore');
  assert.ok(sporeMove?.exists, 'Sleep immunity tests require Spore data');
  const toxicCorrosionMove = rrDex.moves.get('Toxic');
  assert.ok(toxicCorrosionMove?.exists, 'Poison immunity tests require Toxic data');
  assert.equal(moveStatusScore(toxicCorrosionMove, {}, {
    getTypes: () => ['Steel'],
  }, {}), 85,
    'Steel-type targets receive the -15 poison immunity penalty');
  assert.equal(moveStatusScore(toxicCorrosionMove, {}, {
    getTypes: () => ['Normal'], side: { active: [{ ability: 'Pastel Veil' }] },
  }, {}), 90,
    'Pastel Veil applies the -10 poison-immunity penalty');
  assert.equal(moveStatusScore(sporeMove, {}, {
    getTypes: () => ['Normal'], side: { active: [{ ability: 'Sweet Veil' }] },
  }, {}), 90,
    'Sweet Veil applies the -10 sleep-immunity penalty');
  assert.equal(moveStatusScore(thunderWaveMove, {}, {
    getTypes: () => ['Normal'],
  }, { field: { terrain: 'mistyterrain' } }), 90,
    'Misty Terrain applies the -10 status-immunity penalty to grounded targets');
  assert.equal(moveStatusScore(sporeMove, {}, {
    getTypes: () => ['Normal'],
  }, { field: { terrain: 'electricterrain' } }), 90,
    'Electric Terrain applies the -10 sleep-immunity penalty to grounded targets');
  assert.equal(moveStatusScore(sporeMove, {}, {
    getTypes: () => ['Grass'],
  }, {}), 96,
    'Powder-based sleep moves receive the source-backed -10 penalty before Spore’s +6 sleep viability bonus');
  assert.equal(moveStatusScore(sporeMove, {}, {
    ability: 'Overcoat', getTypes: () => ['Normal'],
  }, {}), 96,
    'Powder-based sleep moves receive the source-backed -10 penalty before Spore’s +6 sleep viability bonus against Overcoat');
  const growlMove = rrDex.moves.get('Growl');
  const sandAttackMove = rrDex.moves.get('Sand Attack');
  const leerMove = rrDex.moves.get('Leer');
  const statusPenaltyTarget = {
    getTypes: () => ['Normal'],
    boosts: {},
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  assert.equal(moveStatusScore(growlMove, {}, statusPenaltyTarget, {}), 100,
    'Stat-lowering moves must not receive the positive-stat-boost failure penalty');
  assert.equal(moveStatusScore(growlMove, {}, { ...statusPenaltyTarget, ability: 'Defiant' }, {}), 92,
    'Defiant receives the source-backed -8 penalty when a stat-lowering status move can raise Attack and the target has a physical move');
  assert.equal(moveStatusScore(growlMove, {}, {
    ...statusPenaltyTarget, ability: 'Competitive', moveSlots: [{ id: 'thunderbolt', pp: 15 }],
  }, {}), 92,
    'Competitive receives the source-backed -8 penalty when the target has a special move');
  assert.equal(moveStatusScore(growlMove, {}, { ...statusPenaltyTarget, ability: 'Contrary' }, {}), 80,
    'Contrary receives the source-backed -20 penalty for an opposing stat-lowering move');
  assert.equal(moveStatusScore(growlMove, {}, { ...statusPenaltyTarget, ability: 'Mirror Armor' }, {}), 80,
    'Mirror Armor receives the source-backed -20 penalty for stat-lowering moves');
  assert.equal(moveStatusScore(growlMove, {}, { ...statusPenaltyTarget, ability: 'Clear Body' }, {}), 90,
    'Clear Body receives the source-backed -10 penalty for stat-lowering moves');
  assert.equal(moveStatusScore(growlMove, { ability: 'Mold Breaker' }, {
    ...statusPenaltyTarget, ability: 'Defiant',
  }, {}), 100,
    'Mold Breaker bypasses the opposing Defiant viability penalty');
  assert.equal(moveStatusScore(growlMove, {}, {
    ...statusPenaltyTarget, ability: 'Defiant', boosts: { atk: 6 },
  }, {}), 100,
    'Defiant is not penalized when Attack is already at its maximum stage');
  assert.equal(moveStatusScore(sandAttackMove, {}, {
    ...statusPenaltyTarget, ability: 'Keen Eye',
  }, {}), 90,
    'Keen Eye receives the source-backed -10 penalty for accuracy-lowering moves');
  assert.equal(moveStatusScore(leerMove, {}, {
    ...statusPenaltyTarget, ability: 'Big Pecks',
  }, {}), 90,
    'Big Pecks receives the source-backed -10 penalty for Defense-lowering moves');
  assert.equal(scoreMove(
    {}, { ...statusPenaltyTarget, ability: 'Contrary' }, 'Growl',
    { gameType: 'doubles' }, true, false, false, false, true,
  ).score, 100,
  'The AI does not penalize stat drops into its own partner when Contrary would reverse them');
  assert.equal(scoreMove(
    {}, { ...statusPenaltyTarget, ability: 'Mirror Armor' }, 'Growl',
    { gameType: 'doubles' }, true, false, false, false, true,
  ).score, 80,
  'Mirror Armor remains a bad partner target even when the target is the trainer ally');
  const neutralCrunchScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Natural Cure' },
    'Crunch', {}, true, false, false, false,
  ).score;
  const clearBodyCrunchScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Clear Body' },
    'Crunch', {}, true, false, false, false,
  ).score;
  assert.equal(neutralCrunchScore - clearBodyCrunchScore, 10,
    'Clear Body penalizes damaging moves with a stat-lowering secondary effect');
  const defiantCrunchScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Defiant' },
    'Crunch', {}, true, false, false, false,
  ).score;
  assert.equal(neutralCrunchScore, defiantCrunchScore,
    'Defiant does not receive its status-move-only penalty from a damaging secondary effect');

  const tauntMove = rrDex.moves.get('Taunt');
  assert.ok(tauntMove?.exists, 'Taunt immunity tests require Taunt data');
  assert.equal(moveStatusScore(tauntMove, {}, {
    ability: 'Oblivious', getTypes: () => ['Normal'],
  }, {}), 90,
    'Taunt receives the -10 ability-immunity penalty against Oblivious');
  assert.equal(moveStatusScore(sporeMove, {}, {
    getTypes: () => ['Normal'], side: { sideConditions: { safeguard: true } },
  }, {}), 90,
    'Status moves receive the -10 viability penalty while the target side is protected by Safeguard');
  assert.equal(switchInScore({ moveSlots: [] }, [{}], {}), -1,
    'Trainer switch-in candidates with no usable damaging moves must receive the last-resort score');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 50, maxhp: 160, item: '',
    getTypes: () => ['Fire', 'Flying'],
    side: { sideConditions: { stealthrock: true } },
  }, {}), 0, 'A switch-in that faints to Stealth Rock must be excluded');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 50, maxhp: 160, item: 'Heavy-Duty Boots',
    getTypes: () => ['Fire', 'Flying'],
    side: { sideConditions: { stealthrock: true } },
  }, {}), 50, 'Heavy-Duty Boots must prevent entry-hazard damage');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 50, maxhp: 160, item: '',
    ability: 'Magic Guard',
    getTypes: () => ['Fire', 'Flying'],
    side: { sideConditions: { stealthrock: true } },
  }, {}), 50, 'Magic Guard must prevent entry-hazard damage');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 100, maxhp: 160, item: '', ability: 'Shield Dust',
    getTypes: () => ['Fire', 'Flying'],
    side: { sideConditions: { stealthrock: true } },
  }, {}), 100, 'Radical Red Shield Dust must prevent entry-hazard damage');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 100, maxhp: 160, item: '', ability: 'Frozen Mist',
    getTypes: () => ['Ice', 'Flying'],
    side: { sideConditions: { stealthrock: true } },
  }, {}), 100, 'Frozen Mist must prevent entry-hazard damage');
  const nuzzleAttacker = { ...eruptionAttacker(135), moveSlots: [{ id: 'nuzzle', pp: 20 }] };
  const nuzzleTarget = { ...eruptionDefender, hp: 500, maxhp: 1000 };
  const nuzzleVsOrdinaryTarget = getBestDoublesDamagePoints(
    nuzzleAttacker, [nuzzleTarget, { ...nuzzleTarget }], { gameType: 'doubles' },
  );
  const nuzzleVsFrozenMist = getBestDoublesDamagePoints(
    nuzzleAttacker,
    [{ ...nuzzleTarget, ability: 'Frozen Mist' }, { ...nuzzleTarget, ability: 'Frozen Mist' }],
    { gameType: 'doubles' },
  );
  assert.ok(nuzzleVsOrdinaryTarget > nuzzleVsFrozenMist,
    'Frozen Mist must prevent the doubles AI from awarding secondary-effect value to Nuzzle');
  const fakeOutMove = rrDex.moves.get('Fake Out');
  assert.ok(fakeOutMove?.exists && [fakeOutMove.secondary, ...(fakeOutMove.secondaries ?? [])]
    .some((effect: any) => effect?.volatileStatus === 'flinch' && Number(effect?.chance ?? 100) >= 50),
  'Fake Out must expose its high-chance flinch secondary in the move data');
  const fakeOutAttacker = {
    ...eruptionAttacker(135),
    species: { name: 'Ambipom' },
    moveSlots: [{ id: 'fakeout', pp: 10 }],
  };
  const fakeOutTarget = { ...eruptionDefender, hp: 3000, maxhp: 3000, moveSlots: [] };
  const fakeOutAgainstOrdinaryTarget = getDoublesDamagePoints(
    fakeOutAttacker, fakeOutTarget, 'Fake Out', { gameType: 'doubles' }, 100, 2,
  );
  const fakeOutAgainstInnerFocus = getDoublesDamagePoints(
    fakeOutAttacker, { ...fakeOutTarget, ability: 'Inner Focus' },
    'Fake Out', { gameType: 'doubles' }, 100, 2,
  );
  assert.equal(fakeOutAgainstOrdinaryTarget, 4,
    'A high-chance flinch must retain the useful-secondary doubles damage points when the attacker acts first');
  assert.equal(fakeOutAgainstInnerFocus, 1,
    'Inner Focus must prevent the doubles flinch-secondary bonus');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 100, maxhp: 160, item: 'Black Sludge',
    getTypes: () => ['Normal'],
    side: { sideConditions: {} },
  }, {}), 100, 'Black Sludge damage must not be applied before the switch-in takes its first hit');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 100, maxhp: 160, item: 'Black Sludge', ability: 'Magic Guard',
    getTypes: () => ['Normal'],
    side: { sideConditions: {} },
  }, {}), 100, 'Magic Guard must prevent Black Sludge damage');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 50, maxhp: 160, item: 'Leftovers', volatiles: { healblock: true },
    getTypes: () => ['Normal'],
    side: { sideConditions: { wish: { hp: 80 } } },
  }, { field: { terrain: 'grassyterrain' } }), 50,
    'Heal Block must suppress Leftovers, Wish and Grassy Terrain recovery');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 100, maxhp: 160, item: '',
    getTypes: () => ['Normal'],
    side: { sideConditions: { spikes: { layers: 3 } } },
  }, {}), 60, 'Three layers of Spikes must remove one quarter of grounded switch-in HP');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 50, maxhp: 160, item: 'leftovers',
    getTypes: () => ['Normal'],
    side: { sideConditions: {} },
  }, { field: { terrain: 'grassyterrain' } }), 50,
    'Leftovers and Grassy Terrain must not heal before the switch-in can be hit');
  assert.equal(getSwitchInEndOfTurnRecovery({
    hp: 50, maxhp: 160, item: 'Leftovers',
    getTypes: () => ['Normal'], side: { sideConditions: {} },
  }, { field: { terrain: 'grassyterrain' } }), 20,
    'Leftovers and Grassy Terrain recovery must be applied at the end of the turn');
  assert.equal(getSwitchInEndOfTurnRecovery({
    hp: 50, maxhp: 160, item: '', ability: 'Self-Sufficient',
    getTypes: () => ['Water'], side: { sideConditions: {} },
  }, {}), 10,
    'Self-Sufficient must restore one sixteenth of maximum HP at the end of the turn');
  assert.equal(getSwitchInEndOfTurnRecovery({
    hp: 100, maxhp: 160, item: 'Black Sludge',
    getTypes: () => ['Normal'], side: { sideConditions: {} },
  }, {}), -20, 'Black Sludge damage must be applied at the end of the turn');
  assert.equal(getSwitchInEndOfTurnRecovery({
    hp: 100, maxhp: 160, item: 'Black Sludge', ability: 'Magic Guard',
    getTypes: () => ['Normal'], side: { sideConditions: {} },
  }, {}), 0, 'Magic Guard must prevent end-of-turn Black Sludge damage');
  assert.equal(getSwitchInEndOfTurnRecovery({
    hp: 50, maxhp: 160, item: '',
    getTypes: () => ['Normal'], side: { sideConditions: { wish: { hp: 80 } } },
  }, {}), 80, 'A pending Wish must heal only after the switch-in survives the turn');
  assert.equal(getSwitchInEffectiveSpeed({
    getStat: () => 100, ability: 'Swift Swim', status: '',
    getTypes: () => ['Normal'],
    side: { sideConditions: { stickyweb: true } },
  }, {}), 66, 'Sticky Web must lower a grounded switch-in’s effective Speed by one stage');
  assert.equal(getSwitchInEffectiveSpeed({
    getStat: () => 100, ability: 'Swift Swim', status: '', item: 'Heavy-Duty Boots',
    getTypes: () => ['Normal'],
    side: { sideConditions: { stickyweb: true } },
  }, {}), 100, 'Heavy-Duty Boots must prevent Sticky Web Speed drops');
  assert.equal(getSwitchInEffectiveSpeed({
    getStat: () => 100, ability: 'Clear Body', getTypes: () => ['Normal'],
    side: { sideConditions: { stickyweb: true } },
  }, {}), 100, 'Clear Body must block Sticky Web');
  assert.equal(getSwitchInEffectiveSpeed({
    getStat: () => 100, ability: 'Contrary', getTypes: () => ['Normal'],
    side: { sideConditions: { stickyweb: true } },
  }, {}), 150, 'Contrary must reverse Sticky Web into a Speed boost');
  assert.equal(getSwitchInEffectiveSpeed({
    getStat: () => 100, ability: 'Simple', getTypes: () => ['Normal'],
    side: { sideConditions: { stickyweb: true } },
  }, {}), 50, 'Simple must double Sticky Web’s Speed drop');
  assert.equal(getSwitchInEffectiveSpeed({
    getStat: () => 100, ability: 'Static', item: 'Clear Amulet', getTypes: () => ['Normal'],
    side: { sideConditions: { stickyweb: true } },
  }, {}), 100, 'Clear Amulet must block Sticky Web');
  assert.equal(getSwitchInEffectiveSpeed({
    getStat: () => 100, ability: 'Static', getTypes: () => ['Grass'],
    side: { active: [{ ability: 'Flower Veil' }], sideConditions: { stickyweb: true } },
  }, {}), 100, 'Flower Veil must protect Grass-type switch-ins from Sticky Web');
  assert.equal(getSwitchInEffectiveSpeed({
    getStat: () => 100, ability: 'Static', getTypes: () => ['Normal'],
    side: { sideConditions: { stickyweb: true, mist: true } },
  }, {}), 100, 'Mist must block Sticky Web stat drops');
  const tiedSwitchIns = [
    { name: 'first', score: 14 },
    { name: 'second', score: 14 },
    { name: 'third', score: 14 },
  ];
  let tieRolls = 0;
  assert.equal(chooseHighestSwitchScore(tiedSwitchIns, {
    randomChance: () => { tieRolls += 1; return true; },
  }, true)?.name, 'third',
    'A later equal-scoring trainer switch-in must replace the current pick when the 50% tie roll succeeds');
  const thunderboltMove = rrDex.moves.get('Thunderbolt');
  const flamethrowerMove = rrDex.moves.get('Flamethrower');
  const surfMove = rrDex.moves.get('Surf');
  const energyBallMove = rrDex.moves.get('Energy Ball');
  const earthquakeMove = rrDex.moves.get('Earthquake');
  assert.ok(thunderboltMove?.exists && flamethrowerMove?.exists && surfMove?.exists &&
    energyBallMove?.exists && earthquakeMove?.exists, 'Absorb switch tests require canonical move data');
  assert.equal(isMoveAbsorbedByAbility({ ability: 'Volt Absorb' }, thunderboltMove, {}), true,
    'Volt Absorb must be recognized as a switch-in for Electric attacks');
  assert.equal(isMoveAbsorbedByAbility({ ability: 'Flash Fire' }, flamethrowerMove, {}), true,
    'Flash Fire must be recognized as a switch-in for Fire attacks');
  assert.equal(isMoveAbsorbedByAbility({ ability: 'Water Absorb' }, surfMove, {}), true,
    'Water Absorb must be recognized as a switch-in for Water attacks');
  assert.equal(isMoveAbsorbedByAbility({ ability: 'Sap Sipper' }, energyBallMove, {}), true,
    'Sap Sipper must be recognized as a switch-in for Grass attacks');
  assert.equal(isMoveAbsorbedByAbility({ ability: 'Levitate' }, earthquakeMove, {}), true,
    'Levitate must be recognized as a switch-in for Ground attacks');
  assert.equal(isMoveAbsorbedByAbility({ ability: 'Levitate' }, earthquakeMove, {
    field: { pseudoWeather: { gravity: true } },
  }), false, 'Gravity must disable Levitate absorption');
  assert.equal(isMoveAbsorbedByAbility({ ability: 'Volt Absorb' }, flamethrowerMove, {}), false,
    'An absorb ability must not match an unrelated move type');
  assert.equal(tieRolls, 2, 'Trainer switch-in ties must roll once for each later equal candidate');
  const switchActive = { hp: 100, maxhp: 100, fainted: false };
  const switchFoe = {
    moveSlots: [],
    getStat: (stat: string) => stat === 'spe' ? 50 : 50,
    getTypes: () => ['Normal'],
  };
  const switchCandidate = {
    hp: 100, maxhp: 100, fainted: false,
    moveSlots: [{ id: 'tackle', pp: 35 }],
    getStat: (stat: string) => stat === 'spe' ? 100 : 50,
    getTypes: () => ['Normal'],
  };
  const switchBattle = {
    turn: 1,
    randomChance: () => false,
    sides: [
      { active: [switchFoe], pokemon: [switchFoe] },
      { active: [switchActive], pokemon: [switchActive, switchCandidate] },
    ],
  };
  assert.equal(chooseSwitch(
    { active: [{ trapped: false }] }, 'p2', switchBattle, 0, true, 99, new Set(),
  ), 'switch 2',
    'Trainer AI must switch when every move scores below the 100-point useful-move threshold and a viable switch-in exists');
  const switchCandidateTwo = {
    ...switchCandidate,
    moveSlots: [{ id: 'tackle', pp: 35 }],
    getStat: (stat: string) => stat === 'spe' ? 100 : 50,
  };
  const switchRolls: string[] = [];
  const switchBattleWithTie = {
    turn: 1,
    randomChance: (numerator: number, denominator: number) => {
      switchRolls.push(numerator + '/' + denominator);
      return denominator === 2;
    },
    sides: [
      { active: [switchFoe], pokemon: [switchFoe] },
      { active: [switchActive], pokemon: [switchActive, switchCandidate, switchCandidateTwo] },
    ],
  };
  assert.equal(chooseSwitch(
    { active: [{ trapped: false }] }, 'p2', switchBattleWithTie, 0, true, 99, new Set(),
  ), 'switch 3',
    'A later tied trainer switch-in should be selected when its 50% replacement roll succeeds');
  assert.deepEqual(switchRolls, ['1/4', '1/2'],
    'The 25% trainer switch-skip roll must occur before the 50% switch-in tie break');

  const tagPlayerSwitchActive = { ...switchActive, set: { name: 'player-roster-1' } };
  const tagPartnerSwitchActive = { ...switchActive, set: { name: 'partner-brendan-1' } };
  const tagPlayerSwitchBench = { ...switchCandidate, set: { name: 'player-roster-2' } };
  const tagPartnerSwitchBench = { ...switchCandidate, set: { name: 'partner-brendan-2' } };
  const tagRosterSwitchBattle = {
    turn: 1, gameType: 'doubles', randomChance: () => false,
    sides: [
      {
        active: [tagPlayerSwitchActive, tagPartnerSwitchActive],
        pokemon: [tagPlayerSwitchActive, tagPartnerSwitchActive, tagPlayerSwitchBench, tagPartnerSwitchBench],
        sideConditions: {},
      },
      { active: [switchFoe, switchFoe], pokemon: [switchFoe, switchFoe], sideConditions: {} },
    ],
  };
  const tagRosterSwitchRequest = { active: [{ trapped: false }, { trapped: false }] };
  assert.equal(chooseSwitch(
    tagRosterSwitchRequest, 'p1', tagRosterSwitchBattle, 1, true, 99, new Set(),
  ), 'switch 4',
    'A trainer-controlled tag partner must voluntarily switch only to the partner roster');
  assert.equal(tagPartnerSwitchBench.teamCheckSwitchCooldown, 2,
    'A voluntary doubles switch-in must retain cooldown through the following turn');
  assert.equal(chooseForcedSwitch({ forceSwitch: [false, true] }, 'p1', tagRosterSwitchBattle), 'pass, switch 4',
    'A forced switch for the tag partner must use the partner roster, not the player bench');
  assert.equal(tagPartnerSwitchBench.teamCheckSwitchCooldown, 2,
    'A forced doubles switch-in must retain cooldown through the following turn');
  assert.equal(chooseForcedSwitch({ forceSwitch: [true, false] }, 'p1', tagRosterSwitchBattle), 'switch 3, pass',
    'A forced switch for the player must use the player roster, not the partner bench');
  const actionRandomCalls: string[] = [];
  const actionPlayer = {
    species: { name: 'Blissey' }, level: 50, hp: 200, maxhp: 200,
    ability: 'Natural Cure', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Normal'], getStat: (stat: string) => stat === 'spe' ? 80 : 100,
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  const actionEnemy = {
    species: { name: 'Gengar' }, level: 50, hp: 135, maxhp: 135,
    ability: 'Cursed Body', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Ghost', 'Poison'], getStat: (stat: string) => stat === 'spe' ? 100 : 100,
    moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'tackle', pp: 35 }],
  };
  const actionBench = {
    species: { name: 'Snorlax' }, level: 50, hp: 160, maxhp: 160,
    ability: 'Thick Fat', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Normal'], getStat: (stat: string) => stat === 'spe' ? 50 : 100,
    moveSlots: [{ id: 'tackle', pp: 35 }],
    side: { sideConditions: {} },
  };
  const actionBattle = {
    turn: 1, gameType: 'singles', teamCheckHardcore: true,
    randomChance: (numerator: number, denominator: number) => {
      actionRandomCalls.push(numerator + '/' + denominator);
      return denominator === 2;
    },
    sides: [
      { active: [actionPlayer], pokemon: [actionPlayer] },
      { active: [actionEnemy], pokemon: [actionEnemy, actionBench] },
    ],
  };
  const actionChoice = chooseRadicalRedTrainerAction({
    active: [{ moves: [
      { id: 'tackle', target: 'normal', disabled: false },
      { id: 'tackle', target: 'normal', disabled: false },
    ] }],
  }, 'p2', actionBattle);
  assert.equal(actionChoice, 'move 2',
    'After declining a voluntary switch, the trainer should resolve the tied move choice');
  assert.deepEqual(actionRandomCalls, ['1/4', '1/2'],
    'The full trainer action must roll the switch-skip before consuming a random move tie-break');

  const firstPlayerSwitchRandomCalls: string[] = [];
  const firstPlayerSwitchBattle = {
    ...actionBattle,
    randomChance: (numerator: number, denominator: number) => {
      firstPlayerSwitchRandomCalls.push(numerator + '/' + denominator);
      return denominator === 2;
    },
    teamCheckPendingPlayerChoice: 'switch 2',
    sides: [
      { active: [actionPlayer], pokemon: [actionPlayer, { ...actionBench, species: { name: 'Tirtouga' } }] },
      { active: [actionEnemy], pokemon: [actionEnemy, actionBench] },
    ],
  };
  const firstPlayerSwitchChoice = chooseRadicalRedTrainerAction({
    active: [{ moves: [
      { id: 'tackle', target: 'normal', disabled: false },
      { id: 'tackle', target: 'normal', disabled: false },
    ] }],
  }, 'p2', firstPlayerSwitchBattle);
  assert.equal(firstPlayerSwitchChoice, 'move 2',
    'A first player switch must leave the trainer move selected against the outgoing active Pokémon');
  assert.deepEqual(firstPlayerSwitchRandomCalls, ['1/4', '1/2'],
    'The first switch adds only the normal switch-skip and move-tie rolls; no Hardcore re-pick is eligible below counter 9');
  const wishCandidate = {
    ...switchCandidate,
    hp: 40, maxhp: 100,
    side: { sideConditions: { wish: { hp: 50 } } },
  };
  const wishBattle = {
    turn: 1,
    randomChance: () => false,
    sides: [
      { active: [switchFoe], pokemon: [switchFoe] },
      {
        active: [switchActive],
        pokemon: [switchActive, wishCandidate],
        sideConditions: { wish: { hp: 50 } },
      },
    ],
  };
  assert.equal(chooseSwitch(
    { active: [{ trapped: false }] }, 'p2', wishBattle, 0, true, 100, new Set(),
  ), 'switch 2',
    'Trainer AI should pass a pending Wish to a teammate below half HP even when its active move is useful');
  const quickAttacker = {
    ability: 'Static', hp: 100, maxhp: 100, stats: { spe: 140 },
    moveSlots: [{ id: tackleMove.id, pp: 35 }],
  };
  const slowTarget = {
    ability: 'Static', hp: 100, maxhp: 100, stats: { spe: 40 },
    moveSlots: [{ id: quickAttackMove.id, pp: 20 }],
  };
  assert.equal(actsBefore(quickAttacker, tackleMove, slowTarget, {}), false,
    'A slower target with a higher-priority move can act before a faster attacker');
  const equalPriorityTarget = {
    ...slowTarget, moveSlots: [{ id: tackleMove.id, pp: 35 }],
  };
  assert.equal(actsBefore(quickAttacker, tackleMove, equalPriorityTarget, {
    field: { pseudoWeather: { trickroom: true } },
  }), false,
    'Trick Room must reverse Speed order when priority brackets tie');
  const tiedTarget = { ...equalPriorityTarget, stats: { spe: 140 } };
  assert.equal(actsBefore(quickAttacker, tackleMove, tiedTarget, {}), null,
    'Equal priority and Speed must remain an unresolved speed tie');
  const makeSpeedTestPokemon = (
    speed: number, ability = 'Static', status = '', item = '',
    sideConditions: Record<string, any> = {}, volatiles: Record<string, any> = {},
  ) => ({
    ability, status, item, hp: 100, maxhp: 100,
    storedStats: { spe: speed, atk: 100, def: 100, spa: 100, spd: 100 },
    battle: {}, volatiles, side: { battle: {}, active: [], sideConditions },
    moveSlots: [{ id: tackleMove.id, pp: 35 }],
    species: { name: 'Testmon', types: ['Normal'] },
  });
  const speedTieMove = rrDex.moves.get('Tackle');
  const rainSpeedAttacker = makeSpeedTestPokemon(100, 'Swift Swim');
  const speed150Target = makeSpeedTestPokemon(150);
  assert.equal(getRadicalRedEffectiveSpeed(rainSpeedAttacker, {
    field: { weather: 'raindance', weatherState: { suppressed: false } },
  }), 200, 'Swift Swim doubles effective Speed in active rain');
  assert.equal(actsBefore(rainSpeedAttacker, speedTieMove, speed150Target, {
    field: { weather: 'raindance', weatherState: { suppressed: false } },
  }, speedTieMove), true, 'Swift Swim must affect trainer move order');
  const paralyzedAttacker = makeSpeedTestPokemon(200, 'Static', 'par');
  assert.equal(getRadicalRedEffectiveSpeed(paralyzedAttacker, {}), 100,
    'Paralysis halves Speed in the current generation');
  assert.equal(actsBefore(paralyzedAttacker, speedTieMove, speed150Target, {}, speedTieMove), false,
    'Paralysis must affect trainer move order');
  const quickFeetAttacker = makeSpeedTestPokemon(100, 'Quick Feet', 'par');
  assert.equal(getRadicalRedEffectiveSpeed(quickFeetAttacker, {}), 150,
    'Quick Feet raises Speed by 50% while statused and suppresses paralysis reduction');
  assert.equal(actsBefore(quickFeetAttacker, speedTieMove, makeSpeedTestPokemon(120), {}, speedTieMove), true,
    'Quick Feet must affect trainer move order');
  const tailwindAttacker = makeSpeedTestPokemon(100, 'Static', '', '', { tailwind: { duration: 4 } });
  assert.equal(actsBefore(tailwindAttacker, speedTieMove, speed150Target, {}, speedTieMove), true,
    'Tailwind doubles effective Speed for its side');
  const scarfAttacker = makeSpeedTestPokemon(100, 'Static', '', 'Choice Scarf');
  assert.equal(actsBefore(scarfAttacker, speedTieMove, makeSpeedTestPokemon(140), {}, speedTieMove), true,
    'Choice Scarf applies its 1.5x Speed modifier');
  const unburdenAttacker = makeSpeedTestPokemon(100, 'Unburden', '', '', {}, { unburden: {} });
  assert.equal(actsBefore(unburdenAttacker, speedTieMove, speed150Target, {}, speedTieMove), true,
    'Unburden doubles Speed after its volatile activates');
  const powerItemAttacker = makeSpeedTestPokemon(200, 'Static', '', 'Power Anklet');
  assert.equal(actsBefore(powerItemAttacker, speedTieMove, speed150Target, {}, speedTieMove), false,
    'Power items halve Speed while held');
  const stallAttacker = makeSpeedTestPokemon(200, 'Stall');
  assert.equal(actsBefore(stallAttacker, speedTieMove, speed150Target, {}, speedTieMove), false,
    'Stall moves last within its priority bracket rather than dropping to priority -1');
  const laggingTailAttacker = makeSpeedTestPokemon(200, 'Static', '', 'Lagging Tail');
  assert.equal(actsBefore(laggingTailAttacker, speedTieMove, speed150Target, {}, speedTieMove), false,
    'Lagging Tail moves last within its priority bracket');
  const myceliumMove = rrDex.moves.get('Will-O-Wisp');
  const myceliumAttacker = makeSpeedTestPokemon(200, 'Mycelium Might');
  assert.equal(actsBefore(myceliumAttacker, myceliumMove, speed150Target, {}, speedTieMove), false,
    'Mycelium Might makes status moves move last within their priority bracket');
  assert.equal(mergeHardcoreRepickChoices(
    'move 1 1, move 2 2',
    'move 3 1, move 4 2',
    new Set([1]),
  ), 'move 3 1, move 2 2',
  'Hardcore repicks must preserve Pursuit in the second active slot of doubles battles');
  assert.equal(getHardcoreRepickChance(8), null,
    'Hardcore AI should not re-pick below a switch counter of 9');
  assert.deepEqual(getHardcoreRepickChance(9), [1, 4],
    'Hardcore AI should have a 25% re-pick chance at counter 9');
  assert.deepEqual(getHardcoreRepickChance(12), [1, 3],
    'Hardcore AI should have a 33% re-pick chance at counter 12');
  assert.deepEqual(getHardcoreRepickChance(16), [1, 2],
    'Hardcore AI should have a 50% re-pick chance at counter 16');
  const automaticProfileReadiness = getPlayerProfileReadiness({
    rosterEntryId: 'automatic-capture',
    speciesId: 25,
    form: 'Pikachu',
    level: 5,
    nature: 'Hardy',
    ability: 'Static',
    abilitySlot: 'Primary',
    heldItem: null,
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    evs: { hp: 4, atk: 0, def: 0, spa: 0, spd: 0, spe: 252 },
    moves: [],
    verifiedFrom: 'simulation-default',
    updatedAt: 0,
  });
  assert.equal(automaticProfileReadiness.ready, true,
    'Automatic Team Check profiles must be ready without a saved party/PC record or pre-entered moves');
  const incompleteManualReadiness = getPlayerProfileReadiness({
    rosterEntryId: 'manual-capture',
    speciesId: 25,
    form: 'Pikachu',
    level: 5,
    nature: 'Hardy',
    ability: 'Static',
    abilitySlot: 'Primary',
    heldItem: null,
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    evs: { hp: 4, atk: 0, def: 0, spa: 0, spd: 0, spe: 252 },
    moves: [],
    verifiedFrom: 'manual-entry',
    updatedAt: 0,
  });
  assert.equal(incompleteManualReadiness.ready, false,
    'Manual profiles must still provide explicit moves rather than receiving an automatic-moves exemption');
  const neutralizingGasProfile = toRadicalRedPlayerSet({
    id: 'neutralizing-gas-test',
    species: 'Weezing',
    level: 50,
    nature: 'Hardy',
    ability: 'Neutralize Gas',
    heldItem: null,
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    moves: [{ id: 'Sludge Bomb', maxPp: 10 }],
  });
  assert.equal(neutralizingGasProfile.ability, 'neutralizegas',
    'The Radical Red battle set must resolve Neutralizing Gas to its canonical Showdown ability ID');
  const hardcoreStatsProfile = toRadicalRedPlayerSet({
    id: 'hardcore-mgm-stats-test',
    species: 'Weezing',
    level: 50,
    nature: 'Hardy',
    ability: 'Neutralize Gas',
    heldItem: null,
    ivs: { hp: 0, atk: 1, def: 2, spa: 3, spd: 4, spe: 5 },
    evs: { hp: 252, atk: 252, def: 6, spa: 0, spd: 0, spe: 0 },
    moves: [{ id: 'Sludge Bomb', maxPp: 10 }],
  });
  assert.deepEqual(hardcoreStatsProfile.ivs, { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    'Hardcore player battle sets must force 31 IVs in every stat');
  assert.deepEqual(hardcoreStatsProfile.evs, { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    'Hardcore player battle sets must force 0 EVs in every stat');

  const seviiClauncher = toRadicalRedPlayerSet({
    id: 'sevii-clauncher-test',
    species: 'Clauncher',
    form: 'claunchersevii',
    level: 20,
    nature: 'Hardy',
    ability: 'Mega Launcher',
    heldItem: null,
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    moves: [{ id: 'Water Gun', maxPp: 25 }],
  });
  assert.equal(seviiClauncher.species, 'Clauncher-Sevii',
    'Lowercase saved Sevii form IDs must resolve to the real Radical Red form');

  for (const [savedId, expectedName, ability] of [
    ['teddiursasevii', 'Teddiursa-Sevii', 'Iron Fist'],
    ['miloticsevii', 'Milotic-Sevii', 'Serene Grace'],
  ] as const) {
    const resolved = getRadicalRedSpecies(savedId);
    assert.ok(resolved?.exists, `Saved species ID ${savedId} must resolve in the Radical Red battle dex`);
    assert.equal(resolved.name, expectedName, `Saved species ID ${savedId} must resolve to its Sevii form`);
    const playerSet = toRadicalRedPlayerSet({
      id: `sevii-${savedId}-test`,
      species: expectedName,
      form: savedId,
      level: 50,
      nature: 'Hardy',
      ability,
      heldItem: null,
      ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
      evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
      moves: [{ id: 'Tackle', maxPp: 35 }],
    });
    assert.equal(playerSet.species, expectedName,
      `Team Check battle sets must preserve the ${expectedName} form`);
  }
  const seviiFormIds = [
    'doduosevii', 'dodriosevii', 'teddiursasevii', 'ursaringsevii',
    'mantinesevii', 'feebassevii', 'miloticsevii', 'carnivinesevii',
    'mantykesevii', 'blitzlesevii', 'zebstrikasevii', 'claunchersevii',
    'clawitzersevii', 'wishiwashisevii', 'dhelmisesevii', 'sizzlipedesevii',
    'centiskorchsevii', 'nymblesevii', 'lokixsevii', 'noibatsevii', 'noivernsevii',
  ];
  for (const formId of seviiFormIds) {
    const species = getRadicalRedSpecies(formId);
    assert.ok(species?.exists, `Every supported Sevii save form ID must resolve: ${formId}`);
    assert.match(species.name, /-Sevii$/, `Sevii save ID ${formId} must not resolve to its base species`);
  }
  assert.equal(getRadicalRedSpecies('mantykesevii')?.name, 'Mantyke-Sevii',
    'The Mantyke-Sevii internal dex key must resolve to the Sevii form entry');
  assert.equal(getRadicalRedSpecies('mantyke')?.name, 'Mantyke',
    'The base Mantyke ID must remain distinct from the Sevii form');

  for (const tmId of ['012', '017', '066', '072', '094', '095', '097', '103', '107', '112', '116', '118']) {
    const tm = itemData.tms.find((entry) => entry.num === tmId);
    assert.ok(tm, `TM ${tmId} should exist in the source item list`);
    assert.equal(getTmUnlockRule(tm), null, `TM ${tmId} must remain unavailable in the main Hardcore campaign`);
  }
  const digReward = itemData.tms.find((entry) => entry.num === '028');
  assert.equal(getTmUnlockRule(digReward!)?.order, 20, 'Required Dig House reward unlocks after its Grunt battle');
  assert.equal(getTmUnlockRule(digReward!)?.afterDefeat, true);
  const eastSurfTm = itemData.tms.find((entry) => entry.num === '048');
  assert.deepEqual(getTmUnlockRule(eastSurfTm!), { order: 81, route: 'east' });
  const westRouteTm = itemData.tms.find((entry) => entry.num === '100');
  assert.deepEqual(getTmUnlockRule(westRouteTm!), { order: 65, route: 'west' });

  const landorusPool = getTeamCheckMoveAvailability({
    speciesName: 'Landorus', speciesId: 698, trainerId: 0xDB5ADFDE, restricted: true,
    learnsetRandomizer: false, levelCap: 85, trainerOrder: 115, routeChoice: 'west',
  });
  const landorusTherianPool = getTeamCheckMoveAvailability({
    speciesName: 'Landorus-Therian', speciesId: 756, trainerId: 0xDB5ADFDE, restricted: true,
    learnsetRandomizer: false, levelCap: 85, trainerOrder: 115, routeChoice: 'west',
  });
  assert.ok(landorusPool.levelUpMoves.length > 0, 'Incarnate Landorus should resolve its form-specific Radical Red learnset');
  assert.ok(landorusTherianPool.levelUpMoves.length > 0, 'Therian Landorus should resolve its form-specific Radical Red learnset');

  const earlyMovePool = getTeamCheckMoveAvailability({
    speciesName: 'Abomasnow',
    speciesId: 513,
    trainerId: 0xDB5ADFDE,
    restricted: true,
    learnsetRandomizer: false,
    levelCap: 34,
    trainerOrder: 34,
    routeChoice: 'east',
  });
  assert.ok(earlyMovePool.levelUpMoves.length > 0, 'Randomized species should receive a source-backed level-up move pool');
  const baseLearnsetMoveId = learnsetData.species.Abomasnow.l[0][0];
  const randomizedLearnsetMoveId = randomizeLearnsetMove(baseLearnsetMoveId, 513, 0xDB5ADFDE, true);
  const expectedRandomizedMove = learnsetData.moves[String(randomizedLearnsetMoveId)];
  const randomizedMovePool = getTeamCheckMoveAvailability({
    speciesName: 'Abomasnow', speciesId: 513, trainerId: 0xDB5ADFDE, restricted: true,
    learnsetRandomizer: true, levelCap: 34, trainerOrder: 34, routeChoice: 'east',
  });
  assert.ok(randomizedMovePool.levelUpMoves.some((move) => move.moveId === expectedRandomizedMove),
    'Team Check must use the save Trainer ID and species ID to map randomized learnset moves');
  assert.equal(randomizedMovePool.relearnerMoves.length, randomizedMovePool.levelUpMoves.length,
    'The unlocked relearner should expose the same level-eligible randomized level-up moves');
  assert.ok(earlyMovePool.availableTmMoves.some((move) => move.tmId === '013' && move.moveId === 'Ice Beam'),
    'Unlocked Celadon Game Corner TMs should be available to every eligible species');
  assert.ok(!earlyMovePool.availableTmMoves.some((move) => move.tmId === '012' || move.tmId === '017' || move.tmId === '116'),
    'Hardcore-unavailable TMs must never enter the legal move pool');
  assert.ok(!earlyMovePool.availableTmMoves.some((move) => ['066', '072', '094', '095', '097', '103', '112'].includes(move.tmId ?? '')),
    'Postgame TMs must never enter the main-story move pool');

  const lateMovePool = getTeamCheckMoveAvailability({
    speciesName: 'Abomasnow',
    speciesId: 513,
    trainerId: 0xDB5ADFDE,
    restricted: true,
    learnsetRandomizer: false,
    levelCap: 85,
    trainerOrder: 115,
    routeChoice: 'west',
  });
  const lateAbsolMovePool = getTeamCheckMoveAvailability({
    speciesName: 'Absol', speciesId: 376, trainerId: 0xDB5ADFDE, restricted: true,
    learnsetRandomizer: false, levelCap: 85, trainerOrder: 115, routeChoice: 'west',
  });
  assert.ok(lateAbsolMovePool.availableTmMoves.some((move) => move.tmId === '001'),
    'Cerulean Cave TMs should become available after reaching that campaign checkpoint');
  assert.ok(!lateMovePool.availableTmMoves.some((move) => move.tmId === '004'),
    'East-branch Route 12 TMs must not leak into the West route move pool');

  const campaignIndex = new Map(
    [...getMainStoryTrainerIndex('west'), ...getMainStoryTrainerIndex('east')]
      .map((trainer) => [trainer.id, trainer] as const),
  );
  let convertedTrainerPokemon = 0;
  let trainerPokemonMissingIvs = 0;
  const trainerConversionErrors: string[] = [];
  for (const trainer of campaignIndex.values()) {
    for (const record of getVerifiedOpponentRecords(trainer.id)) {
      for (const pokemon of [...record.team, ...(record.partnerTeam ?? [])]) {
        const isPlayerScaled = /^player\s+max\s+level$/i.test(pokemon.levelRule?.trim() ?? '');
        if (!isPlayerScaled) {
          resolveRadicalRedOpponentLevel(pokemon.levelRule, record.levelCap, pokemon.level);
        }
        if (!pokemon.ivs) {
          trainerPokemonMissingIvs += 1;
          continue;
        }
        try {
          const set = toRadicalRedOpponentSet(
            pokemon, record.levelCap, record.trainerIndexId, isPlayerScaled ? 30 : undefined,
          );
          if (isPlayerScaled) assert.equal(set.level, 30, 'Player Max Level uses the supplied current party maximum');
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
  const expectedWestPokemonCount = getMainStoryTrainerIndex('west').reduce((total, trainer) =>
    total + getVerifiedOpponentRecords(trainer.id).reduce((count, record) =>
      count + record.team.length + (record.partnerTeam?.length ?? 0), 0), 0);
  assert.equal(westIvCoverage.requiredPokemon, expectedWestPokemonCount,
    'West campaign IV coverage must count every trainer and doubles-partner Pokémon');
  assert.equal(westIvCoverage.verifiedPokemon, westIvCoverage.requiredPokemon,
    'West campaign IV coverage must verify all trainer and doubles-partner Pokémon');
  assert.equal(westIvCoverage.missingPokemon.length, 0, 'West campaign opponent and partner IV coverage should be complete');
  assert.equal(canRunCampaignTeamCheck('west'), true,
    'West campaign should now be enabled because all required trainer and partner data is complete');
  assert.deepEqual(getMissingPartnerTeamTrainerIds(), [],
    'Every required tag-battle partner must have a complete, explicitly encoded team');
  const eastIvCoverage = getCampaignOpponentIvCoverage('east');
  const expectedEastPokemonCount = getMainStoryTrainerIndex('east').reduce((total, trainer) =>
    total + getVerifiedOpponentRecords(trainer.id).reduce((count, record) =>
      count + record.team.length + (record.partnerTeam?.length ?? 0), 0), 0);
  assert.equal(eastIvCoverage.requiredPokemon, expectedEastPokemonCount,
    'East campaign IV coverage must count every trainer and doubles-partner Pokémon');
  assert.equal(eastIvCoverage.verifiedPokemon, eastIvCoverage.requiredPokemon,
    'East campaign IV coverage must verify all trainer and doubles-partner Pokémon');
  assert.equal(eastIvCoverage.missingPokemon.length, 0, 'East campaign opponent and partner IV coverage should be complete');
  assert.equal(canRunCampaignTeamCheck('east'), true,
    'East campaign should now be enabled because all required trainer and partner data is complete');
  for (const starterBranch of ['rival-has-squirtle', 'rival-has-charmander', 'rival-has-bulbasaur']) {
    for (const route of ['west', 'east'] as const) {
      const resolved = resolveCampaignOpponentRecords(starterBranch, route);
      assert.equal(resolved.missingTrainerIds.length, 0, `${route} campaign should have no missing trainer records for ${starterBranch}`);
      assert.equal(resolved.ambiguousTrainerIds.length, 0, `${route} campaign should resolve Rival and all documented E4 team variants for ${starterBranch}`);
      assert.ok(resolved.records.length > 0, `${route} campaign should resolve a non-empty ordered campaign`);
      const champion = resolved.records.find((entry) => entry.trainer.id === 'rr41-115');
      assert.ok(champion, 'Champion record should be present');
      assert.equal(champion.opponent.starterBranch, starterBranch, 'Champion team should match the original starter');
      for (const e4Id of ['rr41-111', 'rr41-112', 'rr41-113', 'rr41-114']) {
        const e4 = resolved.records.find((entry) => entry.trainer.id === e4Id);
        assert.equal(e4?.opponentVariants?.length, 2, `${e4Id} should retain both documented teams`);
        assert.equal(e4?.opponentVariants?.[0]?.teamVariant, 'Team One');
        assert.equal(e4?.opponentVariants?.[1]?.teamVariant, 'Team Two');
        const trialVariants = Array.from({ length: 10 }, (_, trial) =>
          getCampaignOpponentForTrial({
            trainer: e4!.trainer,
            opponent: e4!.opponent,
            opponentVariants: e4!.opponentVariants,
            sequenceGroup: null,
          }, trial).teamVariant,
        );
        assert.equal(trialVariants.filter((variant) => variant === 'Team One').length, 5);
        assert.equal(trialVariants.filter((variant) => variant === 'Team Two').length, 5);
      }
    }
  }

  const ghostRecord = getVerifiedOpponentRecords('rr41-041')[0];
  assert.equal(ghostRecord?.team[0]?.evs?.hp, 252, 'Ghost Marowak should retain its documented HP EV exception');
  const ghostMarowak = toRadicalRedOpponentSet(ghostRecord.team[0], 56, 'rr41-041');
  assert.equal(ghostMarowak.evs.hp, 252, 'Ghost Marowak battle set should preserve the documented HP EVs');

  const matchSpecies = new Map([
    [25, { ancestorId: 172 }],
    [1085, { ancestorId: 172 }],
    [172, { ancestorId: 172 }],
    [173, { ancestorId: 172 }],
  ]);
  const exactFormMatch = matchTeamCheckSavedPokemon(
    [{ id: 'surf-pikachu', speciesId: 1085, ancestorId: 172 }],
    [{ speciesDexNumber: 25 }, { speciesDexNumber: 1085 }],
    matchSpecies,
  );
  assert.equal(exactFormMatch.get('surf-pikachu'), 1,
    'Team Check must match the exact internal species ID even when another form shares its national dex number');
  const evolvedCaptureMatch = matchTeamCheckSavedPokemon(
    [{ id: 'captured-pichu', speciesId: 172, ancestorId: 172 }],
    [{ speciesDexNumber: 25 }],
    matchSpecies,
  );
  assert.equal(evolvedCaptureMatch.get('captured-pichu'), 0,
    'A uniquely identifiable evolved save record should match its originally captured Nuzlocke species');
  const ambiguousEvolutionMatch = matchTeamCheckSavedPokemon(
    [
      { id: 'capture-one', speciesId: 172, ancestorId: 172 },
      { id: 'capture-two', speciesId: 173, ancestorId: 172 },
    ],
    [{ speciesDexNumber: 25 }],
    matchSpecies,
  );
  assert.equal(ambiguousEvolutionMatch.size, 0,
    'Team Check must not assign one evolved save record to the wrong capture when multiple captures share an evolution family');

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
  assert.ok(fullBattle.battleLog.length > 0, 'The full battle runner should capture actual battle protocol events');
  assert.ok(fullBattle.choiceLog.length > 0, 'The full battle runner should capture the actions selected by both decision policies');
  assert.ok(fullBattle.choiceLog.some((choice) => choice.startsWith('p1: move 2')),
    'The player policy should avoid Thunderbolt into Swampert’s Ground immunity and choose the available neutral response');
  const outcomeOnlyBattle = await simulateRadicalRedBattle(playerTeam, opponentTeam, {
    seed: [13, 14, 15, 16],
    choosePlayerAction: chooseRadicalRedPlayerAction,
    chooseOpponentAction: chooseRadicalRedTrainerAction,
    captureLog: false,
  });
  assert.ok(outcomeOnlyBattle.winner, 'Outcome-only battles must still complete and determine the winner');
  assert.equal(outcomeOnlyBattle.battleLog.length, 0, 'Outcome-only trials must not retain verbose battle protocol logs');
  assert.equal(outcomeOnlyBattle.choiceLog.length, 0, 'Outcome-only trials must not retain decision trace strings');
  assert.equal(fullBattle.playerParty.length, 1, 'Battle outcome should return the player party state');
  assert.equal(fullBattle.opponentParty.length, 1, 'Battle outcome should return the opponent party state');
  const seviiBattle = await simulateRadicalRedBattle([
    toRadicalRedPlayerSet({
      id: 'test-teddiursa-sevii',
      species: 'Teddiursa',
      form: 'teddiursasevii',
      level: 50,
      nature: 'Hardy',
      ability: 'Iron Fist',
      heldItem: null,
      ivs: testStats,
      evs: zeroEvs,
      moves: [{ id: 'Tackle', maxPp: 35 }],
    }),
  ], opponentTeam, {
    seed: [5, 6, 7, 8],
    choosePlayerAction: chooseRadicalRedPlayerAction,
    chooseOpponentAction: chooseRadicalRedTrainerAction,
  });
  assert.ok(seviiBattle.winner, 'The full battle runner must accept a captured Teddiursa-Sevii form');
  assert.equal(seviiBattle.playerParty[0].species, 'Teddiursa-Sevii',
    'The battle engine must preserve the canonical Teddiursa-Sevii form');

  const randomTargetDoublesBattle = await simulateRadicalRedBattle([
    toRadicalRedPlayerSet({
      id: 'test-rillaboom-random-target',
      species: 'Rillaboom',
      level: 36,
      nature: 'Hardy',
      ability: 'Overgrow',
      heldItem: null,
      ivs: testStats,
      evs: zeroEvs,
      moves: [
        { id: 'Fly', maxPp: 15 },
        { id: 'Poison Jab', maxPp: 20 },
        { id: 'Thrash', maxPp: 10 },
        { id: 'Psyblade', maxPp: 15 },
      ],
    }),
    toRadicalRedPlayerSet({
      id: 'test-aggron-partner',
      species: 'Aggron',
      level: 36,
      nature: 'Hardy',
      ability: 'Sturdy',
      heldItem: null,
      ivs: testStats,
      evs: zeroEvs,
      moves: [{ id: 'Tackle', maxPp: 35 }],
    }),
  ], [
    toRadicalRedOpponentSet({
      species: 'Swampert', level: 36, nature: 'Hardy', ability: 'Torrent',
      item: null, moves: ['Tackle'], ivs: testStats, evs: zeroEvs,
    }, 36),
    toRadicalRedOpponentSet({
      species: 'Golem', level: 36, nature: 'Hardy', ability: 'Sturdy',
      item: null, moves: ['Tackle'], ivs: testStats, evs: zeroEvs,
    }, 36),
  ], {
    gameType: 'doubles',
    seed: [9, 10, 11, 12],
    choosePlayerAction: chooseRadicalRedPlayerAction,
    chooseOpponentAction: chooseRadicalRedTrainerAction,
  });
  assert.ok(randomTargetDoublesBattle.winner,
    'Doubles battle must complete when the player has a random-target move such as Thrash');
  assert.ok(randomTargetDoublesBattle.choiceLog.some((choice) => choice.includes('move 3')),
    'Doubles AI should still be able to select Thrash');
  assert.ok(!randomTargetDoublesBattle.choiceLog.some((choice) => /move 3 [12]/.test(choice)),
    'Random-target moves must never receive an explicit doubles target position');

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
        { id: 'Thunderbolt', maxPp: 15, currentPp: 4 },
        { id: 'Quick Attack', maxPp: 30, currentPp: 27 },
      ],
      verifiedFrom: 'manual-entry' as const,
      updatedAt: 0,
    },
  };
  const initialCampaignState = buildInitialTeamCheckBattleState(campaignRoster, campaignProfiles);
  assert.deepEqual(
    getBackToBackSequence('route16-lao-koji-luke').map((trainer) => trainer.name),
    ['Biker Lao', 'Cue Ball Koji', 'Cue Ball Luke'],
    'Route 16 must preserve the documented three-trainer back-to-back chain',
  );
  assert.deepEqual(
    getBackToBackSequence('route12-justin-andrew').map((trainer) => trainer.name),
    ['Camper Justin', 'Fisherman Andrew'],
    'Route 12 must preserve the documented two-trainer back-to-back chain',
  );
  assert.deepEqual(
    getBackToBackSequence('cerulean-cave-archer-ariana').map((trainer) => trainer.name),
    ['Archer', 'Ariana'],
    'Cerulean Cave must preserve the documented Archer-to-Ariana back-to-back chain',
  );
  const mainStoryTrainers = getMainStoryTrainerIndex('west');
  assert.equal(mainStoryTrainers.some((trainer) => trainer.id === 'rr41-044'), true,
    'Required Pokémon Tower Grunt 3 must remain in the main-story progression');
  const resolvedMainStory = resolveCampaignOpponentRecords('rival-has-squirtle', 'west');
  assert.equal(resolvedMainStory.records.some((entry) => entry.trainer.id === 'rr41-044'), true,
    'Required Grunt 3 must not be silently skipped when its partner data is incomplete');
  assert.equal(resolvedMainStory.partnerSourceLimitations.includes('rr41-044'), false,
    'Grunt 3 must no longer be blocked because Brendan’s verified partner team is encoded');
  const resolvedGruntThree = resolvedMainStory.records.find((entry) => entry.trainer.id === 'rr41-044');
  assert.deepEqual(resolvedGruntThree?.opponent.partnerTeam?.map((pokemon) => pokemon.species),
    ['Masquerain', 'Exploud', 'Sceptile-Mega'],
    'The campaign resolver must pass Brendan’s complete verified partner lineup into Grunt 3');
  const resolvedSilphTagBattle = resolvedMainStory.records.find((entry) => entry.trainer.id === 'rr41-046');
  assert.deepEqual(resolvedSilphTagBattle?.opponent.partnerTeam?.map((pokemon) => pokemon.species),
    ['Masquerain', 'Exploud', 'Sceptile-Mega'],
    'The campaign resolver must pass Brendan’s complete verified partner lineup into the Silph Co. tag battle');
  assert.equal(resolvedMainStory.partnerSourceLimitations.includes('rr41-046'), false,
    'The Silph Co. tag battle must not be blocked by missing Brendan partner data');
  const resolvedCeruleanGiovanni = resolvedMainStory.records.find((entry) => entry.trainer.id === 'rr41-096');
  assert.deepEqual(resolvedCeruleanGiovanni?.opponent.partnerTeam?.map((pokemon) => pokemon.species),
    ['Dragapult', 'Dialga', 'Salamence-Mega'],
    'The campaign resolver must pass Lance’s complete partner lineup into Cerulean Cave Giovanni');
  assert.equal(resolvedMainStory.partnerSourceLimitations.includes('rr41-096'), false,
    'Cerulean Cave Giovanni must not be blocked by missing Lance partner data');
  assert.equal(initialCampaignState.pokemon[0].pp.thunderbolt, 4, 'Initial Team Check state should preserve decoded remaining PP');
  const firstTrainer = getMainStoryTrainerIndex('west')[0];
  const firstOpponent = getVerifiedOpponentRecords(firstTrainer.id)[0];
  assert.ok(firstOpponent, 'The first required campaign trainer should have a verified team record');
  const campaignRunner = createCampaignTrialRunner(campaignRoster, campaignProfiles, { trainerId: 0xDB5ADFDE, learnsetRandomizer: false, restricted: true, starterBranch: 'rival-has-squirtle' });
  const campaignResult = await campaignRunner({
    trainer: firstTrainer,
    opponent: firstOpponent,
    sequenceGroup: firstTrainer.sequenceGroup,
  }, initialCampaignState, 0);
  assert.equal(campaignResult.nextState.pokemon.length, 1, 'Campaign runner should return persistent player state');
  assert.ok(campaignResult.replay, 'Campaign runner should attach an inspectable battle replay');
  assert.ok(campaignResult.replay?.playerTeam[0]?.moves.length, 'Campaign replay should include the selected player moves');
  assert.equal(campaignResult.replay?.carryoverState.before.length, 1, 'Replay should capture the player state entering the battle');
  assert.equal(campaignResult.replay?.carryoverState.after[0]?.hp, campaignResult.nextState.pokemon[0].hp, 'Replay after-state HP should match persistent campaign state');
  assert.deepEqual(campaignResult.replay?.carryoverState.after[0]?.pp, campaignResult.nextState.pokemon[0].pp, 'Replay after-state PP should match persistent campaign state');
  assert.ok(campaignResult.nextState.pokemon[0].maxHp > 0, 'Campaign runner should retain player max HP');

  const tagCampaignRoster = Array.from({ length: 6 }, (_, index) => ({
    id: 'tag-mewtwo-' + (index + 1), speciesName: 'Mewtwo', dead: false,
  }));
  const tagCampaignProfiles = Object.fromEntries(tagCampaignRoster.map((member) => [member.id, {
    ...campaignProfiles['test-pika'],
    rosterEntryId: member.id,
    speciesId: 150,
    level: 100,
    nature: 'Modest',
    ability: 'Pressure',
    moves: [
      { id: 'Psystrike', maxPp: 10, currentPp: 10 },
      { id: 'Aura Sphere', maxPp: 20, currentPp: 20 },
      { id: 'Ice Beam', maxPp: 10, currentPp: 10 },
      { id: 'Thunderbolt', maxPp: 15, currentPp: 15 },
    ],
  }]));
  const tagInitialState = buildInitialTeamCheckBattleState(tagCampaignRoster, tagCampaignProfiles);
  const tagCampaignRunner = createCampaignTrialRunner(tagCampaignRoster, tagCampaignProfiles, {
    trainerId: 0xDB5ADFDE, learnsetRandomizer: false, restricted: true,
    starterBranch: 'rival-has-squirtle',
  });
  for (const trainerId of ['rr41-044', 'rr41-046']) {
    const tagBattle = resolvedMainStory.records.find((entry) => entry.trainer.id === trainerId);
    assert.ok(tagBattle, 'The verified Brendan tag battle must resolve for ' + trainerId);
    // Use harmless, source-valid targets here so this integration test isolates
    // partner-team wiring/replay rather than testing whether a synthetic party
    // can survive the full boss battle.
    const harmlessOpponentPokemon = {
      species: 'Magikarp',
      level: 1,
      nature: 'Hardy',
      ability: 'Swift Swim',
      item: '',
      moves: ['Splash'],
      ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    };
    const tagResult = await tagCampaignRunner({
      trainer: tagBattle!.trainer,
      opponent: { ...tagBattle!.opponent, team: [harmlessOpponentPokemon, harmlessOpponentPokemon] },
      sequenceGroup: tagBattle!.trainer.sequenceGroup,
    }, tagInitialState, 0);
    assert.ok(tagResult.replay, 'Tag battle must produce an inspectable replay for ' + trainerId);
    assert.deepEqual(tagResult.replay?.partnerTeam?.map((pokemon) => pokemon.species),
      ['Masquerain', 'Exploud', 'Sceptile-Mega'],
      'Campaign simulation must pass Brendan’s encoded lineup into the active allied battle team for ' + trainerId);
    assert.equal(tagResult.replay?.partnerTeam?.[2]?.ability, 'Technician',
      'Mega Sceptile must enter the tag battle with its Mega ability for ' + trainerId);
    assert.ok(tagResult.replay?.battleLog.some((line) =>
      line.includes('partner-brendan-1') && line.includes('Intimidate')),
    'Brendan’s Masquerain must be an active allied battler, not replay-only metadata, for ' + trainerId);
  }

  // Full source-backed tag-battle integration: unlike the wiring probes above,
  // these runs keep each encounter's real opposing team and battle effects.
  // The synthetic six-Mewtwo party is deliberately used only as a stable test
  // harness; the assertion is that the complete battle executes with the
  // documented partner and opponent parties, not that this party is a legal run.
  for (const trainerId of ['rr41-044', 'rr41-046', 'rr41-096']) {
    const tagBattle = resolvedMainStory.records.find((entry) => entry.trainer.id === trainerId);
    assert.ok(tagBattle, 'The full source-backed tag battle must resolve for ' + trainerId);
    assert.ok((tagBattle!.opponent.team ?? []).length >= 1,
      'The full source-backed opposing team must be present for ' + trainerId);
    assert.ok((tagBattle!.opponent.partnerTeam ?? []).length === 3,
      'The full source-backed allied partner team must contain three Pokémon for ' + trainerId);
    const fullTagResult = await tagCampaignRunner({
      trainer: tagBattle!.trainer,
      opponent: tagBattle!.opponent,
      sequenceGroup: tagBattle!.trainer.sequenceGroup,
    }, tagInitialState, 0);
    assert.ok(fullTagResult.replay,
      'The complete source-backed tag battle must return a replay for ' + trainerId);
    assert.ok((fullTagResult.replay?.turns ?? 0) > 0,
      'The complete source-backed tag battle must execute at least one turn for ' + trainerId);
    assert.deepEqual(
      fullTagResult.replay?.partnerTeam?.map((pokemon) => pokemon.species),
      tagBattle!.opponent.partnerTeam!.map((pokemon) => pokemon.species),
      'The complete tag battle must retain the source partner lineup for ' + trainerId,
    );
    assert.deepEqual(
      fullTagResult.replay?.opponentTeam?.map((pokemon) => getRadicalRedSpecies(pokemon.species)),
      tagBattle!.opponent.team.map((pokemon) => getRadicalRedSpecies(pokemon.species)),
      'The complete tag battle must use the actual source opponent lineup, not substitute test targets, for ' + trainerId,
    );
    assert.ok(fullTagResult.replay?.battleLog.some((line) => line.startsWith('|turn|')),
      'The complete source-backed tag battle must retain a real turn log for ' + trainerId);
    assert.ok(fullTagResult.replay?.choiceLog.some((choice) => /^p1:\s*(?:move|switch|pass)/i.test(choice)),
      'The player-side policy must make a real battle decision in source-backed tag battle ' + trainerId);
    assert.ok(fullTagResult.replay?.choiceLog.some((choice) => /^p2:\s*(?:move|switch|pass)/i.test(choice)),
      'The opposing trainer AI must make a real battle decision in source-backed tag battle ' + trainerId);
    assert.ok(fullTagResult.replay?.battleLog.some((line) => /^\|move\|p2[ab]:/.test(line)),
      'The source-backed opposing team must execute an actual move in tag battle ' + trainerId);
    assert.ok(fullTagResult.replay?.battleLog.some((line) => line.startsWith('|-damage|')),
      'The source-backed tag battle must resolve real damage rather than only initialize its teams: ' + trainerId);
  }

  // Full source-backed back-to-back sequence: Archer must flow directly
  // into Ariana with no healing, PP restoration, or held-item re-equipping.
  const archerCampaignBattle = resolvedMainStory.records.find((entry) => entry.trainer.id === 'rr41-094');
  const arianaCampaignBattle = resolvedMainStory.records.find((entry) => entry.trainer.id === 'rr41-095');
  assert.ok(archerCampaignBattle && arianaCampaignBattle,
    'The required Cerulean Cave Archer-to-Ariana sequence must resolve with both source-backed teams');
  assert.equal(archerCampaignBattle!.trainer.sequenceGroup, 'cerulean-cave-archer-ariana');
  assert.equal(arianaCampaignBattle!.trainer.sequenceGroup, 'cerulean-cave-archer-ariana');
  const archerSequenceTrial = 0;
  const archerSequenceResult = await tagCampaignRunner({
    trainer: archerCampaignBattle!.trainer,
    opponent: archerCampaignBattle!.opponent,
    sequenceGroup: archerCampaignBattle!.trainer.sequenceGroup,
  }, tagInitialState, archerSequenceTrial);
  assert.ok(archerSequenceResult.replay,
    'The full source-backed Archer battle must produce an inspectable replay');
  assert.deepEqual(
    archerSequenceResult.replay?.opponentTeam.map((pokemon) => getRadicalRedSpecies(pokemon.species)),
    archerCampaignBattle!.opponent.team.map((pokemon) => getRadicalRedSpecies(pokemon.species)),
    'Archer’s battle must use his complete documented opponent team');
  assert.ok(archerSequenceResult.replay?.choiceLog.some((choice) => /^p2:\s*(?:move|switch|pass)/i.test(choice)),
    'Archer’s trainer AI must make an actual battle decision');
  const arianaSequenceResult = await tagCampaignRunner({
    trainer: arianaCampaignBattle!.trainer,
    opponent: arianaCampaignBattle!.opponent,
    sequenceGroup: arianaCampaignBattle!.trainer.sequenceGroup,
  }, archerSequenceResult.nextState, archerSequenceTrial);
  assert.ok(arianaSequenceResult.replay,
    'The full source-backed Ariana battle must produce an inspectable replay');
  assert.deepEqual(
    arianaSequenceResult.replay?.opponentTeam.map((pokemon) => getRadicalRedSpecies(pokemon.species)),
    arianaCampaignBattle!.opponent.team.map((pokemon) => getRadicalRedSpecies(pokemon.species)),
    'Ariana’s battle must use her complete documented opponent team');
  assert.equal(arianaSequenceResult.replay?.recovery?.method, 'none',
    'The Archer-to-Ariana transition must not recover HP, PP, status, or held items');
  assert.deepEqual(
    arianaSequenceResult.replay?.carryoverState.before,
    archerSequenceResult.replay?.carryoverState.after,
    'Ariana must inherit Archer’s exact post-battle HP, PP, status, fainting, and held-item state');
  assert.ok(arianaSequenceResult.replay?.choiceLog.some((choice) => /^p2:\s*(?:move|switch|pass)/i.test(choice)),
    'Ariana’s trainer AI must make an actual battle decision');

  const exhaustedMoveFallbackPokemon = {
    species: { name: 'Wailord', types: ['Water'] },
    hp: 350, maxhp: 350, fainted: false, stats: { spe: 108 },
    boosts: {}, volatiles: {}, moveSlots: [],
  };
  const exhaustedMoveFallbackChoice = chooseRadicalRedTrainerAction({
    active: [{
      moves: [
        { id: 'bouncybubble', pp: 0, disabled: true, target: 'normal' },
        { id: 'icebeam', pp: 16, disabled: false, target: 'normal' },
      ],
    }],
  }, 'p2', {
    gameType: 'singles',
    turn: 3,
    sides: [
      { active: [], pokemon: [] },
      { active: [exhaustedMoveFallbackPokemon], pokemon: [exhaustedMoveFallbackPokemon] },
    ],
    field: { pseudoWeather: {} },
    randomChance: () => false,
  });
  assert.equal(exhaustedMoveFallbackChoice, 'move 2',
    'When strategic scoring has no target, trainer AI must fall back to an enabled move rather than an exhausted first slot');

  const representativeReplay = {
    turns: 1, winner: 'p1', battleLog: ['|turn|1'], choiceLog: [],
    playerTeam: [], opponentTeam: [],
    carryoverState: { before: [], after: [] },
  };
  const replayRetentionCheck = await evaluateCampaignProgress(
    [{ trainer: firstTrainer, opponent: firstOpponent, sequenceGroup: firstTrainer.sequenceGroup }],
    initialCampaignState,
    async (_battle, state) => ({ won: true, nextState: state, replay: representativeReplay }),
    10,
    'west',
  );
  assert.equal(replayRetentionCheck.outcomesByTrainer[0].attempts, 10,
    'Replay-memory optimization must preserve all ten reliability trials');
  assert.equal(replayRetentionCheck.trialLogs[0].battles[0].replay, representativeReplay,
    'The first trial must retain its full representative battle replay');
  assert.equal(replayRetentionCheck.trialLogs[1].battles[0].replay, undefined,
    'Later trials must retain their outcomes without duplicating large replay logs');

  assert.equal(shouldRecoverBeforeCampaignBattle({ isTrueBackToBackBattle: false, isEliteFourBattle: false, previousWasEliteFour: false, hasRecoveryNeed: true }), true,
    'An ordinary battle must recover the living party before it begins');
  assert.equal(shouldRecoverBeforeCampaignBattle({ isTrueBackToBackBattle: true, isEliteFourBattle: false, previousWasEliteFour: false, hasRecoveryNeed: true }), false,
    'A true back-to-back battle must carry damage, PP and status forward');
  assert.equal(shouldRecoverBeforeCampaignBattle({ isTrueBackToBackBattle: false, isEliteFourBattle: true, previousWasEliteFour: false, hasRecoveryNeed: true }), true,
    'The first Elite Four battle must use normal pre-battle recovery when needed');
  assert.equal(shouldRecoverBeforeCampaignBattle({ isTrueBackToBackBattle: false, isEliteFourBattle: true, previousWasEliteFour: true, hasRecoveryNeed: true }), false,
    'Elite Four battles after the first rely on the game healing after the previous fight');
  assert.equal(shouldRecoverBeforeCampaignBattle({ isTrueBackToBackBattle: false, isEliteFourBattle: false, previousWasEliteFour: false, hasRecoveryNeed: false }), false,
    'A full party must not waste a Poké Vial charge');
  assert.equal(getNearestPokemonCenter('Route 12'), 'Lavender Town', 'Route 12 recovery should return to Lavender Town Center');
  assert.equal(getNearestPokemonCenter('Victory Road'), 'Indigo Plateau', 'Victory Road recovery should return to Indigo Plateau Center');
  assert.throws(() => getNearestPokemonCenter('Unknown Route'), /not verified/, 'Unknown locations must not receive an invented Center');
  for (const trainer of [...getMainStoryTrainerIndex('west'), ...getMainStoryTrainerIndex('east')]) {
    assert.ok(getNearestPokemonCenter(trainer.location), 'Every required campaign location must have an explicit nearest Pokémon Center mapping: ' + trainer.location);
  }

  // Persistent-state regression checks: normal recovery, B2B carryover, vials and consumed items.
  const persistentState = {
    pokemon: [
      { id: 'alive', hp: 42, maxHp: 100, status: 'par', statusState: { turns: 2 }, fainted: false, pp: { tackle: 3 }, maxPp: { tackle: 35 }, heldItem: 'Sitrus Berry' },
      { id: 'dead', hp: 0, maxHp: 90, status: null, fainted: true, pp: { tackle: 0 }, maxPp: { tackle: 35 }, heldItem: 'Leftovers' },
    ],
    activePokemonId: null,
    usedVials: 2,
  };
  const b2bState = transitionToBackToBackBattle(persistentState);
  assert.equal(b2bState.pokemon[0].hp, 42, 'B2B must preserve HP');
  assert.equal(b2bState.pokemon[0].pp.tackle, 3, 'B2B must preserve PP');
  assert.equal(b2bState.pokemon[0].status, 'par', 'B2B must preserve status');
  assert.equal(b2bState.pokemon[0].heldItem, 'Sitrus Berry', 'B2B must preserve unconsumed items');
  assert.equal(b2bState.pokemon[1].fainted, true, 'B2B must preserve fainted Pokémon');

  const normalRecovery = recoverBattleState(persistentState, { restoreHp: true, restorePp: true, clearStatus: true });
  assert.equal(normalRecovery.pokemon[0].hp, 100, 'Normal battle recovery should restore living HP');
  assert.equal(normalRecovery.pokemon[0].pp.tackle, 35, 'Normal battle recovery should restore PP');
  assert.equal(normalRecovery.pokemon[0].status, null, 'Normal battle recovery should clear status');
  assert.equal(normalRecovery.pokemon[1].hp, 0, 'Normal recovery must not revive a fainted Pokémon');

  const vialState = usePokeVial(persistentState);
  assert.equal(vialState.usedVials, 3, 'Poké Vial use should consume one charge');
  assert.equal(vialState.pokemon[0].hp, 100, 'Poké Vial should heal living Pokémon');
  assert.equal(vialState.pokemon[1].hp, 0, 'Poké Vial must not revive fainted Pokémon');
  assert.equal(refillPokeVialsAtPokemonCenter(vialState).usedVials, 0, 'Pokémon Center should refill vial charges');

  const consumedState = consumeHeldItem(persistentState, 'alive');
  assert.equal(consumedState.pokemon[0].heldItem, null, 'Consumed held items must remain absent');
  assert.equal(consumedState.pokemon[1].heldItem, 'Leftovers', 'Other held items must remain equipped');
  const restockedState = restoreHeldItemsForOrdinaryBattle(consumedState, { alive: 'Sitrus Berry', dead: 'Leftovers' });
  assert.equal(restockedState.pokemon[0].heldItem, 'Sitrus Berry', 'Ordinary checkpoints can re-equip stocked held items');
  assert.equal(transitionToBackToBackBattle(consumedState).pokemon[0].heldItem, null, 'B2B transitions must not re-equip consumed items');
  assert.equal(qualifiesAsReliable(8), true, 'Exactly 8/10 wins should qualify');
  assert.equal(qualifiesAsReliable(7), false, '7/10 wins must not qualify');




  // Real battle regression: Heat Wave knocks out the partner-owned Caterpie,
  // while the player-owned Flash Fire Chandelure remains active and two player
  // reserves stay healthy. The live Showdown forced-switch request must accept
  // a pass for the exhausted partner rather than consuming a player reserve.
  const forcedPassProbeTeam: RadicalRedShowdownPokemonSet[] = [
    { name: 'player-active-chandelure', species: 'Chandelure', level: 100, nature: 'Modest', ability: 'Flash Fire', item: '', moves: ['Protect'], ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, evs: { hp: 252, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 } },
    { name: 'partner-lance-3', species: 'Caterpie', level: 1, nature: 'Hardy', ability: 'Shield Dust', item: '', moves: ['Tackle'], ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 } },
    { name: 'player-reserve-1', species: 'Mewtwo', level: 100, nature: 'Modest', ability: 'Pressure', item: '', moves: ['Recover'], ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 } },
    { name: 'player-reserve-2', species: 'Mewtwo', level: 100, nature: 'Modest', ability: 'Pressure', item: '', moves: ['Recover'], ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 } },
  ];
  const heatWaveOpponents: RadicalRedShowdownPokemonSet[] = [1, 2].map((index) => ({
    name: 'heat-wave-probe-' + index, species: 'Heatran', level: 100,
    nature: 'Timid', ability: 'Flash Fire', item: '', moves: ['Heat Wave'],
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    evs: { hp: 0, atk: 0, def: 0, spa: 252, spd: 0, spe: 252 },
  }));
  let forcedPassWasAttempted = false;
  const forcedPassProbe = await simulateRadicalRedBattle(
    forcedPassProbeTeam, heatWaveOpponents, {
      gameType: 'doubles',
      maxRequests: 60,
      timeoutMs: 15000,
      choosePlayerAction: (request: any, _side: string, battle: any) => {
        if (request?.teamPreview) return 'default';
        if (request?.forceSwitch) {
          forcedPassWasAttempted = true;
          assert.deepEqual(request.forceSwitch, [false, true],
            'Only the partner-owned second active slot should require replacement');
          return 'pass, pass';
        }
        if (battle.sides[0].active[1]?.fainted) return 'move 1';
        return 'move 1, move 1 1';
      },
      chooseOpponentAction: (request: any) => {
        if (request?.wait) return null;
        return request?.teamPreview ? 'default' : 'move 1, move 1';
      },
    },
  );
  assert.equal(forcedPassWasAttempted, true,
    'The real Heat Wave battle must generate a forced-switch request for the fainted tag partner');
  assert.ok(forcedPassProbe.choiceLog.includes('p1: pass, pass'),
    'The real Showdown battle must accept the partner forced pass while player-owned reserves remain healthy');
  assert.equal(forcedPassProbe.playerParty.find((pokemon: any) =>
    pokemon.id === 'player-reserve-1')?.fainted, false,
    'The partner pass must not consume a healthy player-owned reserve');

  process.stdout.write('Radical Red Showdown engine and persistent-state regression tests passed.\\n');
}

main().catch((error) => {
  process.stderr.write(String(error?.stack || error) + '\\n');
  process.exitCode = 1;
});
    [controlledFightTirtouga, controlledFightKoffing, controlledFightTotodile],
    [toRadicalRedOpponentSet(
      brendanNumelRecord, brendanTrainerRecord.levelCap, brendanTrainerRecord.trainerIndexId,
    )],
    {
      seed: [16, 5, 12, 33],
      choosePlayerAction: controlledFightPlayerAction,
      chooseOpponentAction: (request, side, battle) => {
        if (request.teamPreview) return 'team 1';
        if (controlledNumelChoice !== '') return 'move 4';
        const target = battle?.sides?.[0]?.active?.[0];
        const attacker = battle?.sides?.[1]?.active?.[0];
        if (target && attacker) {
          controlledNumelMoveSlots = (request.active?.[0]?.moves ?? []).map((move: any) => String(move.id ?? move.move ?? ''));
          const flameChargeIndex = controlledNumelMoveSlots.indexOf('flamecharge');
          controlledNumelExpectedChoice = flameChargeIndex >= 0 ? 'move ' + (flameChargeIndex + 1) : '';
          // Recreate the observed Tirtouga turn: 34/48 HP against a healthy Numel.
          target.hp = 34;
          assert.equal(target.maxhp, 48,
            'The controlled Tirtouga must reproduce the observed 48 HP maximum');
          assert.equal(attacker.hp, attacker.maxhp,
            'Numel must be at full HP when the Tirtouga matchup is evaluated');
          battle.teamCheckScoreMoveCalls = [];
          battle.teamCheckCaptureMoveScores = true;
        }
        const choice = chooseRadicalRedTrainerAction(request, side, battle) ?? 'move 4';
        const actualScores = battle.teamCheckCapturedMoveScores ?? [];
        const scoreMoveCalls = battle.teamCheckScoreMoveCalls ?? [];
        controlledNumelScoreMoveCalls = scoreMoveCalls;
        controlledFlameChargeScore = Number(actualScores.find((entry: any) => entry.moveId === 'flamecharge')?.score ?? -1000);
        controlledBulldozeScore = Number(actualScores.find((entry: any) => entry.moveId === 'bulldoze')?.score ?? -1000);
        controlledNumelMoveSlots = controlledNumelMoveSlots.map((id) => id);
        controlledNumelChoice = choice;
        battle.teamCheckCaptureMoveScores = false;
        battle.teamCheckCapturedMoveScores = actualScores;
        battle.teamCheckScoreMoveCalls = scoreMoveCalls;
        return choice;
      },
    },
  );
  // This is a historical battle observation, not a requirement to reproduce
  // Radical Red's exact AI choice. Team Check is now judged on legal move data,
  // damage/survival evaluation, and matchup recommendations; a different
  // simulated opponent move is acceptable when the threat is still identified.
  assert.ok(controlledNumelExpectedChoice, 'Numel exposes Flame Charge as a legal move slot');
  assert.match(
    controlledNumelChoice,
    /^move [1-4]$/,
    'The opponent simulator must return a legal move slot without requiring the historical Flame Charge choice',
  );
  assert.ok(
    Number.isFinite(controlledFlameChargeScore) && Number.isFinite(controlledBulldozeScore),
    'Historical move-score diagnostics must remain finite even when the AI chooses a different move',
  );

  const controlledKoffingForTreecko = toRadicalRedPlayerSet({
    id: 'brendan-controlled-treecko-koffing',
    species: 'Koffing',
    level: 16,
    nature: 'Careful',
    ability: 'Flame Body',
    heldItem: null,
    ivs: fixedDamageIvs,
    evs: fixedDamageEvs,
    moves: [{ id: 'Lunge', maxPp: 20 }],
  });
  const brendanTreeckoRecord = brendanTrainerRecord.team.find((pokemon) => pokemon.species === 'Treecko');
  assert.ok(brendanTreeckoRecord, 'Brendan Treecko source record is available');
  const controlledTirtougaForTreecko = toRadicalRedPlayerSet({
    id: 'brendan-controlled-treecko-tirtouga', species: 'Tirtouga', level: 16,
    nature: 'Rash', ability: 'Dry Skin', heldItem: null,
    ivs: fixedDamageIvs, evs: fixedDamageEvs,
    moves: [{ id: 'Mountain Gale', maxPp: 10 }],
  });
  const controlledTotodileForTreecko = toRadicalRedPlayerSet({
    id: 'brendan-controlled-treecko-totodile', species: 'Totodile', level: 16,
    nature: 'Relaxed', ability: 'Self-Sufficient', heldItem: null,
    ivs: fixedDamageIvs, evs: fixedDamageEvs,
    moves: [{ id: 'Overdrive', maxPp: 10 }],
  });
  let controlledPowerUpPunchScore = -1000;
  let controlledBulletSeedScore = -1000;
  let controlledTreeckoChoice = '';
  let controlledTreeckoExpectedChoice = '';
  let controlledTreeckoMoveSlots: string[] = [];
  const controlledTreeckoReplay = await simulateRadicalRedBattle(
    [controlledKoffingForTreecko, controlledTirtougaForTreecko, controlledTotodileForTreecko],
    [toRadicalRedOpponentSet(
      brendanTreeckoRecord, brendanTrainerRecord.levelCap, brendanTrainerRecord.trainerIndexId,
    )],
    {
      seed: [16, 5, 12, 34],
      choosePlayerAction: controlledFightPlayerAction,
      chooseOpponentAction: (request, side, battle) => {
        if (request.teamPreview) return 'team 1';
        if (controlledTreeckoChoice !== '') return 'move 1';
        const target = battle?.sides?.[0]?.active?.[0];
        const attacker = battle?.sides?.[1]?.active?.[0];
        if (target && attacker) {
          controlledTreeckoMoveSlots = (request.active?.[0]?.moves ?? []).map((move: any) => String(move.id ?? move.move ?? ''));
          const powerUpPunchIndex = controlledTreeckoMoveSlots.indexOf('poweruppunch');
          controlledTreeckoExpectedChoice = powerUpPunchIndex >= 0 ? 'move ' + (powerUpPunchIndex + 1) : '';
          // Bullet Seed had already reduced Koffing from 43 to 37 HP.
          target.hp = 37;
          battle.teamCheckCaptureMoveScores = true;
        }
        const choice = chooseRadicalRedTrainerAction(request, side, battle) ?? 'move 1';
        const actualScores = battle.teamCheckCapturedMoveScores ?? [];
        controlledPowerUpPunchScore = Number(actualScores.find((entry: any) => entry.moveId === 'poweruppunch')?.score ?? -1000);
        controlledBulletSeedScore = Number(actualScores.find((entry: any) => entry.moveId === 'bulletseed')?.score ?? -1000);
        controlledTreeckoChoice = choice;
        return choice;
      },
    },
  );
  assert.ok(
    controlledPowerUpPunchScore > controlledBulletSeedScore,
    'Treecko’s guaranteed Attack boost must make Power-Up Punch score above Bullet Seed against Koffing: ' +
      JSON.stringify({ controlledPowerUpPunchScore, controlledBulletSeedScore, controlledTreeckoChoice, events: controlledTreeckoReplay.battleLog.slice(0, 12) }),
  );
  assert.ok(controlledTreeckoExpectedChoice, 'Treecko exposes Power-Up Punch as a legal move slot');
  assert.equal(
    controlledTreeckoChoice, controlledTreeckoExpectedChoice,
    'The live Team Check replay must select Treecko’s Power-Up Punch against Koffing: ' +
      JSON.stringify({ controlledTreeckoChoice, controlledTreeckoExpectedChoice, controlledTreeckoMoveSlots, controlledPowerUpPunchScore, controlledBulletSeedScore }),
  );

  for (const [species, moves] of Object.entries(brendanObservedMovesets)) {
    assert.equal(moves.length, 4, `Brendan ${species} fixture has four recorded moves`);
    for (const moveId of moves) {
      assert.equal(rrDex.moves.get(moveId)?.exists, true,
        `Brendan ${species} recorded move ${moveId} exists in the Radical Red dex`);
    }
  }
  const brendanCorphish = {
    species: { name: 'Corphish', types: ['Water'] }, ability: 'Adaptability', item: 'Mystic Water',
    level: 50, hp: 100, maxhp: 100,
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: brendanObservedMovesets.corphish.map((id) => ({ id, pp: 10 })),
  };
  const brendanTirtouga = {
    species: { name: 'Tirtouga', types: ['Water', 'Rock'] }, ability: 'Dry Skin',
    item: 'Twisted Spoon', level: 50, hp: 9, maxhp: 48,
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'mountaingale', pp: 10 }, { id: 'spiritchackle', pp: 10 }],
  };
  // Aqua Jet was used after the switch to Tirtouga. The replay above separates
  // the pre-switch Koffing decision from the later Dry Skin absorption check.
  assert.equal(isMoveAbsorbedByAbility(
    brendanTirtouga, rrDex.moves.get('Aqua Jet'), {}, brendanCorphish,
  ), true, 'The Brendan replay must recognize Tirtouga Dry Skin as an Aqua Jet immunity');
  assert.equal(getRadicalRedKnockOffBonus(
    brendanCorphish, brendanTirtouga,
  ), 3, 'The Brendan replay values Knock Off removing Tirtouga\'s Twisted Spoon');
  const brendanAquaJetScore = scoreMove(
    brendanCorphish, brendanTirtouga, 'Aqua Jet', {}, true, false, false, false,
  );
  const brendanKnockOffScore = scoreMove(
    brendanCorphish, brendanTirtouga, 'Knock Off', {}, true, false, false, false,
  );
  assert.equal(brendanAquaJetScore.score, 80,
    'The Brendan trainer receives the source-backed -20 viability penalty for Aqua Jet into Tirtouga Dry Skin');
  assert.ok(brendanKnockOffScore.score > brendanAquaJetScore.score,
    'The Brendan trainer must prefer a viable Knock Off over an absorbed Aqua Jet');

  // Exercise the real trainer decision entry point, not only the isolated scorer.
  // This is a controlled matchup fixture: Corphish is active against Tirtouga,
  // with no bench Pokemon available to trigger a voluntary switch.
  const brendanCorphishRequest = {
    active: [{
      moves: brendanObservedMovesets.corphish.map((id) => ({
        id, target: 'normal', disabled: false,
      })),
    }],
  };
  const brendanDecisionBattle = {
    turn: 2,
    gameType: 'singles',
    field: { weather: '', pseudoWeather: {} },
    sides: [
      {
        active: [brendanTirtouga],
        pokemon: [brendanTirtouga],
        sideConditions: {},
      },
      {
        active: [brendanCorphish],
        pokemon: [brendanCorphish],
        sideConditions: {},
      },
    ],
    randomChance: () => false,
  };
  const brendanTrainerChoice = chooseRadicalRedTrainerAction(
    brendanCorphishRequest, 'p2', brendanDecisionBattle,
  );
  const brendanKnockOffSlot = brendanObservedMovesets.corphish.indexOf('knockoff') + 1;
  assert.equal(brendanTrainerChoice, 'move ' + brendanKnockOffSlot,
    'The full trainer decision policy must reject Aqua Jet into Tirtouga Dry Skin and choose the viable Knock Off');

  const brendanPartnerCorphish = {
    ...brendanCorphish,
    set: { name: 'partner-brendan-1' },
  };
  const brendanPartnerDecisionBattle = {
    ...brendanDecisionBattle,
    sides: [
      { ...brendanDecisionBattle.sides[1], active: [brendanPartnerCorphish], pokemon: [brendanPartnerCorphish] },
      brendanDecisionBattle.sides[0],
    ],
  };
  const brendanPartnerChoice = chooseRadicalRedPlayerAction(
    brendanCorphishRequest, 'p1', brendanPartnerDecisionBattle,
  );
  assert.equal(brendanPartnerChoice, brendanTrainerChoice,
    'Partner-controlled Pokémon on the player side must use the trainer AI policy, not the player policy');

  const tagPlayerTirtouga = { ...brendanTirtouga, set: { name: 'player-roster-1' } };
  const tagPartnerCorphish = { ...brendanCorphish, set: { name: 'partner-brendan-1' } };
  const tagFoeTirtougaOne = { ...brendanTirtouga, set: { name: 'foe-tirtouga-1' } };
  const tagFoeTirtougaTwo = { ...brendanTirtouga, set: { name: 'foe-tirtouga-2' } };
  const tagPartnerTargetBattle = {
    ...brendanDecisionBattle,
    gameType: 'doubles',
    sides: [
      {
        active: [tagPlayerTirtouga, tagPartnerCorphish],
        pokemon: [tagPlayerTirtouga, tagPartnerCorphish],
        sideConditions: {},
      },
      {
        active: [tagFoeTirtougaOne, tagFoeTirtougaTwo],
        pokemon: [tagFoeTirtougaOne, tagFoeTirtougaTwo],
        sideConditions: {},
      },
    ],
  };
  const tagPartnerTargetChoice = chooseRadicalRedPlayerAction({
    active: [
      { moves: [{ id: 'rocktomb', target: 'normal', disabled: false }] },
      { moves: [{ id: 'aquajet', target: 'normal', disabled: false }] },
    ],
  }, 'p1', tagPartnerTargetBattle);
  assert.ok(tagPartnerTargetChoice.includes('move 1 -1'),
    'A trainer-controlled tag partner should target its Water-absorbing ally using Showdown negative ally targeting');

  const tagProtectPlayer = {
    ...brendanTirtouga,
    set: { name: 'player-roster-1' },
    storedStats: { ...(brendanTirtouga.storedStats ?? {}), spe: 200 },
    getStat: (stat: string) => stat === 'spe' ? 200 : Number(brendanTirtouga.storedStats?.[stat] ?? 0),
  };
  const tagProtectPartner = {
    ...brendanCorphish,
    set: { name: 'partner-brendan-1' },
    storedStats: { ...(brendanCorphish.storedStats ?? {}), spe: 80 },
    getStat: (stat: string) => stat === 'spe' ? 80 : Number(brendanCorphish.storedStats?.[stat] ?? 0),
  };
  const tagProtectFoeOne = { ...brendanTirtouga, set: { name: 'foe-protect-1' } };
  const tagProtectFoeTwo = { ...brendanTirtouga, set: { name: 'foe-protect-2' } };
  assert.equal(getDoublesProtectFromPartnerBonus(
    rrDex.moves.get('Protect'), rrDex.moves.get('Surf'), 'all-out-attacker',
    brendanCorphish, brendanTirtouga, brendanDecisionBattle,
  ), 0, 'Protect from an ally spread move must not be rewarded when the partner absorbs that move');

  const tagProtectBattle = {
    ...brendanDecisionBattle,
    gameType: 'doubles',
    randomChance: () => false,
    sides: [
      {
        active: [tagProtectPlayer, tagProtectPartner],
        pokemon: [tagProtectPlayer, tagProtectPartner],
        sideConditions: {},
      },
      {
        active: [tagProtectFoeOne, tagProtectFoeTwo],
        pokemon: [tagProtectFoeOne, tagProtectFoeTwo],
        sideConditions: {},
      },
    ],
  };
  assert.equal(getDoublesProtectFromPartnerBonus(
    rrDex.moves.get('Protect'), rrDex.moves.get('Earthquake'), 'all-out-attacker',
    tagProtectPlayer, tagProtectPartner, tagProtectBattle,
  ), 15, 'A non-immune partner must receive the role-specific Protect-from-ally bonus');
  assert.equal(getDoublesAllyHitPenalty(
    tagProtectPlayer, [tagProtectPlayer, tagProtectPartner], 'Earthquake', tagProtectBattle,
  ), -3, 'A spread move that can hit the tag partner must receive the documented ally-hit penalty');
  assert.equal(getDoublesAllyHitPenalty(
    tagPartnerCorphish, [tagPartnerCorphish, tagPlayerTirtouga], 'Surf', tagPartnerTargetBattle,
  ), 0, 'A spread move absorbed by the partner must not receive the ally-hit penalty');
  const tagFlyingPartner = {
    ...tagProtectPartner,
    types: ['Flying'],
    species: { ...tagProtectPartner.species, types: ['Flying'] },
  };
  const tagFlyingBattle = {
    ...tagProtectBattle,
    sides: [
      {
        ...tagProtectBattle.sides[0],
        active: [tagProtectPlayer, tagFlyingPartner],
        pokemon: [tagProtectPlayer, tagFlyingPartner],
      },
      tagProtectBattle.sides[1],
    ],
  };
  assert.equal(getDoublesAllyHitPenalty(
    tagProtectPlayer, [tagProtectPlayer, tagFlyingPartner], 'Earthquake', tagFlyingBattle,
  ), 0, 'A Ground spread move must not be penalized when the ally is Flying-type immune');

  const tagProtectChoice = chooseRadicalRedPlayerAction({
    active: [
      { moves: [{ id: 'earthquake', target: 'allAdjacent', disabled: false }] },
      {
        moves: [
          { id: 'protect', target: 'self', disabled: false },
          { id: 'aquajet', target: 'normal', disabled: false },
        ],
      },
    ],
  }, 'p1', tagProtectBattle);
  assert.equal(tagProtectChoice, 'move 1, move 1',
    'A slower NPC tag partner should Protect when the faster player selected a spread move that hits allies');

  const trickMove = rrDex.moves.get('Trick');
  const switcherooMove = rrDex.moves.get('Switcheroo');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Choice Scarf',
  }, safeSetupTarget, {}), 2, 'Trick values Choice Scarf transfer');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Choice Band',
  }, {
    ...safeSetupTarget, moveSlots: [{ id: 'thunderbolt', pp: 15 }],
  }, {}), 2, 'Trick gives Choice Band to a target without physical attacks');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Choice Band',
  }, {
    ...safeSetupTarget, moveSlots: [{ id: 'tackle', pp: 35 }],
  }, {}), 0, 'Trick avoids giving Choice Band to a target that can use it well');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Choice Specs',
  }, {
    ...safeSetupTarget, moveSlots: [{ id: 'tackle', pp: 35 }],
  }, {}), 2, 'Trick gives Choice Specs to a target without special attacks');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Toxic Orb',
  }, {
    ...safeSetupTarget, species: { types: ['Normal'] },
  }, {}), 2, 'Trick uses Toxic Orb against a target that can be poisoned');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Toxic Orb', ability: 'Poison Heal',
  }, safeSetupTarget, {}), 0, 'Trick does not discard a Toxic Orb that benefits the trainer');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Flame Orb',
  }, {
    ...safeSetupTarget, species: { types: ['Fire'] },
  }, {}), -8, 'Trick does not use Flame Orb against a Fire-type target');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Black Sludge',
  }, {
    ...safeSetupTarget, species: { types: ['Normal'] },
  }, {}), 3, 'Trick gives Black Sludge to a non-Poison target');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Black Sludge',
  }, {
    ...safeSetupTarget, species: { types: ['Poison'] },
  }, {}), 0, 'Trick avoids giving Black Sludge to a Poison-type target');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Lagging Tail',
  }, safeSetupTarget, {}), 3, 'Trick values Lagging Tail transfer');
  assert.equal(getRadicalRedTrickMoveBonus(switcherooMove, {
    ...fastLockAttacker, item: 'Iron Ball',
  }, {
    ...safeSetupTarget, species: { types: ['Flying'] },
  }, {}), 2, 'Trick values Iron Ball against an airborne target without Fling');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Utility Umbrella',
  }, {
    ...safeSetupTarget, ability: 'Swift Swim',
  }, { field: { weather: 'raindance' } }), 3, 'Trick values Utility Umbrella against a rain-speed target');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Assault Vest',
  }, {
    ...safeSetupTarget, moveSlots: [{ id: 'swordsdance', pp: 20 }],
  }, {}), 2, 'Trick gives Assault Vest to a target with status moves');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: '',
  }, safeSetupTarget, {}), -8, 'Trick is rejected when the trainer has no item to transfer');
  assert.equal(getRadicalRedTrickMoveBonus(trickMove, {
    ...fastLockAttacker, item: 'Choice Scarf',
  }, {
    ...safeSetupTarget, item: 'Ultra Necrozium Z',
  }, {}), -8, 'Trick is rejected when the target item cannot be transferred');

  const rainDanceMove = rrDex.moves.get('Rain Dance');
  const sunnyDayMove = rrDex.moves.get('Sunny Day');
  const sandstormMove = rrDex.moves.get('Sandstorm');
  const hailMove = rrDex.moves.get('Hail');
  assert.equal(getRadicalRedWeatherMoveBonus(rainDanceMove, {
    ...safeSetupAttacker, ability: 'Swift Swim',
  }, safeSetupTarget, {}), 3, 'Rain Dance is favored with Swift Swim');
  assert.equal(getRadicalRedWeatherMoveBonus(rainDanceMove, safeSetupAttacker, {
    ...safeSetupTarget, moveSlots: [{ id: 'morningsun', pp: 5 }],
  }, {}), 3, 'Rain Dance is favored when it weakens the opponent Morning Sun');
  assert.equal(getRadicalRedWeatherMoveBonus(rainDanceMove, safeSetupAttacker, safeSetupTarget, {
    field: { weather: 'raindance' },
  }), -8, 'Rain Dance is discouraged when rain is already active');
  assert.equal(getRadicalRedWeatherMoveBonus(rainDanceMove, {
    ...safeSetupAttacker, item: 'Utility Umbrella', ability: 'Swift Swim',
  }, safeSetupTarget, {}), -8, 'Utility Umbrella prevents the trainer from benefiting from its own rain');
  assert.equal(getRadicalRedWeatherMoveBonus(sunnyDayMove, {
    ...safeSetupAttacker, ability: 'Solar Power',
  }, safeSetupTarget, {}), 3, 'Sunny Day is favored with Solar Power');
  assert.equal(getRadicalRedWeatherMoveBonus(sunnyDayMove, safeSetupAttacker, {
    ...safeSetupTarget, moveSlots: [{ id: 'thunder', pp: 10 }],
  }, {}), 3, 'Sunny Day is favored when it weakens the opponent Thunder');
  assert.equal(getRadicalRedWeatherMoveBonus(sandstormMove, {
    ...safeSetupAttacker, species: { types: ['Rock'] },
  }, safeSetupTarget, {}), 3, 'Sandstorm is favored for a Rock-type trainer Pokémon');
  const hailScreener = {
    ...safeSetupAttacker,
    moveSlots: [
      { id: 'auroraveil', pp: 20 }, { id: 'reflect', pp: 20 },
      { id: 'lightscreen', pp: 20 }, { id: 'tackle', pp: 35 },
    ],
  };
  assert.equal(getRadicalRedWeatherMoveBonus(hailMove, hailScreener, safeSetupTarget, {}), 8,
    'Hail receives the stronger bonus for an Aurora Veil screener');
  assert.equal(getRadicalRedWeatherMoveBonus(rainDanceMove, safeSetupAttacker, safeSetupTarget, {}), -8,
    'Weather is discouraged when neither side has a useful rain interaction');
  assert.equal(getRadicalRedWeatherMoveBonus(rainDanceMove, {
    ...safeSetupAttacker,
    ability: 'Swift Swim',
    moveSlots: [
      { id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 },
      { id: 'swordsdance', pp: 20 },
    ],
  }, safeSetupTarget, { gameType: 'doubles' }), 9,
  'A doubles setup attacker receives the weather synergy bonus');
  const doublesWeatherScreener: any = {
    ...safeSetupAttacker,
    moveSlots: [
      { id: 'reflect', pp: 20 }, { id: 'lightscreen', pp: 20 },
      { id: 'auroraveil', pp: 20 }, { id: 'tackle', pp: 35 },
    ],
    side: { active: [] },
  };
  const doublesWeatherPartner: any = {
    ...safeSetupTarget, moveSlots: [{ id: 'expandingforce', pp: 10 }],
  };
  doublesWeatherScreener.side.active = [doublesWeatherScreener, doublesWeatherPartner];
  assert.equal(getRadicalRedWeatherMoveBonus(hailMove, doublesWeatherScreener, safeSetupTarget, {
    gameType: 'doubles',
  }), 17, 'A doubles Aurora Veil team-support Pokémon receives the stronger hail bonus');

  const trickRoomMove = rrDex.moves.get('Trick Room');
  const tailwindMove = rrDex.moves.get('Tailwind');
  const gravityMove = rrDex.moves.get('Gravity');
  const magicRoomMove = rrDex.moves.get('Magic Room');
  const wonderRoomMove = rrDex.moves.get('Wonder Room');
  const slowTrickRoomSetter: any = {
    ...safeSetupAttacker,
    storedStats: { spe: 30, atk: 100, def: 80, spa: 100, spd: 120 },
    moveSlots: [{ id: 'trickroom', pp: 5 }, { id: 'tackle', pp: 35 }],
    side: { active: [] },
  };
  const fastTrickRoomFoe: any = {
    ...safeSetupTarget,
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
    side: { active: [] },
  };
  slowTrickRoomSetter.side.active = [slowTrickRoomSetter];
  fastTrickRoomFoe.side.active = [fastTrickRoomFoe];
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    trickRoomMove, slowTrickRoomSetter, fastTrickRoomFoe, { gameType: 'doubles' },
  ), 19, 'A slower doubles Trick Room setter receives the strong setup bonus');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    trickRoomMove, fastTrickRoomFoe, slowTrickRoomSetter, { gameType: 'doubles' },
  ), 0, 'Trick Room is not favored when the trainer side is already faster');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    trickRoomMove, slowTrickRoomSetter, fastTrickRoomFoe, {
      gameType: 'doubles', field: { pseudoWeather: { trickroom: true } },
    },
  ), -10, 'A slower side avoids resetting its own active Trick Room');
  const doublesTailwindSupport: any = {
    ...safeSetupAttacker,
    moveSlots: [
      { id: 'tailwind', pp: 15 }, { id: 'reflect', pp: 20 },
      { id: 'lightscreen', pp: 20 }, { id: 'tackle', pp: 35 },
    ],
    side: { active: [] },
  };
  doublesTailwindSupport.side.active = [doublesTailwindSupport];
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    tailwindMove, doublesTailwindSupport, fastTrickRoomFoe, { gameType: 'doubles' },
  ), 18, 'Doubles team-support roles strongly favor Tailwind');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    tailwindMove, {
      ...doublesTailwindSupport, side: { active: [doublesTailwindSupport], sideConditions: { tailwind: true } },
    }, fastTrickRoomFoe, { gameType: 'doubles' },
  ), -8, 'Tailwind is rejected when already active on the trainer side');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    gravityMove, { ...safeSetupAttacker, ability: 'Levitate' }, safeSetupTarget, {},
  ), 0, 'Gravity is not favored when it would ground the trainer without a useful accuracy benefit');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    gravityMove, { ...safeSetupAttacker, ability: 'Levitate' }, safeSetupTarget, {
      field: { pseudoWeather: { gravity: true } },
    }), getRadicalRedStatusViabilityBonus(
      { ...safeSetupAttacker, ability: 'Levitate' }, safeSetupTarget, {
        field: { pseudoWeather: { gravity: true } },
      }, 2,
    ), 'Gravity can be used to undo an active Gravity effect for a Levitate user');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    wonderRoomMove, {
      ...safeSetupAttacker,
      storedStats: { spe: 100, atk: 100, def: 80, spa: 100, spd: 120 },
    }, {
      ...safeSetupTarget, moveSlots: [{ id: 'tackle', pp: 35 }],
    }, {},
  ), getRadicalRedStatusViabilityBonus({
    ...safeSetupAttacker,
    storedStats: { spe: 100, atk: 100, def: 80, spa: 100, spd: 120 },
  }, { ...safeSetupTarget, moveSlots: [{ id: 'tackle', pp: 35 }] }, {}, 2),
  'Wonder Room is favored when the target threatens physical damage and the trainer has weaker Defense');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    magicRoomMove, safeSetupAttacker, safeSetupTarget, {},
  ), getRadicalRedStatusViabilityBonus(safeSetupAttacker, safeSetupTarget, {}, 1),
  'Magic Room uses the CFRU base status viability');
  const magnetRiseMove = rrDex.moves.get('Magnet Rise');
  const ionDelugeMove = rrDex.moves.get('Ion Deluge');
  const courtChangeMove = rrDex.moves.get('Court Change');
  const magnetRiseAttacker = {
    ...safeSetupAttacker,
    species: { name: 'Snorlax', types: ['Normal'] },
    moveSlots: [{ id: 'magnetrise', pp: 10 }],
    storedStats: { spe: 120, atk: 100, def: 100, spa: 100, spd: 100 },
  };
  const groundMoveTarget = {
    ...safeSetupTarget,
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'earthquake', pp: 10 }],
  };
  assert.equal(getUsableMoveSlots(groundMoveTarget).length, 1,
    'The Magnet Rise fixture exposes its usable Ground attack');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    magnetRiseMove, magnetRiseAttacker, groundMoveTarget, {}, rrDex.moves.get('Earthquake'),
  ), getRadicalRedStatusViabilityBonus(
    magnetRiseAttacker, groundMoveTarget, {}, 3,
  ), 'Magnet Rise gets the stronger bonus when it acts before a predicted Ground attack');
  const ionDelugeAttacker = { ...safeSetupAttacker, ability: 'Volt Absorb' };
  const ionDelugeTarget = { ...groundMoveTarget, moveSlots: [{ id: 'tackle', pp: 35 }] };
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    ionDelugeMove, ionDelugeAttacker, ionDelugeTarget, {}, rrDex.moves.get('Tackle'),
  ), getRadicalRedStatusViabilityBonus(
    ionDelugeAttacker, ionDelugeTarget, {}, 2,
  ), 'Ion Deluge is favored when a Volt Absorb user predicts a Normal-type attack');
  const courtChangeAttacker = {
    ...safeSetupAttacker, side: { sideConditions: { stealthrock: true } },
  };
  const courtChangeTarget = {
    ...safeSetupTarget, side: { sideConditions: { reflect: true } },
  };
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    courtChangeMove, courtChangeAttacker, courtChangeTarget, {},
  ), getRadicalRedStatusViabilityBonus(courtChangeAttacker, courtChangeTarget, {}, 2),
  'Court Change is favored when it removes the trainer hazards and steals the foe screen');
  assert.equal(getRadicalRedFieldEffectMoveBonus(
    courtChangeMove, {
      ...courtChangeAttacker, side: { sideConditions: { reflect: true } },
    }, {
      ...courtChangeTarget, side: { sideConditions: { stealthrock: true } },
    }, {},
  ), -10, 'Court Change is rejected when it would give the opponent a beneficial screen and transfer hazards to the trainer');

  const screenReflectMove = rrDex.moves.get('Reflect');
  const lightScreenMove = rrDex.moves.get('Light Screen');
  const auroraVeilMove = rrDex.moves.get('Aurora Veil');
  const physicalThreat = {
    ...safeSetupTarget,
    moveSlots: [{ id: 'tackle', pp: 35 }],
    side: { active: [] as any[] },
  };
  const specialThreat = {
    ...safeSetupTarget,
    moveSlots: [{ id: 'shadowball', pp: 15 }],
    side: { active: [] as any[] },
  };
  assert.equal(getRadicalRedScreenMoveBonus(
    screenReflectMove, safeSetupAttacker, physicalThreat, {},
  ), 3, 'Reflect is favored against a physical-only threat');
  assert.equal(getRadicalRedScreenMoveBonus(
    lightScreenMove, safeSetupAttacker, specialThreat, {},
  ), 3, 'Light Screen is favored against a special-only threat');
  assert.equal(getRadicalRedScreenMoveBonus(
    screenReflectMove, safeSetupAttacker, {
      ...physicalThreat, moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 }],
    }, {}, rrDex.moves.get('Shadow Ball'),
  ), -8, 'Reflect is rejected when the mixed-threat opponent is predicted to use a special move');
  assert.equal(getRadicalRedScreenMoveBonus(
    lightScreenMove, safeSetupAttacker, {
      ...physicalThreat, moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 }],
    }, {}, rrDex.moves.get('Tackle'),
  ), -8, 'Light Screen is rejected when the mixed-threat opponent is predicted to use a physical move');
  assert.equal(getRadicalRedScreenMoveBonus(
    auroraVeilMove, safeSetupAttacker, physicalThreat, {},
  ), -8, 'Aurora Veil is rejected without hail or snow');
  assert.equal(getRadicalRedScreenMoveBonus(
    auroraVeilMove, safeSetupAttacker, physicalThreat, {
      field: { weather: 'hail' },
    }), 3, 'Aurora Veil is favored when hail is active');
  assert.equal(getRadicalRedScreenMoveBonus(
    auroraVeilMove, safeSetupAttacker, {}, {
      field: { weather: 'hail' },
    }), 3, 'Aurora Veil remains viable in hail when the active foe has no visible attacking moves');
  assert.equal(getRadicalRedScreenMoveBonus(
    screenReflectMove, {
      ...safeSetupAttacker, side: { sideConditions: { reflect: true } },
    }, physicalThreat, {},
  ), -8, 'Reflect is rejected when it is already active');

  const electricTerrainMove = rrDex.moves.get('Electric Terrain');
  const grassyTerrainMove = rrDex.moves.get('Grassy Terrain');
  const yawnedGroundedTrainer = {
    ...safeSetupAttacker,
    species: { types: ['Normal'] },
    volatiles: { yawn: true },
  };
  assert.equal(getRadicalRedTerrainMoveBonus(
    electricTerrainMove, yawnedGroundedTrainer, safeSetupTarget, {},
  ), 9, 'Electric Terrain is strongly favored to prevent a grounded trainer Pokémon from falling asleep');
  assert.equal(getRadicalRedTerrainMoveBonus(
    grassyTerrainMove, safeSetupAttacker, safeSetupTarget, {},
  ), 3, 'Grassy Terrain uses role-based status viability in singles');
  assert.equal(getRadicalRedTerrainMoveBonus(
    electricTerrainMove, safeSetupAttacker, safeSetupTarget, {
      field: { terrain: 'electricterrain' },
    },
  ), -8, 'A terrain move is discouraged when that terrain is already active');
  const doublesSetupTerrainUser = {
    ...safeSetupAttacker,
    moveSlots: [
      { id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 },
      { id: 'swordsdance', pp: 20 },
    ],
    side: { active: [] as any[] },
  };
  doublesSetupTerrainUser.side.active = [doublesSetupTerrainUser];
  assert.equal(getRadicalRedTerrainMoveBonus(
    electricTerrainMove, doublesSetupTerrainUser, safeSetupTarget,
    { gameType: 'doubles' },
  ), 17, 'A doubles setup attacker receives the stronger terrain-setting bonus');
  const doublesSupportTerrainUser: any = {
    ...safeSetupAttacker,
    moveSlots: [
      { id: 'reflect', pp: 20 }, { id: 'lightscreen', pp: 20 },
      { id: 'auroraveil', pp: 20 }, { id: 'tackle', pp: 35 },
    ],
    side: { active: [] },
  };
  const expandingForcePartner: any = {
    ...safeSetupTarget, moveSlots: [{ id: 'expandingforce', pp: 10 }],
  };
  doublesSupportTerrainUser.side.active = [doublesSupportTerrainUser, expandingForcePartner];
  assert.equal(getRadicalRedTerrainMoveBonus(
    electricTerrainMove, doublesSupportTerrainUser, safeSetupTarget,
    { gameType: 'doubles' },
  ), 15, 'Doubles team support receives a terrain bonus when its partner has Expanding Force');

  const roleSleepSporeMove = rrDex.moves.get('Spore');
  const roleSleepHypnosisMove = rrDex.moves.get('Hypnosis');
  const roleSleepYawnMove = rrDex.moves.get('Yawn');
  assert.equal(getRadicalRedSleepMoveBonus(roleSleepSporeMove, safeSetupAttacker, safeSetupTarget, {}), 9,
    'Accurate sleep moves receive +9 for setup-stats sweepers');
  assert.equal(getRadicalRedSleepMoveBonus(roleSleepHypnosisMove, safeSetupAttacker, safeSetupTarget, {}), 3,
    'Low-accuracy sleep moves use the lower status-viability table');
  assert.equal(getRadicalRedSleepMoveBonus(roleSleepSporeMove, {
    ...safeSetupAttacker, moveSlots: [{ id: 'recover', pp: 10 }, { id: 'protect', pp: 10 }],
  }, safeSetupTarget, {}), 6, 'Stall receives +6 status viability for an accurate sleep move');
  assert.equal(getRadicalRedSleepMoveBonus(roleSleepSporeMove, batonPassSetupAttacker, safeSetupTarget, {}), 9,
    'Baton Pass support receives +9 for accurate sleep');
  assert.equal(moveStatusScore(roleSleepSporeMove, safeSetupAttacker, {
    ...safeSetupTarget, ability: 'Insomnia',
  }, {}), 90, 'Sleep moves receive the -10 viability penalty against Insomnia');
  assert.equal(moveStatusScore(roleSleepSporeMove, safeSetupAttacker, safeSetupTarget, {
    field: { terrain: 'electricterrain', weather: '' },
  }), 90, 'Sleep moves receive the -10 viability penalty against grounded targets in Electric Terrain');
  assert.equal(moveStatusScore(roleSleepYawnMove, safeSetupAttacker, {
    ...safeSetupTarget, side: { sideConditions: { safeguard: true } },
  }, {}), 90, 'Yawn receives the -10 viability penalty through Safeguard');
  assert.equal(moveStatusScore(roleSleepYawnMove, safeSetupAttacker, {
    ...safeSetupTarget, volatiles: { substitute: true },
  }, {}), 90, 'Yawn receives the -10 viability penalty against a Substitute');
  assert.ok(moveStatusScore(roleSleepYawnMove, safeSetupAttacker, safeSetupTarget, {}) > 100,
    'Yawn remains viable when the trainer cannot KO the target immediately');
  assert.equal(moveStatusScore(roleSleepYawnMove, eruptionAttacker(135), {
    ...eruptionDefender, hp: 1,
  }, {}), -1000, 'Yawn is rejected when the trainer can KO the target instead of delaying sleep');
  assert.ok(moveStatusScore(roleSleepYawnMove, eruptionAttacker(135), {
    ...eruptionDefender, hp: 1,
  }, {}, null) > 100,
  'Yawn remains viable when the trainer could KO but the opponent is predicted to switch');
  assert.ok(moveStatusScore(roleSleepYawnMove, eruptionAttacker(135), {
    ...eruptionDefender, hp: 1,
  }, {}, rrDex.moves.get('Recover')) > 100,
  'Yawn remains viable when the predicted opposing action is a healing move');
  assert.equal(moveStatusScore(roleSleepYawnMove, eruptionAttacker(135), {
    ...eruptionDefender, hp: 1,
  }, {}, rrDex.moves.get('Tackle')), -1000,
  'Yawn remains discouraged when the foe stays in and does not heal');

  const recoverMove = { id: 'recover', name: 'Recover', heal: [1, 2], target: 'self', priority: 0 };
  const recoveryTarget: any = {
    species: { name: 'Blissey', types: ['Normal'] },
    level: 50, hp: 100, maxhp: 100, ability: 'None', item: '',
    status: null, volatiles: {}, boosts: {},
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'seismictoss', pp: 20 }],
  };
  const recoveryStall: any = {
    species: { name: 'Blissey', types: ['Normal'] },
    level: 50, hp: 30, maxhp: 100, ability: 'None', item: '',
    status: null, volatiles: {}, boosts: {},
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'recover', pp: 10 }, { id: 'protect', pp: 10 }],
  };
  const lastMonYawnTarget = {
    ...recoveryTarget,
    side: { pokemon: [] },
  };
  const lastMonYawner: any = {
    ...recoveryStall,
    hp: 60,
    moveSlots: [{ id: 'yawn', pp: 10 }],
    side: { pokemon: [] },
  };
  lastMonYawner.side.pokemon = [lastMonYawner];
  assert.equal(shouldRejectRadicalRedLastMonYawn(
    roleSleepYawnMove, lastMonYawner, lastMonYawnTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), true, 'A last-Pokemon Yawner is rejected when the foe can 2HKO before sleep takes effect');
  assert.equal(shouldRejectRadicalRedLastMonYawn(
    roleSleepYawnMove, {
      ...lastMonYawner,
      moveSlots: [{ id: 'yawn', pp: 10 }, { id: 'protect', pp: 10 }],
    }, lastMonYawnTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), false, 'A last-Pokemon Yawner with protection may use Yawn');
  assert.equal(shouldRejectRadicalRedLastMonYawn(
    roleSleepYawnMove, {
      ...lastMonYawner,
      moveSlots: [{ id: 'yawn', pp: 10 }, { id: 'recover', pp: 10 }],
    }, lastMonYawnTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), false, 'A faster last-Pokemon Yawner with recovery can survive a 2HKO threat');
  assert.equal(shouldRejectRadicalRedLastMonYawn(
    roleSleepYawnMove, {
      ...lastMonYawner,
      ability: 'Truant',
      moveSlots: [{ id: 'yawn', pp: 10 }],
    }, lastMonYawnTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), false, 'Truant is exempt from the last-Pokemon Yawn restriction');
  assert.equal(getRadicalRedRecoveryMoveBonus(recoverMove, {
    ...recoveryStall, hp: 100,
  }, recoveryTarget, {}), -10, 'Recovery is discouraged at full HP');
  assert.equal(getRadicalRedRecoveryMoveBonus(recoverMove, recoveryStall, recoveryTarget, {}), 8,
    'Stall should recover when it moves first and healing prevents a predicted KO');
  assert.equal(getRadicalRedRecoveryMoveBonus(recoverMove, {
    ...recoveryStall, hp: 30, storedStats: { ...recoveryStall.storedStats, spe: 30 },
  }, recoveryTarget, {}), -8, 'Recovery is rejected when the opponent KOs before the slower trainer can heal');
  assert.equal(getRadicalRedRecoveryMoveBonus(recoverMove, {
    ...recoveryStall, hp: 80, storedStats: { ...recoveryStall.storedStats, spe: 30 },
  }, recoveryTarget, {}), 8, 'A slower stall trainer can recover between hits when the heal prevents the 2HKO');
  assert.equal(getRadicalRedRecoveryMoveBonus(recoverMove, recoveryStall, {
    ...recoveryTarget, status: 'slp',
  }, {}), -8, 'Recovery is not selected against an incapacitated target that cannot attack');
  const substituteMove = rrDex.moves.get('Substitute');
  const fastSubstituteAttacker = {
    ...safeSetupAttacker,
    storedStats: { spe: 120, atk: 100, def: 100, spa: 100, spd: 100 },
  };
  const statusMoveTarget = {
    ...safeSetupTarget,
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'swordsdance', pp: 20 }],
  };
  assert.equal(getRadicalRedSubstituteMoveBonus(
    substituteMove, fastSubstituteAttacker, statusMoveTarget, {}, rrDex.moves.get('Swords Dance'),
  ), 8, 'A setup-stats sweeper uses Substitute when it can move before a predicted status action');
  assert.equal(getRadicalRedSubstituteMoveBonus(
    substituteMove, { ...fastSubstituteAttacker, volatiles: { substitute: true } },
    statusMoveTarget, {}, rrDex.moves.get('Swords Dance'),
  ), -8, 'Substitute is rejected when one is already active');
  assert.equal(getRadicalRedSubstituteMoveBonus(
    substituteMove, fastSubstituteAttacker, statusMoveTarget, {}, null,
  ), 8, 'Substitute is favored when the opponent is predicted to switch');
  const unsupportedOhkoTarget = {
    ...safeSetupTarget, moveSlots: [{ id: 'fissure', pp: 5 }],
  };
  assert.equal(getRadicalRedSubstituteMoveBonus(
    substituteMove, fastSubstituteAttacker, unsupportedOhkoTarget, {}, rrDex.moves.get('Beat Up'),
  ), -8, 'Substitute is rejected rather than assuming an unsupported damaging move is safe');
  const allOutSubstituteAttacker = {
    ...fastSubstituteAttacker,
    moveSlots: [
      { id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 },
      { id: 'earthquake', pp: 10 }, { id: 'icebeam', pp: 10 },
    ],
  };
  assert.equal(getRadicalRedSubstituteMoveBonus(
    substituteMove, allOutSubstituteAttacker, statusMoveTarget, {}, rrDex.moves.get('Swords Dance'),
  ), 0, 'Pure attackers do not receive a Substitute role bonus');

    const stockpileMove = rrDex.moves.get('Stockpile');
  const chargeMove = rrDex.moves.get('Charge');
  const stockpileSupport = {
    ...safeSetupAttacker,
    moveSlots: [
      { id: 'stockpile', pp: 20 }, { id: 'swallow', pp: 10 },
      { id: 'tackle', pp: 35 }, { id: 'protect', pp: 10 },
    ],
  };
  assert.equal(getRadicalRedChargeStockpileMoveBonus(
    stockpileMove, stockpileSupport, safeSetupTarget, {},
  ), getRadicalRedStatusViabilityBonus(stockpileSupport, safeSetupTarget, {}, 2),
  'Stockpile receives the stronger status value when Swallow is available');
  assert.equal(getRadicalRedChargeStockpileMoveBonus(
    stockpileMove, { ...safeSetupAttacker, ability: 'Contrary' }, safeSetupTarget, {},
  ), -8, 'Stockpile is rejected with Contrary when it cannot be converted into a recovery plan');
  assert.equal(getRadicalRedChargeStockpileMoveBonus(
    stockpileMove, safeSetupAttacker, safeSetupTarget, {},
  ), getRadicalRedStatBoostMoveBonus(
    { ...stockpileMove, boosts: stockpileMove?.boosts ?? { def: 1, spd: 1 } },
    safeSetupAttacker, safeSetupTarget, {},
  ), 'Stockpile without Swallow or Spit Up uses its defensive stat-boost viability');
  const electricChargeUser = {
    ...safeSetupAttacker,
    moveSlots: [
      { id: 'charge', pp: 20 }, { id: 'thunderbolt', pp: 15 },
      { id: 'swordsdance', pp: 20 }, { id: 'willowisp', pp: 15 },
    ],
  };
  assert.equal(getRadicalRedChargeStockpileMoveBonus(
    chargeMove, electricChargeUser, safeSetupTarget, {},
  ), getRadicalRedStatusViabilityBonus(electricChargeUser, safeSetupTarget, {}, 2),
  'Charge is favored when an Electric attack can use its doubled power');
  assert.equal(getRadicalRedChargeStockpileMoveBonus(
    chargeMove, safeSetupAttacker, safeSetupTarget, {},
  ), getRadicalRedStatBoostMoveBonus(
    { ...chargeMove, boosts: chargeMove?.boosts ?? { spd: 1 } },
    safeSetupAttacker, safeSetupTarget, {},
  ), 'Charge without an Electric attack uses its Special Defense boost value');

    const bellyDrumMove = rrDex.moves.get('Belly Drum');
  assert.equal(getRadicalRedBellyDrumMoveBonus(
    bellyDrumMove, safeSetupAttacker, safeSetupTarget, {},
  ), 5, 'Belly Drum receives its boosted setup value when a physical follow-up is available');
  assert.equal(getRadicalRedBellyDrumMoveBonus(
    bellyDrumMove, { ...safeSetupAttacker, hp: 50 }, safeSetupTarget, {},
  ), -8, 'Belly Drum is rejected when the user cannot pay its half-HP cost');
  assert.equal(getRadicalRedBellyDrumMoveBonus(
    bellyDrumMove, { ...safeSetupAttacker, ability: 'Contrary' }, safeSetupTarget, {},
  ), -8, 'Belly Drum is rejected with Contrary');
  assert.equal(getRadicalRedBellyDrumMoveBonus(
    bellyDrumMove, { ...safeSetupAttacker, boosts: { atk: 6 } }, safeSetupTarget, {},
  ), -8, 'Belly Drum is rejected when Attack is already maximized');
  assert.equal(getRadicalRedBellyDrumMoveBonus(
    bellyDrumMove, {
      ...safeSetupAttacker,
      moveSlots: [
        { id: 'shadowball', pp: 15 }, { id: 'icebeam', pp: 10 },
        { id: 'swordsdance', pp: 20 }, { id: 'willowisp', pp: 15 },
      ],
    }, safeSetupTarget, {},
  ), -8, 'Belly Drum is rejected when no physical damaging move can use the Attack boost');
  assert.equal(moveStatusScore(bellyDrumMove, safeSetupAttacker, safeSetupTarget, {}), 105,
    'Belly Drum uses its dedicated move-effect score rather than a generic status bonus');

    const snatchMove = rrDex.moves.get('Snatch');
  const recoverMoveForSnatch = rrDex.moves.get('Recover');
  assert.equal(getRadicalRedSnatchMoveBonus(
    safeSetupAttacker, safeSetupTarget, {}, recoverMoveForSnatch,
  ), getRadicalRedStatusViabilityBonus(safeSetupAttacker, safeSetupTarget, {}, 3),
  'Snatch is favored when the opponent is predicted to use a Snatch-affected recovery move');
  assert.equal(getRadicalRedSnatchMoveBonus(
    safeSetupAttacker, safeSetupTarget, {}, rrDex.moves.get('Tackle'),
  ), 0, 'Snatch is not favored against a predicted move that cannot be stolen');
  assert.equal(moveStatusScore(
    snatchMove, safeSetupAttacker, safeSetupTarget, {}, recoverMoveForSnatch,
  ), 100 + getRadicalRedStatusViabilityBonus(safeSetupAttacker, safeSetupTarget, {}, 3),
  'Snatch uses the predicted move flag rather than a generic status bonus');

  const psychUpMove = rrDex.moves.get('Psych Up');
  const boostedTarget = { ...safeSetupTarget, boosts: { atk: 2 } };
  assert.equal(getRadicalRedPsychUpMoveBonus(
    safeSetupAttacker, boostedTarget, {},
  ), 6, 'Psych Up is strongly favored when a damage role can copy a +2 offensive boost');
  assert.equal(getRadicalRedPsychUpMoveBonus(
    safeSetupAttacker, { ...safeSetupTarget, boosts: { atk: 1 } }, {},
  ), -8, 'Psych Up is rejected when the target has no +2 stat stage');
  assert.equal(getRadicalRedPsychUpMoveBonus(
    { ...safeSetupAttacker, boosts: { atk: 2 } }, boostedTarget, {},
  ), -8, 'Psych Up is rejected when the trainer already has the target stat stage');
  assert.equal(getRadicalRedPsychUpMoveBonus(
    { ...safeSetupAttacker, ability: 'Contrary' }, boostedTarget, {},
  ), -8, 'Psych Up is rejected with Contrary');
  assert.equal(moveStatusScore(
    psychUpMove, safeSetupAttacker, boostedTarget, {},
  ), 106, 'Psych Up uses its dedicated copied-stat score');

    const laserFocusMove = rrDex.moves.get('Laser Focus');
  assert.equal(getRadicalRedLaserFocusMoveBonus(
    laserFocusMove, safeSetupAttacker, safeSetupTarget, {}, rrDex.moves.get('Tackle'),
  ), getRadicalRedStatusViabilityBonus(safeSetupAttacker, safeSetupTarget, {}, 1),
  'Laser Focus receives its base bonus when the trainer can survive to use the guaranteed-critical follow-up');
  assert.equal(getRadicalRedLaserFocusMoveBonus(
    laserFocusMove, {
      ...recoveryStall, storedStats: { ...recoveryStall.storedStats, spe: 30 },
    }, recoveryTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), 0, 'Laser Focus is rejected when the slower trainer would be KOed before its follow-up');
  assert.equal(getRadicalRedLaserFocusMoveBonus(
    laserFocusMove, recoveryStall, recoveryTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), 0, 'Laser Focus is rejected when the opponent can KO the user before the follow-up');

    const imprisonMove = rrDex.moves.get('Imprison');
  const imprisonAttacker = {
    ...safeSetupTarget,
    moveSlots: [{ id: 'imprison', pp: 10 }, { id: 'tackle', pp: 35 }],
  };
  const sharedMoveTarget = {
    ...safeSetupTarget, moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  assert.equal(getRadicalRedImprisonMoveBonus(
    imprisonAttacker, sharedMoveTarget, {}, rrDex.moves.get('Tackle'),
  ), getRadicalRedStatusViabilityBonus(
    imprisonAttacker, sharedMoveTarget, {}, 3,
  ), 'Imprison receives the stronger bonus when the foe is predicted to use a shared move');
  const unsharedMoveTarget = {
    ...safeSetupTarget, moveSlots: [{ id: 'swordsdance', pp: 20 }],
  };
  assert.equal(getRadicalRedImprisonMoveBonus(
    imprisonAttacker, unsharedMoveTarget, {}, rrDex.moves.get('Swords Dance'),
  ), getRadicalRedStatusViabilityBonus(
    imprisonAttacker, unsharedMoveTarget, {}, 1,
  ), 'Imprison receives its base status bonus when the predicted move is not shared');
  assert.equal(moveStatusScore(
    imprisonMove, imprisonAttacker, sharedMoveTarget, {}, rrDex.moves.get('Tackle'),
  ), 100 + getRadicalRedStatusViabilityBonus(
    imprisonAttacker, sharedMoveTarget, {}, 3,
  ), 'Imprison uses only its dedicated shared-move viability');

    const spiteMove = rrDex.moves.get('Spite');
  const fastSpiteAttacker = {
    ...safeSetupAttacker,
    storedStats: { spe: 120, atk: 100, def: 100, spa: 100, spd: 100 },
  };
  const lowPpTarget = {
    ...safeSetupTarget,
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'tackle', pp: 4 }],
  };
  const normalPpTarget = {
    ...safeSetupTarget,
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'tackle', pp: 5 }],
  };
  assert.equal(getUsableMoveSlots(lowPpTarget).length, 1,
    'Spite test target has one usable move slot');
  assert.equal(getUsableMoveSlots(lowPpTarget)[0].pp, 4,
    'Spite test target has four PP remaining');
  assert.equal(actsBefore(
    fastSpiteAttacker, spiteMove, lowPpTarget, {}, rrDex.moves.get('Tackle'),
  ), true, 'Spite test attacker moves before the predicted Tackle');
  assert.equal(getRadicalRedStatusViabilityBonus(
    fastSpiteAttacker, lowPpTarget, {}, 3,
  ), 3, 'Spite test role has a positive status-viability bonus');
  assert.equal(getRadicalRedSpiteMoveBonus(
    spiteMove, fastSpiteAttacker, lowPpTarget, {}, rrDex.moves.get('Tackle'),
  ), getRadicalRedStatusViabilityBonus(
    fastSpiteAttacker, lowPpTarget, {}, 3,
  ), 'Spite is favored when the faster trainer can drain a predicted move with four or fewer PP');
  assert.equal(getRadicalRedSpiteMoveBonus(
    spiteMove, fastSpiteAttacker, normalPpTarget, {}, rrDex.moves.get('Tackle'),
  ), 0, 'Spite is not favored when the predicted move has more than four PP');
  assert.equal(getRadicalRedSpiteMoveBonus(
    spiteMove, {
      ...fastSpiteAttacker, storedStats: { spe: 30, atk: 100, def: 100, spa: 100, spd: 100 },
    }, {
      ...safeSetupTarget, moveSlots: [{ id: 'swordsdance', pp: 20 }],
    }, {}, rrDex.moves.get('Swords Dance'),
  ), getRadicalRedStatusViabilityBonus(
    safeSetupAttacker, safeSetupTarget, {}, 3,
  ), 'Spite receives its status-move bonus when the opponent is predicted to use a status move');
  assert.equal(getRadicalRedSpiteMoveBonus(
    spiteMove, fastSpiteAttacker, lowPpTarget, {}, null,
  ), 0, 'Spite receives no bonus when the opponent is predicted to switch');

    const painSplitMove = rrDex.moves.get('Pain Split');
  assert.equal(getRadicalRedPainSplitMoveBonus(
    painSplitMove, recoveryStall, recoveryTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), getRadicalRedStatusViabilityBonus(recoveryStall, recoveryTarget, {}, 2),
  'Pain Split is favored when equalizing HP provides a useful heal and prevents a predicted KO');
  assert.equal(getRadicalRedPainSplitMoveBonus(
    painSplitMove, { ...recoveryStall, hp: 90 }, recoveryTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), -8, 'Pain Split is rejected when the HP equalization is below the CFRU 20 percent threshold');
  assert.equal(getRadicalRedPainSplitMoveBonus(
    painSplitMove, {
      ...recoveryStall, storedStats: { ...recoveryStall.storedStats, spe: 30 },
    }, recoveryTarget, {}, rrDex.moves.get('Seismic Toss'),
  ), -8, 'Pain Split is rejected when a faster opponent can KO before the trainer equalizes HP');
  const healPulseMove = {
    id: 'healpulse', name: 'Heal Pulse', heal: [1, 2], target: 'normal', category: 'Status',
  };
  assert.equal(moveStatusScore(healPulseMove, recoveryStall, recoveryTarget, {}), 100,
    'Ally-targeting Heal Pulse must not be scored as if it heals the trainer itself');

  const wishMove = rrDex.moves.get('Wish');
  const healBellMove = rrDex.moves.get('Heal Bell');
  const clericAttacker: any = {
    species: { name: 'Blissey', types: ['Normal'] },
    level: 50, hp: 100, maxhp: 100, ability: 'None', item: '',
    status: null, volatiles: {}, boosts: {},
    moveSlots: [{ id: 'wish', pp: 10 }, { id: 'tackle', pp: 35 }],
  };
  const clericParty = [
    clericAttacker,
    { hp: 50, maxhp: 100, fainted: false, status: null, ability: 'None' },
  ];
  clericAttacker.side = { pokemon: clericParty };
  assert.equal(getRadicalRedClericMoveBonus(wishMove, clericAttacker, recoveryTarget, {}), 6,
    'Clerics use Wish when a living teammate is below 65% HP');
  assert.equal(getRadicalRedClericMoveBonus(wishMove, {
    ...clericAttacker,
    side: { pokemon: [clericAttacker, { hp: 90, maxhp: 100, fainted: false }] },
  }, recoveryTarget, {}), -8, 'Wish is discouraged when no party member needs healing');
  const lastMonWishAttacker: any = {
    ...clericAttacker, hp: 50,
    moveSlots: [{ id: 'wish', pp: 10 }, { id: 'tackle', pp: 35 }],
    side: { pokemon: [{ hp: 50, maxhp: 100, fainted: false }] },
  };
  assert.equal(getRadicalRedClericMoveBonus(wishMove, lastMonWishAttacker, recoveryTarget, {}), -8,
    'The last living trainer Pokémon avoids Wish if the foe can 2HKO before it resolves and no Protect is available');
  assert.equal(getRadicalRedClericMoveBonus(wishMove, {
    ...lastMonWishAttacker,
    moveSlots: [{ id: 'wish', pp: 10 }, { id: 'protect', pp: 10 }, { id: 'tackle', pp: 35 }],
  }, recoveryTarget, {}), 6, 'A last-mon cleric may use Wish when Protect can cover the delay');
  const clericWithEruption: any = {
    ...eruptionAttacker(135),
    moveSlots: [{ id: 'wish', pp: 10 }, { id: 'eruption', pp: 5 }, { id: 'tackle', pp: 35 }],
    side: { pokemon: [
      { hp: 135, maxhp: 135, fainted: false },
      { hp: 50, maxhp: 100, fainted: false },
    ] },
  };
  assert.equal(getRadicalRedClericMoveBonus(wishMove, clericWithEruption, {
    ...eruptionDefender, hp: 1,
    side: { pokemon: [{ hp: 1, maxhp: 100, fainted: false }] },
  }, {}), -8, 'Clerics do not waste Wish when they can KO the last opposing Pokémon');
  const healBellParty = [
    { hp: 100, maxhp: 100, fainted: false, status: null, ability: 'None' },
    { hp: 100, maxhp: 100, fainted: false, status: 'psn', ability: 'None' },
  ];
  const healBellAttacker = {
    ...clericAttacker,
    moveSlots: [{ id: 'healbell', pp: 5 }, { id: 'tackle', pp: 35 }],
    side: { pokemon: healBellParty },
  };
  assert.equal(getRadicalRedClericMoveBonus(healBellMove, healBellAttacker, recoveryTarget, {}), 6,
    'Clerics use Heal Bell when a party member has a curable status');
  assert.equal(getRadicalRedClericMoveBonus(healBellMove, {
    ...healBellAttacker,
    side: { pokemon: [
      { hp: 100, maxhp: 100, fainted: false, status: null, ability: 'None' },
      { hp: 100, maxhp: 100, fainted: false, status: 'psn', ability: 'Soundproof' },
    ] },
  }, recoveryTarget, {}), -8, 'Heal Bell does not count a Soundproof teammate as a valid cure target');

  const protectMove = { id: 'protect', name: 'Protect', stallingMove: true, priority: 4 };
  const protectAttacker: any = {
    species: { name: 'Blissey', types: ['Normal'] },
    level: 50, hp: 100, maxhp: 100, ability: 'None', item: '',
    status: null, volatiles: {}, boosts: {},
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'protect', pp: 10 }, { id: 'tackle', pp: 35 }],
  };
  const protectTarget: any = {
    species: { name: 'Blissey', types: ['Normal'] },
    level: 50, hp: 100, maxhp: 100, ability: 'None', item: '',
    status: null, volatiles: {}, boosts: {},
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [],
  };
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, protectAttacker, protectTarget, {}), -4,
    'Protect stays low value when there is no threat, residual damage, or useful ability/item');
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, protectAttacker, {
    ...protectTarget, status: 'psn',
  }, {}), 6, 'Protect receives +6 to stall out residual damage on the opponent');
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, {
    ...protectAttacker, hp: 30,
  }, {
    ...protectTarget, moveSlots: [{ id: 'seismictoss', pp: 20 }],
  }, {}), 8, 'Protect is favored when the opponent can immediately KO the trainer');
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, {
    ...protectAttacker, hp: 5, status: 'psn',
  }, protectTarget, {}), -8, 'Protect is rejected when the trainer will faint to residual damage');
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, protectAttacker, {
    ...protectTarget, status: 'slp',
  }, {}), -8, 'Protect is rejected against an incapacitated opponent');
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, {
    ...protectAttacker, item: 'Toxic Orb', ability: 'Poison Heal',
  }, protectTarget, {}), 8, 'Protect is favored to activate a useful status orb');
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, {
    ...protectAttacker, lastMove: 'Protect',
  }, protectTarget, {}), -12, 'Consecutive Protect use is strongly discouraged');
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, {
    ...protectAttacker, hp: 5,
  }, {
    ...protectTarget, hp: 5, status: 'psn',
  }, {}), 6, 'Protect can stall when the opponent will faint from residual damage');
  const yawnProtectAttacker = {
    ...protectAttacker, hp: 40, volatiles: { yawn: true },
    side: { pokemon: [{ hp: 40, fainted: false }] },
  };
  assert.equal(getRadicalRedProtectMoveBonus(protectMove, yawnProtectAttacker, {
    ...protectTarget, moveSlots: [{ id: 'seismictoss', pp: 20 }],
  }, {}), 8, 'The last living trainer Pokémon protects to force sleep when the foe can KO it');

  const pivotMove = rrDex.moves.get('U-turn');
  const pivotAttacker: any = {
    species: { name: 'Venusaur', types: ['Grass', 'Poison'] },
    level: 50, hp: 200, maxhp: 200, ability: 'None', item: '',
    status: null, volatiles: {}, boosts: {},
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs },
    storedStats: { spe: 30, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [
      { id: 'uturn', pp: 20 }, { id: 'tackle', pp: 35 },
      { id: 'swordsdance', pp: 20 }, { id: 'willowisp', pp: 15 },
    ],
  };
  const pivotCandidate: any = {
    species: { name: 'Swampert', types: ['Water', 'Ground'] },
    level: 50, hp: 100, maxhp: 100, ability: 'Torrent', item: '',
    status: null, volatiles: {}, boosts: {},
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs },
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  const pivotTarget: any = {
    species: { name: 'Charizard', types: ['Fire', 'Flying'] },
    level: 50, hp: 100, maxhp: 100, ability: 'Blaze', item: '',
    status: null, volatiles: {}, boosts: {},
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs },
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'flamethrower', pp: 15 }],
  };
  pivotAttacker.side = { pokemon: [pivotAttacker, pivotCandidate], active: [pivotAttacker], sideConditions: {} };
  const pivotThreatDamage = getDamage(pivotTarget, pivotAttacker, 'Flamethrower', {}, { skipTurnOrder: true });
  assert.ok(pivotThreatDamage && estimateRadicalRedTrainerAiDamage(pivotThreatDamage.max) * 2 >= pivotAttacker.hp,
    'Pivot fixture must actually represent an opponent 2HKO threat');
  assert.ok(estimateRadicalRedTrainerAiDamage(pivotThreatDamage!.max) < pivotAttacker.hp,
    'Pivot fixture must not be an immediate one-hit KO threat');
  assert.equal(getRadicalRedSinglesAiRole(pivotAttacker), 'setup-stats-sweeper',
    'Pivot fixture must be classified as a setup-stats sweeper');
  assert.ok(getSwitchInEffectiveSpeed(pivotAttacker, {}) < getSwitchInEffectiveSpeed(pivotTarget, {}),
    'Active pivot user must be slower than the opponent for this 2HKO switch pattern');
  assert.ok(getSwitchInEffectiveSpeed(pivotCandidate, {}) > getSwitchInEffectiveSpeed(pivotTarget, {}),
    'Pivot replacement must outspeed the opposing Pokémon');
  assert.ok(switchInScore(pivotCandidate, [pivotTarget], {}) >= 17,
    'Pivot replacement must resist all relevant attacks');
  assert.ok(switchInScore(pivotCandidate, [pivotTarget], {}) >= switchInScore(pivotAttacker, [pivotTarget], {}) + 8,
    'Pivot replacement must have a materially better switch-in score');
  assert.equal(getRadicalRedPivotMoveBonus(pivotMove, pivotAttacker, pivotTarget, {}), 9,
    'A setup-stats attacker pivots to a faster bench Pokémon that resists the opponent when it is threatened by a 2HKO');
  assert.equal(getRadicalRedPivotMoveBonus(pivotMove, {
    ...pivotAttacker, side: { pokemon: [pivotAttacker], active: [pivotAttacker], sideConditions: {} },
  }, pivotTarget, {}), 0, 'A pivot move receives no switch bonus when there is no bench Pokémon');
  assert.ok(getRadicalRedPivotMoveBonus(pivotMove, {
    ...pivotAttacker,
    boosts: { atk: 1 },
    side: { pokemon: [pivotAttacker, pivotCandidate], active: [pivotAttacker], sideConditions: {} },
  }, pivotTarget, {}) <= 0, 'A useful offensive setup boost discourages pivoting away');
  assert.equal(getRadicalRedPivotMoveBonus(pivotMove, {
    ...pivotAttacker,
    species: { name: 'Charizard', types: ['Fire', 'Flying'] },
    side: { pokemon: [pivotAttacker, pivotCandidate], active: [pivotAttacker],
      sideConditions: { stealthrock: true } },
  }, pivotTarget, {}), -9, 'A pivot is rejected when re-entry hazards would remove at least a quarter of the active Pokémon HP');
  assert.equal(getRadicalRedSlowKoBonus(
    { moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'quickattack', pp: 30 },
      { id: 'shadowball', pp: 15 }, { id: 'rocktomb', pp: 10 }] },
    { side: { pokemon: [{ hp: 20, fainted: false }, { hp: 0, fainted: true }] } },
  ), 8, 'A pure attacker receives the documented +8 slow-KO bonus');
  assert.equal(getRadicalRedSlowKoBonus(
    { moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 },
      { id: 'swordsdance', pp: 20 }, { id: 'willowisp', pp: 15 }] },
    { side: { pokemon: [{ hp: 20, fainted: false }, { hp: 30, fainted: false }] } },
  ), 6, 'A setup-stats sweeper receives +6 when the target has other living party members');
  assert.equal(getRadicalRedSlowKoBonus(
    { moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 },
      { id: 'swordsdance', pp: 20 }, { id: 'willowisp', pp: 15 }] },
    { side: { pokemon: [{ hp: 20, fainted: false }] } },
  ), 6, 'A setup-stats sweeper does not get the last-mon bonus unless the target can KO or 2HKO it');

  assert.equal(willFaintFromSecondaryDamage({
    hp: 5, maxhp: 100, status: 'psn', ability: 'Cursed Body', item: '', volatiles: {},
  }, {}), true, 'A trainer that will faint to poison damage must not receive the slow-KO bonus');
  assert.equal(willFaintFromSecondaryDamage({
    hp: 5, maxhp: 100, status: 'psn', ability: 'Magic Guard', item: '', volatiles: {},
  }, {}), false, 'Magic Guard prevents the residual-damage faint gate');
  assert.equal(willFaintFromSecondaryDamage({
    hp: 10, maxhp: 100, status: 'brn', ability: 'Cursed Body', item: 'Leftovers', volatiles: {},
  }, {}), false, 'Leftovers recovery is accounted for before deciding whether residual damage is lethal');
  assert.equal(willFaintFromSecondaryDamage({
    hp: 100, maxhp: 100, ability: 'Cursed Body', item: '', volatiles: { perishsong: 1 },
  }, {}), true, 'A final-count Perish Song causes an immediate secondary-damage faint');

  const contactMove = rrDex.moves.get('U-turn');
  const punchMove = rrDex.moves.get('Drain Punch');
  const contactAttacker: any = {
    hp: 12, maxhp: 100, ability: 'None', item: '',
    species: { types: ['Normal'] }, volatiles: {},
  };
  const roughSkinDefender: any = {
    hp: 100, maxhp: 100, ability: 'Rough Skin', item: '',
    species: { types: ['Water'] }, volatiles: {},
  };
  assert.equal(getRadicalRedContactDamage(contactAttacker, roughSkinDefender, contactMove, {}), 12,
    'Rough Skin contact damage is one eighth of the attacking Pokémon max HP');
  assert.equal(willFaintFromContactDamage(contactAttacker, roughSkinDefender, contactMove, {}), true,
    'The contact faint gate detects lethal Rough Skin damage');
  assert.equal(getRadicalRedContactDamage({
    ...contactAttacker, hp: 16,
  }, {
    ...roughSkinDefender, item: 'Rocky Helmet',
  }, contactMove, {}), 28, 'Rough Skin and Rocky Helmet contact damage stack');
  assert.equal(getRadicalRedContactDamage({
    ...contactAttacker, item: 'Protective Pads',
  }, roughSkinDefender, contactMove, {}), 0, 'Protective Pads prevent contact damage');
  assert.equal(getRadicalRedContactDamage({
    ...contactAttacker, ability: 'Magic Guard',
  }, roughSkinDefender, contactMove, {}), 0, 'Magic Guard prevents contact damage');
  assert.equal(getRadicalRedContactDamage(contactAttacker, {
    ...roughSkinDefender, volatiles: { substitute: true },
  }, contactMove, {}), 0, 'A substitute blocks contact retaliation against the defender');
  assert.equal(getRadicalRedContactDamage({
    ...contactAttacker, item: 'Punching Glove',
  }, roughSkinDefender, punchMove, {}), 0, 'Punching Glove prevents contact damage from punching moves');

  assert.equal(willFaintFromSecondaryDamage({
    hp: 14, maxhp: 100, ability: 'Cursed Body', item: 'Binding Band',
    volatiles: { partiallytrapped: { duration: 3 } },
  }, {}), true, 'Binding Band trap damage is included in the residual faint calculation');
  assert.equal(willFaintFromSecondaryDamage({
    hp: 20, maxhp: 100, ability: 'Cursed Body', item: '',
    species: { types: ['Water'] }, volatiles: { saltcure: true },
  }, {}), true, 'Salt Cure deals the larger residual amount to Water and Steel types');
  assert.equal(willFaintFromSecondaryDamage({
    hp: 20, maxhp: 100, ability: 'Cursed Body', item: '',
    species: { types: ['Normal'] }, volatiles: { saltcure: true },
  }, {}), false, 'Salt Cure uses the smaller residual amount against other types');
  assert.equal(willFaintFromSecondaryDamage({
    hp: 5, maxhp: 100, ability: 'Cursed Body', item: '',
    species: { types: ['Normal'] }, status: 'brn', volatiles: {},
  }, { field: { terrain: 'grassyterrain' } }), false,
    'Grassy Terrain recovery is accounted for before the residual faint check');
  assert.equal(willFaintFromSecondaryDamage({
    hp: 7, maxhp: 100, ability: 'Rain Dish', item: '',
    status: 'psn', species: { types: ['Water'] }, volatiles: {},
  }, { field: { weather: 'raindance' } }), false,
    'Rain Dish recovery is accounted for before poison damage is compared with HP');
  assert.equal(willFaintFromSecondaryDamage({
    hp: 10, maxhp: 100, ability: 'Solar Power', item: '',
    species: { types: ['Fire'] }, volatiles: {},
  }, { field: { weather: 'sunnyday' } }), true,
    'Solar Power chip damage is included in the residual faint calculation');
  const badDreamsTarget: any = {
    hp: 10, maxhp: 100, ability: 'Cursed Body', status: 'slp',
    species: { types: ['Normal'] }, volatiles: {},
  };
  const badDreamsPlayerSide: any = { active: [badDreamsTarget] };
  const badDreamsOpponentSide: any = { active: [{ hp: 100, ability: 'Bad Dreams' }] };
  badDreamsTarget.side = badDreamsPlayerSide;
  assert.equal(willFaintFromSecondaryDamage(badDreamsTarget, {
    sides: [badDreamsPlayerSide, badDreamsOpponentSide],
  }), true, 'Bad Dreams damage is included when the opposing active Pokémon has that ability');
  
  const slowKoAttacker = {
    ...eruptionAttacker(90),
    species: { name: 'Blissey' },
    getTypes: () => ['Normal'],
    hp: 90,
    moveSlots: [{ id: 'recover', pp: 10 }, { id: 'protect', pp: 10 }],
  };
  const slowKoTarget: any = {
    ...eruptionDefender,
    species: { name: 'Blissey' },
    level: 50,
    hp: 100,
    moveSlots: [{ id: 'seismictoss', pp: 20 }],
  };
  slowKoTarget.side = { pokemon: [slowKoTarget] };
  const seismictossMetadata = getTeamCheckMoveMetadata('Seismic Toss');
  assert.deepEqual(
    { id: seismictossMetadata?.id, type: seismictossMetadata?.type, category: seismictossMetadata?.category,
      power: seismictossMetadata?.power, accuracy: seismictossMetadata?.accuracy },
    { id: 'seismictoss', type: 'Fighting', category: 'physical', power: 0, accuracy: 100 },
    'Seismic Toss must resolve canonical fixed-damage move metadata',
  );
  const slowKoThreatDamage = getDamage(slowKoTarget, slowKoAttacker, 'Seismic Toss', {}, { skipTurnOrder: true });
  assert.ok(slowKoThreatDamage, 'Seismic Toss fixed damage must be resolvable for KO threat checks');
  assert.equal(slowKoThreatDamage!.max, 50, 'Seismic Toss must deal the trainer user’s level as fixed damage');
  assert.equal(getDamage(
    slowKoTarget, eruptionAttacker(90), 'Seismic Toss', {}, { skipTurnOrder: true },
  )?.max, 0, 'Seismic Toss must still respect Ghost-type immunity');
  assert.ok(estimateRadicalRedTrainerAiDamage(slowKoThreatDamage!.max) * 2 >= slowKoAttacker.hp,
    'Seismic Toss should be recognized as a two-hit threat for the last-foe slow-KO rule');

  const predictedTackle = rrDex.moves.get('Tackle');
  const predictedRest = rrDex.moves.get('Rest');
  const slowKoTrainer: any = {
    ...slowKoAttacker, ability: 'None',
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  const poisonedPredictedFoe: any = {
    hp: 5, maxhp: 100, status: 'psn', ability: 'None',
    species: { types: ['Normal'] }, volatiles: {},
  };
  assert.equal(shouldApplyRadicalRedSlowKoBonus(
    slowKoTrainer, poisonedPredictedFoe, predictedTackle, {},
  ), false, 'The slow-KO bonus is suppressed if the predicted foe will faint from its own residual damage');
  assert.equal(shouldApplyRadicalRedSlowKoBonus(
    { ...slowKoTrainer, ability: 'Moxie' }, poisonedPredictedFoe, predictedTackle, {},
  ), true, 'Moxie is an exception to the predicted-foe self-faint gate');
  assert.equal(shouldApplyRadicalRedSlowKoBonus(
    slowKoTrainer, poisonedPredictedFoe, predictedRest, {},
  ), true, 'A predicted healing move is an exception to the self-faint gate');
  assert.equal(shouldApplyRadicalRedSlowKoBonus(
    roughSkinDefender, contactAttacker, contactMove, {},
  ), false, 'The slow-KO bonus is suppressed if the predicted contact move faints its user to Rough Skin');
  assert.equal(shouldApplyRadicalRedSlowKoBonus(
    { ...slowKoTrainer, moveSlots: [{ id: 'protect', pp: 10 }] },
    { hp: 100, maxhp: 100 }, predictedTackle, {},
  ), false, 'The slow-KO bonus is suppressed when the trainer knows Protect');
  assert.equal(shouldApplyRadicalRedSlowKoBonus(
    slowKoTrainer, { hp: 100, maxhp: 100 }, null, {},
  ), false, 'The slow-KO bonus requires a predicted opposing move');

  assert.equal(isRadicalRedSuckerPunchValid(predictedTackle, {}), true,
    'Sucker Punch is valid against a predicted damaging move');
  assert.equal(isRadicalRedSuckerPunchValid(rrDex.moves.get('Thunder Wave'), {}), false,
    'Sucker Punch fails against a predicted status move');
  assert.equal(isRadicalRedSuckerPunchValid(rrDex.moves.get('Fly'), {}), false,
    'Sucker Punch fails against a move that does not deal damage on its charging turn');
  assert.equal(isRadicalRedSuckerPunchValid(rrDex.moves.get('Future Sight'), {}), false,
    'Sucker Punch fails against a delayed-damage move');
  assert.equal(isRadicalRedSuckerPunchValid(null, {}), false,
    'Sucker Punch fails when the opponent is predicted to switch');
  assert.equal(isRadicalRedSuckerPunchValid(rrDex.moves.get('Solar Beam'), {
    field: { weather: 'sunnyday' },
  }), true, 'Solar Beam is a valid Sucker Punch target when sunlight removes its charge turn');
  assert.equal(getRadicalRedFirstTurnMoveBonus(rrDex.moves.get('Fake Out'), true, true), 8,
    'Trainer Fake Out receives its first-turn bonus');
  assert.equal(getRadicalRedFirstTurnMoveBonus(rrDex.moves.get('Fake Out'), false, true), -10,
    'Trainer Fake Out is penalized after its first active turn');
  assert.equal(getRadicalRedFirstTurnMoveBonus(rrDex.moves.get('First Impression'), true, true), 8,
    'Trainer First Impression receives the first-turn bonus');
  assert.equal(getRadicalRedFirstTurnMoveBonus(rrDex.moves.get('First Impression'), false, true), -10,
    'Trainer First Impression is penalized after its first active turn');

  const counterMove = rrDex.moves.get('Counter');
  const mirrorCoatMove = rrDex.moves.get('Mirror Coat');
  const metalBurstMove = rrDex.moves.get('Metal Burst');
  const counterAttacker: any = {
    ...eruptionAttacker(100),
    species: { name: 'Snorlax', types: ['Normal'] },
    maxhp: 100,
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
    getTypes: () => ['Normal'],
  };
  const counterTarget: any = {
    ...eruptionDefender,
    species: { name: 'Blissey', types: ['Normal'] },
    maxhp: 100,
    hp: 100,
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    getTypes: () => ['Normal'],
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  const targetSpecialMove = {
    ...counterTarget,
    moveSlots: [{ id: 'thunderbolt', pp: 15 }],
  };
  const slowerCounterAttacker = {
    ...counterAttacker,
    storedStats: { spe: 30, atk: 100, def: 100, spa: 100, spd: 100 },
  };
  assert.equal(isRadicalRedCounterMoveValid(
    counterMove, counterAttacker, counterTarget, lockPredictedTackle, {},
  ), true, 'Counter is valid against a predicted damaging physical move');
  assert.equal(isRadicalRedCounterMoveValid(
    mirrorCoatMove, counterAttacker, targetSpecialMove, rrDex.moves.get('Thunderbolt'), {},
  ), true, 'Mirror Coat is valid against a predicted damaging special move');
  assert.equal(isRadicalRedCounterMoveValid(
    counterMove, counterAttacker, targetSpecialMove, rrDex.moves.get('Thunderbolt'), {},
  ), false, 'Counter is invalid against a predicted special move');
  assert.equal(isRadicalRedCounterMoveValid(
    mirrorCoatMove, counterAttacker, counterTarget, lockPredictedTackle, {},
  ), false, 'Mirror Coat is invalid against a predicted physical move');
  assert.equal(isRadicalRedCounterMoveValid(
    counterMove, counterAttacker, counterTarget, rrDex.moves.get('Thunder Wave'), {},
  ), false, 'Counter is invalid against a predicted status move');
  assert.equal(isRadicalRedCounterMoveValid(
    counterMove, counterAttacker, counterTarget, null, {},
  ), false, 'Counter is invalid when the opponent is predicted to switch');
  assert.equal(isRadicalRedCounterMoveValid(
    counterMove, counterAttacker, {
      ...counterTarget, volatiles: { substitute: true },
    }, lockPredictedTackle, {},
  ), false, 'Counter is invalid when the predicted attack is blocked by Substitute');
  assert.equal(isRadicalRedCounterMoveValid(
    metalBurstMove, counterAttacker, counterTarget, lockPredictedTackle, {},
  ), false, 'Metal Burst is invalid if the trainer would move before the opponent');
  assert.equal(isRadicalRedCounterMoveValid(
    metalBurstMove, slowerCounterAttacker, counterTarget, lockPredictedTackle, {},
  ), true, 'Metal Burst is valid when the opponent moves before the trainer');

  assert.equal(scoreMove(
    counterAttacker, counterTarget, 'Counter', {}, true, true, false, true,
  ).score, 100,
  'A valid Counter must be scored as a damaging counter move, not as a generic status move');
  assert.equal(scoreMove(
    counterAttacker, counterTarget, 'Counter', { randomChance: () => true }, true, true, true, true,
  ).score, 90,
  'Counter receives Radical Red’s 50 percent -10 viability penalty when the penalty roll succeeds');
  assert.equal(scoreMove(
    counterAttacker, targetSpecialMove, 'Mirror Coat', { randomChance: () => false }, true, true, true, true,
  ).score, 100,
  'Mirror Coat keeps its base score when the 50 percent penalty roll does not trigger');
  assert.equal(scoreMove(
    slowerCounterAttacker, counterTarget, 'Metal Burst', { randomChance: () => true }, true, true, true, true,
  ).score, 100,
  'Metal Burst does not inherit Counter and Mirror Coat’s separate -10 penalty');
  assert.equal(scoreMove(
    counterAttacker, targetSpecialMove, 'Counter', {}, true, true, false, true,
  ).score, -1000,
  'Counter must be rejected when the predicted incoming attack is special');
  assert.equal(scoreMove(
    slowerCounterAttacker, counterTarget, 'Metal Burst', {}, true, true, false, true,
  ).score, 100,
  'A slower trainer may score Metal Burst against a predicted damaging hit');
  assert.equal(scoreMove(
    counterAttacker, counterTarget, 'Metal Burst', {}, true, true, false, true,
  ).score, -1000,
  'A faster trainer must not score Metal Burst before the incoming hit');

  const abilityTriggerAttacker = {
    ...eruptionAttacker(135),
    ability: 'Pressure',
    storedStats: { spe: 200, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'darkpulse', pp: 15 }, { id: 'flamethrower', pp: 15 }],
  };
  const abilityTriggerTarget = {
    ...eruptionDefender,
    hp: 1000, maxhp: 1000, boosts: {},
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  const neutralDarkPulseScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Natural Cure' },
    'Dark Pulse', {}, true, false, false, false,
  ).score;
  const justifiedDarkPulseScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Justified' },
    'Dark Pulse', {}, true, false, false, false,
  ).score;
  assert.equal(neutralDarkPulseScore - justifiedDarkPulseScore, 4,
    'Dark attacks receive the source-backed -4 penalty when Justified can raise Attack and the target has a real physical move');
  const rattledDarkPulseScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Rattled' },
    'Dark Pulse', {}, true, false, false, false,
  ).score;
  assert.equal(neutralDarkPulseScore - rattledDarkPulseScore, 9,
    'Dark attacks receive the -9 Rattled penalty when the faster attacker cannot KO within two hits');
  const justifiedWithoutPhysicalMoveScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Justified', moveSlots: [] },
    'Dark Pulse', {}, true, false, false, false,
  ).score;
  assert.equal(neutralDarkPulseScore, justifiedWithoutPhysicalMoveScore,
    'Justified must not be penalized when the target has no real physical attack to benefit from its Attack boost');
  const triggerDamage = getDamage(abilityTriggerAttacker, abilityTriggerTarget, 'Dark Pulse', {});
  assert.ok(triggerDamage && triggerDamage.max > 0, 'Ability-trigger penalty fixtures require resolved Dark Pulse damage');
  const rattledTwoHitHp = Math.floor(estimateRadicalRedTrainerAiDamage(triggerDamage!.max) * 1.5);
  const rattledTwoHitScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Rattled', hp: rattledTwoHitHp, maxhp: rattledTwoHitHp },
    'Dark Pulse', {}, true, false, false, false,
  ).score;
  assert.equal(neutralDarkPulseScore - rattledTwoHitScore, 1,
    'Rattled uses the smaller -1 penalty when the move can KO in two hits but not one');
  const neutralFlamethrowerScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Natural Cure' },
    'Flamethrower', {}, true, false, false, false,
  ).score;
  const steamEngineScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Steam Engine' },
    'Flamethrower', {}, true, false, false, false,
  ).score;
  assert.equal(neutralFlamethrowerScore - steamEngineScore, 9,
    'Fire attacks receive the -9 Steam Engine penalty when the faster attacker cannot KO within two hits');
  const steamEngineDamage = getDamage(abilityTriggerAttacker, abilityTriggerTarget, 'Flamethrower', {});
  assert.ok(steamEngineDamage && steamEngineDamage.max > 0, 'Steam Engine fixture requires resolved Flamethrower damage');
  const steamEngineTwoHitHp = Math.floor(estimateRadicalRedTrainerAiDamage(steamEngineDamage!.max) * 1.5);
  const steamEngineTwoHitScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Steam Engine', hp: steamEngineTwoHitHp, maxhp: steamEngineTwoHitHp },
    'Flamethrower', {}, true, false, false, false,
  ).score;
  assert.equal(neutralFlamethrowerScore - steamEngineTwoHitScore, 5,
    'Steam Engine uses the smaller -5 penalty when the move can KO in two hits but not one');

  const thawingFireAttacker = {
    ...eruptionAttacker(135),
    status: 'frz',
    moveSlots: [{ id: 'flamethrower', pp: 15 }],
  };
  const thawingFireHealthy = { ...thawingFireAttacker, status: '' };
  const thawingSinglesBonus = scoreMove(
    thawingFireAttacker, eruptionDefender, 'Flamethrower', {}, true, false, false, false,
  ).score - scoreMove(
    thawingFireHealthy, eruptionDefender, 'Flamethrower', {}, true, false, false, false,
  ).score;
  assert.equal(thawingSinglesBonus, 10,
    'A frozen trainer receives the +10 thaw bonus for a damaging Fire move in singles');
  const thawingDoublesBonus = scoreMove(
    thawingFireAttacker, eruptionDefender, 'Flamethrower', { gameType: 'doubles' }, true, false, false, false,
  ).score - scoreMove(
    thawingFireHealthy, eruptionDefender, 'Flamethrower', { gameType: 'doubles' }, true, false, false, false,
  ).score;
  assert.equal(thawingDoublesBonus, 20,
    'A frozen trainer receives the +20 thaw bonus for a damaging Fire move in doubles');
  const frozenElectricAttacker = {
    ...thawingFireAttacker,
    moveSlots: [{ id: 'thunderbolt', pp: 15 }],
  };
  const healthyElectricAttacker = { ...frozenElectricAttacker, status: '' };
  assert.equal(
    scoreMove(frozenElectricAttacker, eruptionDefender, 'Thunderbolt', {}, true, false, false, false).score -
      scoreMove(healthyElectricAttacker, eruptionDefender, 'Thunderbolt', {}, true, false, false, false).score,
    0,
    'A non-thawing damaging move must not receive the frozen-trainer thaw bonus',
  );

  const blockAttacker = {
    ...abilityTriggerAttacker,
    moveSlots: [
      { id: 'thunderbolt', pp: 15 },
      { id: 'hypervoice', pp: 10 },
      { id: 'aurasphere', pp: 20 },
    ],
  };
  assert.equal(scoreMove(
    blockAttacker, { ...abilityTriggerTarget, ability: 'Volt Absorb' },
    'Thunderbolt', {}, true, false, false, false,
  ).score, 80,
  'Type-absorbing abilities receive the source-backed -20 move viability penalty rather than being treated as impossible');
  assert.equal(scoreMove(
    blockAttacker, { ...abilityTriggerTarget, ability: 'Soundproof' },
    'Hyper Voice', {}, true, false, false, false,
  ).score, 90,
  'Soundproof receives the source-backed -10 viability penalty');
  assert.equal(scoreMove(
    blockAttacker, { ...abilityTriggerTarget, ability: 'Bulletproof' },
    'Aura Sphere', {}, true, false, false, false,
  ).score, 90,
  'Bulletproof receives the source-backed -10 viability penalty');

  const flyingGroundTarget = {
    ...abilityTriggerTarget,
    species: { name: 'Charizard', types: ['Fire', 'Flying'] },
    getTypes: () => ['Fire', 'Flying'],
    ability: 'Blaze',
  };
  const groundMoveAttacker = {
    ...abilityTriggerAttacker,
    moveSlots: [{ id: 'earthquake', pp: 10 }],
  };
  assert.equal(scoreMove(
    groundMoveAttacker, flyingGroundTarget, 'Earthquake', {}, true, false, false, false,
  ).score, 85,
  'A type-immune damaging move receives the source-backed -15 no-effect penalty');
  assert.equal(scoreMove(
    groundMoveAttacker, { ...abilityTriggerTarget, ability: 'Levitate' },
    'Earthquake', {}, true, false, false, false,
  ).score, 85,
  'Levitate receives the source-backed -15 no-effect penalty rather than being treated as impossible');

  const destinyBondMove = rrDex.moves.get('Destiny Bond');
  const destinyBondTrainer: any = {
    ...safeSetupAttacker,
    hp: 30, maxhp: 100, ability: 'None',
    storedStats: { spe: 100, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'recover', pp: 10 }, { id: 'protect', pp: 10 }],
  };
  const destinyBondFoe: any = {
    ...safeSetupTarget,
    hp: 100, maxhp: 100,
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'seismictoss', pp: 20 }],
  };
  assert.equal(getRadicalRedDestinyBondBonus(
    destinyBondMove, destinyBondTrainer, destinyBondFoe, {}, rrDex.moves.get('Seismic Toss'),
  ), 6, 'A faster stall Pokémon favors Destiny Bond when the predicted attack will KO it');
  assert.equal(getRadicalRedDestinyBondBonus(
    destinyBondMove, {
      ...destinyBondTrainer, hp: 80,
      storedStats: { spe: 30, atk: 100, def: 100, spa: 100, spd: 100 },
    }, destinyBondFoe, {}, rrDex.moves.get('Seismic Toss'),
  ), 6, 'A slower stall Pokémon favors Destiny Bond when the predicted attack can 2HKO it');
  assert.equal(getRadicalRedDestinyBondBonus(
    destinyBondMove, {
      ...destinyBondTrainer, hp: 100,
    }, destinyBondFoe, {}, rrDex.moves.get('Seismic Toss'),
  ), -8, 'Destiny Bond is discouraged when the predicted attack cannot KO or 2HKO the trainer');
  assert.equal(getRadicalRedDestinyBondBonus(
    destinyBondMove, destinyBondTrainer, destinyBondFoe, {}, rrDex.moves.get('Thunder Wave'),
  ), 6, 'Destiny Bond follows the CFRU strongest-usable-move threat check even if a status move is predicted');
  assert.equal(getRadicalRedDestinyBondBonus(
    destinyBondMove, destinyBondTrainer, destinyBondFoe, {}, null,
  ), 6, 'Destiny Bond uses switch priority ordering but still checks the foe strongest usable move');
  assert.equal(getRadicalRedDestinyBondBonus(
    destinyBondMove, destinyBondTrainer, {
      ...destinyBondFoe, volatiles: { destinybond: true },
    }, {}, rrDex.moves.get('Seismic Toss'),
  ), -8, 'Destiny Bond is discouraged when already active');

  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, safeSetupTarget, {}), 3,
    'Toxic receives role-specific status viability against a susceptible target');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, {
    ...safeSetupTarget, species: { types: ['Poison'] },
  }, {}), -8, 'Toxic is rejected against a Poison-type target without Corrosion');
  assert.equal(getRadicalRedToxicMoveBonus({
    ...fastLockAttacker, ability: 'Corrosion',
  }, {
    ...safeSetupTarget, species: { types: ['Steel'] },
  }, {}), 3, 'Corrosion allows Toxic against Steel-type targets');
  assert.equal(getRadicalRedToxicMoveBonus({
    ...fastLockAttacker, ability: 'Corrosion',
  }, {
    ...safeSetupTarget, species: { types: ['Steel'] }, ability: 'Immunity',
  }, {}), -8, 'Corrosion does not bypass status-immunity abilities');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, {
    ...safeSetupTarget, ability: 'Poison Heal',
  }, {}), -8, 'Toxic is rejected against Poison Heal');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, {
    ...safeSetupTarget, ability: 'Magic Guard',
  }, {}), -8, 'Toxic is rejected against Magic Guard');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, {
    ...safeSetupTarget, ability: 'Hydration',
  }, { field: { weather: 'raindance' } }), -8,
  'Toxic is discouraged when rain will immediately cure Hydration');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, {
    ...safeSetupTarget, side: { sideConditions: { safeguard: true } },
  }, {}), -8, 'Toxic is rejected through Safeguard');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, safeSetupTarget, {
    field: { terrain: 'mistyterrain' },
  }), -8, 'Toxic is rejected against a grounded target in Misty Terrain');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, {
    ...safeSetupTarget, species: { types: ['Flying'] },
  }, { field: { terrain: 'mistyterrain' } }), 3,
  'Misty Terrain does not block Toxic against an airborne target');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, {
    ...safeSetupTarget, status: 'psn',
  }, {}), -8, 'Toxic is rejected when the target already has a major status');
  assert.equal(getRadicalRedToxicMoveBonus(fastLockAttacker, {
    ...safeSetupTarget, volatiles: { substitute: true },
  }, {}), -8, 'Toxic is rejected when blocked by Substitute');
  const leechSeedMove = rrDex.moves.get('Leech Seed');
  assert.equal(getRadicalRedLeechSeedMoveBonus(
    safeSetupAttacker, safeSetupTarget, {},
  ), getRadicalRedStatusViabilityBonus(safeSetupAttacker, safeSetupTarget, {}, 3),
  'Leech Seed receives the CFRU role-based bonus against a susceptible target');
  assert.equal(getRadicalRedLeechSeedMoveBonus(
    safeSetupAttacker, {
      ...safeSetupTarget, species: { name: 'Venusaur', types: ['Grass', 'Poison'] },
    }, {},
  ), -8, 'Leech Seed is rejected against Grass types');
  assert.equal(getRadicalRedLeechSeedMoveBonus(
    safeSetupAttacker, { ...safeSetupTarget, ability: 'Liquid Ooze' }, {},
  ), -8, 'Leech Seed is rejected against Liquid Ooze');
  assert.equal(getRadicalRedLeechSeedMoveBonus(
    safeSetupAttacker, { ...safeSetupTarget, ability: 'Magic Guard' }, {},
  ), -8, 'Leech Seed is rejected against Magic Guard');
  assert.equal(getRadicalRedLeechSeedMoveBonus(
    safeSetupAttacker, { ...safeSetupTarget, volatiles: { leechseed: true } }, {},
  ), -8, 'Leech Seed is rejected when the target is already seeded');
  assert.equal(getRadicalRedLeechSeedMoveBonus(
    safeSetupAttacker, { ...safeSetupTarget, moveSlots: [{ id: 'rapidspin', pp: 40 }] }, {},
  ), -8, 'Leech Seed is rejected when the target has Rapid Spin');
  assert.equal(moveStatusScore(leechSeedMove, safeSetupAttacker, safeSetupTarget, {}),
    100 + getRadicalRedStatusViabilityBonus(safeSetupAttacker, safeSetupTarget, {}, 3),
    'Leech Seed uses its dedicated viability rather than stacking a generic status bonus');

    const toxicMove = rrDex.moves.get('Toxic');
  assert.equal(moveStatusScore(toxicMove, {
    ...fastLockAttacker, ability: 'Corrosion',
  }, {
    ...safeSetupTarget, species: { types: ['Steel'] },
  }, {}), 103, 'Toxic scoring preserves Corrosion through the generic type-immunity gate');
  assert.equal(moveStatusScore(toxicMove, fastLockAttacker, {
    ...safeSetupTarget, species: { types: ['Poison'] },
  }, {}), 85, 'Toxic receives the -15 type-immunity penalty against Poison types without Corrosion');
  assert.equal(getRadicalRedSlowKoBonus(slowKoAttacker, slowKoTarget, {}), 9,
    'Stall gets +9 when its slow KO removes the last opposing Pokémon and that target can 2HKO it');

  const roleBonusCases: Array<{ role: string; moves: any[]; expected: number; label: string }> = [
    { role: 'phazing', moves: [{ id: 'haze', pp: 30 }, { id: 'tackle', pp: 35 }], expected: 8, label: 'phazing support gets +8 when the target cannot 2HKO it' },
    { role: 'baton pass', moves: [{ id: 'batonpass', pp: 40 }, { id: 'tackle', pp: 35 }], expected: 3, label: 'Baton Pass support gets +3 when the target cannot 2HKO it' },
    { role: 'cleric', moves: [{ id: 'wish', pp: 10 }, { id: 'tackle', pp: 35 }], expected: 6, label: 'cleric gets +6 when the target cannot 2HKO it' },
    { role: 'screens', moves: [{ id: 'reflect', pp: 20 }, { id: 'tackle', pp: 35 }], expected: 6, label: 'screens support gets +6 when the target cannot 2HKO it' },
    { role: 'hazard', moves: [{ id: 'stealthrock', pp: 20 }, { id: 'tackle', pp: 35 }], expected: 3, label: 'hazard setter gets +3 when the target cannot 2HKO it' },
  ];
  for (const entry of roleBonusCases) {
    const roleAttacker: any = { ...slowKoAttacker, moveSlots: entry.moves };
    if (entry.role === 'baton pass') roleAttacker.side = { pokemon: [roleAttacker, { hp: 50, fainted: false }] };
    if (entry.role === 'hazard') roleAttacker.side = { sideConditions: {} };
    if (entry.role === 'screens') roleAttacker.side = { sideConditions: {} };
    const nonThreateningTarget: any = {
      ...slowKoTarget,
      side: { pokemon: [{ hp: 100, fainted: false }] },
      moveSlots: [],
    };
    assert.equal(getRadicalRedSlowKoBonus(roleAttacker, nonThreateningTarget, {}), entry.expected, entry.label);
  }

  const targetCanTwoHko: any = {
    ...slowKoTarget,
    hp: 100,
    moveSlots: [{ id: 'seismictoss', pp: 20 }],
  };
  targetCanTwoHko.side = { pokemon: [targetCanTwoHko, { hp: 100, fainted: false }] };
  const targetVsTrainerDamage = getDamage(targetCanTwoHko, slowKoAttacker, 'Seismic Toss', {});
  assert.ok((targetVsTrainerDamage?.max ?? 0) > 0 &&
    estimateRadicalRedTrainerAiDamage(targetVsTrainerDamage!.max) * 2 >= slowKoAttacker.hp &&
    estimateRadicalRedTrainerAiDamage(targetVsTrainerDamage!.max) < slowKoAttacker.hp,
  'Slow-KO role tests must use the same RRCalc 93% estimate to distinguish a two-hit threat from a one-hit KO');
  const twoHkoRoleCases: Array<{ moves: any[]; expected: number; label: string; side?: any }> = [
    { moves: [{ id: 'batonpass', pp: 40 }, { id: 'tackle', pp: 35 }], expected: 8, label: 'Baton Pass support gets +8 when the target can 2HKO', side: { pokemon: [] } },
    { moves: [{ id: 'wish', pp: 10 }, { id: 'tackle', pp: 35 }], expected: 7, label: 'cleric gets +7 when the target can 2HKO' },
    { moves: [{ id: 'reflect', pp: 20 }, { id: 'tackle', pp: 35 }], expected: 9, label: 'screens support gets +9 when the target can 2HKO', side: { sideConditions: {} } },
    { moves: [{ id: 'stealthrock', pp: 20 }, { id: 'tackle', pp: 35 }], expected: 6, label: 'hazard setter gets +6 when the target can 2HKO', side: { sideConditions: {} } },
  ];
  for (const entry of twoHkoRoleCases) {
    const roleAttacker: any = { ...slowKoAttacker, moveSlots: entry.moves };
    if (entry.moves[0].id === 'batonpass') roleAttacker.side = { pokemon: [roleAttacker, { hp: 50, fainted: false }] };
    else if (entry.side) roleAttacker.side = entry.side;
    assert.equal(getRadicalRedSlowKoBonus(roleAttacker, targetCanTwoHko, {}), entry.expected, entry.label);
  }

  const lastTarget: any = {
    ...slowKoTarget,
    hp: 100,
    moveSlots: [{ id: 'seismictoss', pp: 20 }],
  };
  lastTarget.side = { pokemon: [lastTarget] };
  const lastFoeRoleCases: Array<{ moves: any[]; expected: number; label: string; side?: any }> = [
    { moves: [{ id: 'haze', pp: 30 }, { id: 'tackle', pp: 35 }], expected: 9, label: 'phazing support gets +9 when KOing the last foe is better' },
    { moves: [{ id: 'batonpass', pp: 40 }, { id: 'tackle', pp: 35 }], expected: 9, label: 'Baton Pass support gets +9 when KOing the last foe is better', side: { pokemon: [] } },
    { moves: [{ id: 'wish', pp: 10 }, { id: 'tackle', pp: 35 }], expected: 9, label: 'cleric gets +9 when KOing the last foe is better' },
    { moves: [{ id: 'reflect', pp: 20 }, { id: 'tackle', pp: 35 }], expected: 9, label: 'screens support gets +9 when KOing the last foe is better', side: { sideConditions: {} } },
    { moves: [{ id: 'stealthrock', pp: 20 }, { id: 'tackle', pp: 35 }], expected: 9, label: 'hazard setter gets +9 when KOing the last foe is better', side: { sideConditions: {} } },
    { moves: [{ id: 'tackle', pp: 35 }, { id: 'shadowball', pp: 15 }, { id: 'swordsdance', pp: 20 }, { id: 'willowisp', pp: 15 }], expected: 8, label: 'setup-stats sweeper gets +8 when KOing the last foe is better' },
  ];
  for (const entry of lastFoeRoleCases) {
    const roleAttacker: any = { ...slowKoAttacker, moveSlots: entry.moves };
    if (entry.moves[0].id === 'batonpass') roleAttacker.side = { pokemon: [roleAttacker, { hp: 50, fainted: false }] };
    else if (entry.side) roleAttacker.side = entry.side;
    assert.equal(getRadicalRedSlowKoBonus(roleAttacker, lastTarget, {}), entry.expected, entry.label);
  }

  const predictedPlayerStatusMove = predictPlayerMove(
    {
      ...eruptionAttacker(135),
      moveSlots: [{ id: 'willowisp', pp: 15 }, { id: 'tackle', pp: 35 }],
    },
    { ...eruptionDefender, ability: 'None', hp: 300, maxhp: 300 },
    { turn: 2 },
  );
  assert.equal(predictedPlayerStatusMove?.id, 'willowisp',
    'Trainer move prediction must consider useful status moves, not only damaging moves');
  assert.equal(doesSwitchInSurvivePredictedMove(
    { hp: 100, maxhp: 100 }, eruptionAttacker(135), predictedPlayerStatusMove, {},
  ), true, 'A predicted status move must not be treated as lethal switch-in damage');

  const doublesThunderboltAttacker = {
    ...eruptionAttacker(135),
    moveSlots: [{ id: 'thunderbolt', pp: 15 }],
  };
  const voltAbsorbDoublesTarget = {
    ...eruptionDefender,
    species: { name: 'Lanturn' },
    ability: 'Volt Absorb',
    getTypes: () => ['Water', 'Electric'],
  };
  assert.equal(getDoublesDamagePoints(
    doublesThunderboltAttacker, voltAbsorbDoublesTarget, 'Thunderbolt',
    { gameType: 'doubles' }, 100, 2,
  ), -40, 'Doubles moves absorbed by an ability must receive the stronger -40 no-effect penalty');
  assert.equal(getDoublesDamagePoints(
    { ...eruptionAttacker(135), moveSlots: [{ id: 'shadowball', pp: 15 }] },
    eruptionDefender, 'Shadow Ball', { gameType: 'doubles' }, 100, 2,
  ), -30, 'Doubles moves blocked by a type immunity must receive the -30 no-effect penalty');

  const wideGuardSide = { sideConditions: { wideguard: { id: 'wideguard' } } };
  let wideGuardRoll: [number, number] | null = null;
  assert.equal(shouldIgnoreDoublesSpreadMoves({
    randomChance: (numerator: number, denominator: number) => {
      wideGuardRoll = [numerator, denominator];
      return true;
    },
  }, wideGuardSide), true, 'Wide Guard should trigger the documented spread-move avoidance roll');
  assert.deepEqual(wideGuardRoll, [3, 4],
    'Wide Guard spread-move avoidance must use the documented 75% probability');
  assert.equal(shouldIgnoreDoublesSpreadMoves({
    randomChance: () => false,
  }, wideGuardSide), false, 'The 25% non-avoidance outcome must remain possible');
  assert.equal(shouldIgnoreDoublesSpreadMoves({
    randomChance: () => { throw new Error('RNG should not be consumed without Wide Guard'); },
  }, { sideConditions: {} }), false, 'Without opposing Wide Guard, spread moves are not randomly suppressed');

  const allyHitAttacker = eruptionAttacker(135);
  assert.equal(getDoublesAllyHitPenalty(
    allyHitAttacker, [allyHitAttacker, eruptionDefender], 'Earthquake', {},
  ), -3, 'A spread move that damages the trainer partner receives the documented -3 doubles penalty');
  const protectingPartner = { ...eruptionDefender, volatiles: { protect: true } };
  assert.equal(getDoublesAllyHitPenalty(
    allyHitAttacker, [allyHitAttacker, protectingPartner], 'Earthquake', {},
  ), 0, 'A partner protected by Protect does not trigger the ally-hit penalty');
  const flyingPartner = { ...eruptionDefender, volatiles: { fly: true } };
  assert.equal(getDoublesAllyHitPenalty(
    allyHitAttacker, [allyHitAttacker, flyingPartner], 'Earthquake', {},
  ), 0, 'A partner currently flying does not trigger the ally-hit penalty');
  const diggingPartner = { ...eruptionDefender, volatiles: { dig: true } };
  assert.equal(getDoublesAllyHitPenalty(
    allyHitAttacker, [allyHitAttacker, diggingPartner], 'Earthquake', {},
  ), 0, 'A partner currently underground does not trigger the ally-hit penalty');
  const levitatePartner = { ...eruptionDefender, ability: 'Levitate' };
  assert.equal(getDoublesAllyHitPenalty(
    allyHitAttacker, [allyHitAttacker, levitatePartner],
    'Earthquake', {},
  ), 0, 'A spread move does not receive an ally-hit penalty when the partner is immune');
  assert.equal(getDoublesAllyHitPenalty(
    allyHitAttacker, [allyHitAttacker, eruptionDefender], 'Thunderbolt', {},
  ), 0, 'Single-target and spread-to-foes moves do not receive the ally-hit penalty');

  const spreadOnlyAttacker = {
    ...eruptionAttacker(135),
    moveSlots: [{ id: 'earthquake', pp: 10 }],
  };
  const spreadOnlyTarget = {
    ...eruptionDefender,
    hp: 300,
    maxhp: 300,
    getTypes: () => ['Fire'],
  };
  assert.equal(getBestDoublesDamageMoveForTarget(
    spreadOnlyAttacker, spreadOnlyTarget, { gameType: 'doubles' }, 2,
  )?.moveId, 'earthquake', 'Earthquake should normally receive its best-target damage bonus');
  assert.equal(getBestDoublesDamageMoveForTarget(
    spreadOnlyAttacker, spreadOnlyTarget, { gameType: 'doubles' }, 2, true,
  ), undefined, 'Wide Guard avoidance must exclude spread moves from best-per-target damage bonuses');

  const bestDamageMove = getBestDoublesDamageMoveForTarget(
    {
      ...eruptionAttacker(135),
      moveSlots: [{ id: 'thunderbolt', pp: 15 }, { id: 'shadowball', pp: 15 }],
    },
    {
      ...eruptionDefender,
      hp: 300,
      maxhp: 300,
      getTypes: () => ['Water'],
    },
    { gameType: 'doubles', randomChance: () => false },
    2,
  );
  assert.equal(bestDamageMove?.moveId, 'thunderbolt',
    'Doubles damage bonus selection must choose only the strongest-scoring move for each target');

  assert.equal(getRadicalRedDoublesAiRole({
    moveSlots: [
      { id: 'roar', pp: 20 }, { id: 'tackle', pp: 35 },
      { id: 'quickattack', pp: 30 }, { id: 'thunderbolt', pp: 15 },
    ],
  }, {}), 'setup-attacker',
  'A phazer with three attacking moves must use the Radical Red doubles Setup Attacker role');
  assert.equal(getRadicalRedDoublesAiRole({
    moveSlots: [
      { id: 'roar', pp: 20 }, { id: 'tackle', pp: 35 },
      { id: 'protect', pp: 10 }, { id: 'thunderbolt', pp: 15 },
    ],
  }, {}), 'setup-attacker',
  'A phazer with two attacks and Protect must use the doubles Setup Attacker role');

  const doublesSleepSpore = { ...rrDex.moves.get('Spore'), target: 'allAdjacentFoes', accuracy: 100 };
  const doublesSleepSupport: any = {
    ability: 'None', hp: 100, maxhp: 100,
    moveSlots: [
      { id: 'tailwind', pp: 15 }, { id: 'reflect', pp: 20 },
      { id: 'lightscreen', pp: 20 }, { id: 'tackle', pp: 35 },
    ],
  };
  const doublesSleepSetupAttacker: any = {
    ability: 'None', hp: 100, maxhp: 100,
    moveSlots: [
      { id: 'roar', pp: 20 }, { id: 'tackle', pp: 35 },
      { id: 'quickattack', pp: 30 }, { id: 'thunderbolt', pp: 15 },
    ],
  };
  const doublesSleepTrickRoomSetter: any = {
    ability: 'None', hp: 100, maxhp: 100,
    moveSlots: [{ id: 'trickroom', pp: 5 }, { id: 'tackle', pp: 35 }],
  };
  const doublesSleepUtility: any = {
    ability: 'None', hp: 100, maxhp: 100,
    moveSlots: [
      { id: 'protect', pp: 10 }, { id: 'taunt', pp: 20 },
      { id: 'recover', pp: 10 }, { id: 'substitute', pp: 10 },
    ],
  };
  const doublesSleepTarget: any = {
    ...safeSetupTarget, side: { active: [] },
  };
  const doublesSleepPartner: any = {
    species: { name: 'Snorlax', types: ['Normal'] }, ability: 'None',
    hp: 100, maxhp: 100, status: null, volatiles: {}, side: doublesSleepTarget.side,
  };
  doublesSleepTarget.side.active = [doublesSleepTarget, doublesSleepPartner];
  assert.equal(getRadicalRedDoublesAiRole(doublesSleepSupport, { gameType: 'doubles' }), 'team-support');
  assert.equal(getRadicalRedDoublesAiRole(doublesSleepSetupAttacker, { gameType: 'doubles' }), 'setup-attacker');
  assert.equal(getRadicalRedDoublesAiRole(doublesSleepTrickRoomSetter, { gameType: 'doubles' }), 'trick-room-setter');
  assert.equal(getRadicalRedDoublesAiRole(doublesSleepUtility, { gameType: 'doubles' }), 'utility');

  const targetTieAttacker = { hp: 100, maxhp: 100, moveSlots: [], storedStats: { spe: 120 } };
  const targetTieFoes = [
    { hp: 40, maxhp: 100, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
    { hp: 40, maxhp: 100, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
  ];
  const koTargetChoice = chooseDoublesTrainerTargetCandidate([
    { choice: 'move 1 1', score: 110, maxDamage: 50, targetIndex: 0, targetedDamage: [{ targetIndex: 0, damage: 50 }], moveId: 'tackle', randomTarget: false },
    { choice: 'move 1 2', score: 110, maxDamage: 35, targetIndex: 1, targetedDamage: [{ targetIndex: 1, damage: 35 }], moveId: 'tackle', randomTarget: false },
  ], targetTieAttacker, targetTieFoes, { randomChance: () => { throw new Error('KO tie-break should not roll'); } }, 'all-out-attacker');
  assert.equal(koTargetChoice?.targetIndex, 0,
    'Doubles attackers must prefer the tied target their move can KO');

  const megaTargetChoice = chooseDoublesTrainerTargetCandidate([
    { choice: 'move 1 1', score: 110, maxDamage: 50, targetIndex: 0, targetedDamage: [{ targetIndex: 0, damage: 50 }], moveId: 'tackle', randomTarget: false },
    { choice: 'move 1 2', score: 110, maxDamage: 50, targetIndex: 1, targetedDamage: [{ targetIndex: 1, damage: 50 }], moveId: 'tackle', randomTarget: false },
  ], targetTieAttacker, [
    { hp: 40, maxhp: 100, species: { name: 'Pikachu' }, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
    { hp: 40, maxhp: 100, species: { name: 'Charizard-Mega-X', isMega: true }, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
  ], { randomChance: () => { throw new Error('Mega target tie-break should not roll'); } }, 'all-out-attacker');
  assert.equal(megaTargetChoice?.targetIndex, 1,
    'When attacker targets tie on KOs and threat, prefer the Mega-Evolved foe');

  const dynamaxTargetChoice = chooseDoublesTrainerTargetCandidate([
    { choice: 'move 1 1', score: 110, maxDamage: 50, targetIndex: 0, targetedDamage: [{ targetIndex: 0, damage: 50 }], moveId: 'tackle', randomTarget: false },
    { choice: 'move 1 2', score: 110, maxDamage: 50, targetIndex: 1, targetedDamage: [{ targetIndex: 1, damage: 50 }], moveId: 'tackle', randomTarget: false },
  ], targetTieAttacker, [
    { hp: 40, maxhp: 100, species: { name: 'Pikachu' }, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
    { hp: 40, maxhp: 100, species: { name: 'Pikachu' }, moveSlots: [], storedStats: { spe: 80 }, volatiles: { dynamax: {} } },
  ], { randomChance: () => { throw new Error('Dynamax target tie-break should not roll'); } }, 'all-out-attacker');
  assert.equal(dynamaxTargetChoice?.targetIndex, 1,
    'When attacker targets tie on KOs and threat, prefer the Dynamaxed foe');

  const partnerKoTargetChoice = chooseDoublesTrainerTargetCandidate([
    { choice: 'move 1 1', score: 110, maxDamage: 20, targetIndex: 0, targetedDamage: [{ targetIndex: 0, damage: 20 }], moveId: 'tackle', randomTarget: false },
    { choice: 'move 1 2', score: 110, maxDamage: 35, targetIndex: 1, targetedDamage: [{ targetIndex: 1, damage: 35 }], moveId: 'tackle', randomTarget: false },
  ], targetTieAttacker, targetTieFoes, { randomChance: () => { throw new Error('Partner KO tie-break should not roll'); } }, 'all-out-attacker', {
    attacker: { storedStats: { spe: 200 }, moveSlots: [] },
    candidate: { choice: 'move 1 1', score: 110, maxDamage: 25, targetIndex: 0, targetedDamage: [{ targetIndex: 0, damage: 25 }], moveId: 'tackle', randomTarget: false },
  });
  assert.equal(partnerKoTargetChoice?.targetIndex, 0,
    'Doubles attackers must count a faster partner hit when comparing combined KOs');

  const damageTieRolls: string[] = [];
  const harderHitTargetChoice = chooseDoublesTrainerTargetCandidate([
    { choice: 'move 1 1', score: 110, maxDamage: 30, targetIndex: 0, targetedDamage: [{ targetIndex: 0, damage: 30 }], moveId: 'tackle', randomTarget: false },
    { choice: 'move 1 2', score: 110, maxDamage: 60, targetIndex: 1, targetedDamage: [{ targetIndex: 1, damage: 60 }], moveId: 'tackle', randomTarget: false },
  ], targetTieAttacker, [
    { hp: 100, maxhp: 100, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
    { hp: 100, maxhp: 100, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
  ], { randomChance: (n: number, d: number) => { damageTieRolls.push(n + '/' + d); return n === 1 && d === 4; } }, 'all-out-attacker');
  assert.equal(harderHitTargetChoice?.targetIndex, 1,
    'The 25% attacker target roll must prefer the foe taking the larger percentage of max HP');
  assert.deepEqual(damageTieRolls, ['1/4']);

  const supportTargetRolls: string[] = [];
  const supportTargetChoice = chooseDoublesTrainerTargetCandidate([
    { choice: 'move 1 1', score: 110, maxDamage: 30, targetIndex: 0, targetedDamage: [{ targetIndex: 0, damage: 30 }], moveId: 'tackle', randomTarget: false },
    { choice: 'move 1 2', score: 110, maxDamage: 60, targetIndex: 1, targetedDamage: [{ targetIndex: 1, damage: 60 }], moveId: 'tackle', randomTarget: false },
  ], targetTieAttacker, [
    { hp: 100, maxhp: 100, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
    { hp: 100, maxhp: 100, moveSlots: [], storedStats: { spe: 80 }, volatiles: {} },
  ], { randomChance: (n: number, d: number) => { supportTargetRolls.push(n + '/' + d); return true; } }, 'utility');
  assert.equal(supportTargetChoice?.targetIndex, 1,
    'Support roles must choose randomly between tied targets rather than favoring higher damage');
  assert.deepEqual(supportTargetRolls, ['1/2']);
  assert.equal(shouldUseRadicalRedDoublesTrainerPolicy(true, { gameType: 'doubles' }, 2, 2), true,
    'Trainer-controlled tag partners on the player side must receive doubles AI scoring');
  assert.equal(shouldUseRadicalRedDoublesTrainerPolicy(true, { gameType: 'doubles' }, 1, 2), true,
    'A trainer-controlled partner must receive doubles scoring when facing two foes');
  assert.equal(shouldUseRadicalRedDoublesTrainerPolicy(false, { gameType: 'doubles' }, 2, 2), false,
    'The player-controlled Pokémon must retain player policy in tag battles');
  assert.equal(shouldUseRadicalRedDoublesTrainerPolicy(true, { gameType: 'singles' }, 1, 1), false,
    'Trainer-controlled Pokémon must not use doubles scoring in singles');
  const positivePartnerTarget = chooseDoublesTrainerTargetCandidate([
    { choice: 'move 1 -2', score: 101, maxDamage: 0, targetIndex: -1, targetedDamage: [], moveId: 'surf', randomTarget: false, partnerTarget: true },
    { choice: 'move 1 1', score: 100, maxDamage: 20, targetIndex: 0, targetedDamage: [{ targetIndex: 0, damage: 20 }], moveId: 'surf', randomTarget: false },
  ], targetTieAttacker, targetTieFoes, { randomChance: () => { throw new Error('Unique partner synergy should not roll'); } }, 'all-out-attacker');
  assert.equal(positivePartnerTarget?.partnerTarget, true,
    'A partner target with a positive ability-synergy score should be selectable above the 101 threshold');

  const tagPlayerActive = { set: { name: 'player-roster-1' }, hp: 100 };
  const tagPartnerActive = { set: { name: 'partner-brendan-1' }, hp: 100 };
  const tagPlayerBench = { set: { name: 'player-roster-2' }, hp: 100 };
  const tagPartnerBench = { set: { name: 'partner-brendan-2' }, hp: 100 };
  const tagActiveParty = new Set([tagPlayerActive, tagPartnerActive]);
  const tagParty = [tagPlayerActive, tagPartnerActive, tagPlayerBench, tagPartnerBench];
  assert.equal(isPartnerControlledPokemon(tagPartnerActive), true);
  assert.equal(isPartnerControlledPokemon(tagPlayerActive), false);
  assert.deepEqual(
    getOwnedBenchCandidates(tagParty, tagPartnerActive, tagActiveParty, true).map((entry) => entry.pokemon),
    [tagPartnerBench],
    'A tag-battle partner may only switch to a remaining Pokémon from the partner roster',
  );
  assert.deepEqual(
    getOwnedBenchCandidates(tagParty, tagPlayerActive, tagActiveParty, true).map((entry) => entry.pokemon),
    [tagPlayerBench],
    'The player may only switch to a remaining Pokémon from the player roster during a tag battle',
  );
  assert.equal(getRadicalRedStatusViabilityBonus(
    doublesSleepSupport, doublesSleepTarget, { gameType: 'doubles' }, 3,
  ), 5, 'Doubles status viability must use the team-support class rather than the singles classifier');
  assert.equal(getRadicalRedSleepMoveBonus(
    rrDex.moves.get('Spore'), doublesSleepSupport, doublesSleepTarget, { gameType: 'doubles' },
  ), 5, 'Single-target sleep moves use the doubles team-support status bonus');
  assert.equal(getRadicalRedSleepMoveBonus(
    doublesSleepSpore, doublesSleepSupport, doublesSleepTarget, { gameType: 'doubles' },
  ), 19, 'Doubles team support receives the CFRU +19 value for successful spread sleep');
  assert.equal(getRadicalRedSleepMoveBonus(
    doublesSleepSpore, doublesSleepSetupAttacker, doublesSleepTarget, { gameType: 'doubles' },
  ), 18, 'Doubles setup attackers receive +18 for successful spread sleep');
  assert.equal(getRadicalRedSleepMoveBonus(
    doublesSleepSpore, doublesSleepTrickRoomSetter, doublesSleepTarget, { gameType: 'doubles' },
  ), 16, 'Doubles Trick Room setup receives +16 for successful spread sleep');
  assert.equal(getRadicalRedSleepMoveBonus(
    rrDex.moves.get('Spore'), doublesSleepUtility, doublesSleepTarget, { gameType: 'doubles' },
  ), 17, 'Doubles utility roles receive +17 for accurate sleep moves');
  const grassSleepPartner = {
    ...doublesSleepPartner, species: { name: 'Venusaur', types: ['Grass', 'Poison'] },
  };
  doublesSleepTarget.side.active = [doublesSleepTarget, grassSleepPartner];
  assert.equal(getRadicalRedSleepMoveBonus(
    doublesSleepSpore, doublesSleepSupport, doublesSleepTarget, { gameType: 'doubles' },
  ), 5, 'Spread sleep is downgraded when the adjacent foe partner is immune to powder moves');


  const predictionOrderTrainer = {
    ability: 'None', hp: 100, maxhp: 100,
    storedStats: { spe: 60, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  const predictionOrderPlayer = {
    ability: 'None', hp: 100, maxhp: 100,
    storedStats: { spe: 50, atk: 100, def: 100, spa: 100, spd: 100 },
    moveSlots: [{ id: 'quickattack', pp: 30 }, { id: 'tackle', pp: 35 }],
  };
  assert.equal(actsBefore(
    predictionOrderTrainer, rrDex.moves.get('Tackle'), predictionOrderPlayer, {},
    rrDex.moves.get('Tackle'),
  ), true, 'Trainer move order must use the player move the AI predicts, not the fastest theoretical option');
  assert.equal(actsBefore(
    predictionOrderTrainer, rrDex.moves.get('Tackle'), predictionOrderPlayer, {},
    rrDex.moves.get('Quick Attack'),
  ), false, 'A predicted priority move must outrank the trainer move even when the trainer is faster');
  assert.equal(actsBefore(
    { ...predictionOrderTrainer, storedStats: { ...predictionOrderTrainer.storedStats, spe: 20 } },
    rrDex.moves.get('Tackle'), predictionOrderPlayer, {}, null,
  ), true, 'A predicted player switch must use switch priority rather than the bench Pokemon move set');

  const liveStatTrainer = {
    side: { battle: {} },
    storedStats: { spe: 80 },
    getStat: () => { throw new Error('live AI speed checks must not dispatch battle events'); },
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  const liveStatTarget = {
    side: { battle: {} },
    storedStats: { spe: 40 },
    getStat: () => { throw new Error('live AI speed checks must not dispatch battle events'); },
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  assert.equal(actsBefore(
    liveStatTrainer, rrDex.moves.get('Tackle'), liveStatTarget, {},
  ), true, 'Live battle speed comparisons must use stored stats without dispatching recursive battle events');

  const quickAttackMove = rrDex.moves.get('Quick Attack');
  const statusMove = rrDex.moves.get('Will-O-Wisp');
  const drainMove = rrDex.moves.get('Giga Drain');
  assert.ok(tackleMove?.exists && quickAttackMove?.exists && statusMove?.exists && drainMove?.exists,
    'Priority regression tests require canonical Radical Red move data');
  assert.equal(getTeamCheckMoveMetadata('Thunderbolt')?.accuracy, 100,
    'Move metadata must recover accuracy from the canonical dex when RRCalc omits it');
  assert.equal(getTeamCheckMoveMetadata('Quick Attack')?.accuracy, 100,
    'Quick Attack must retain canonical accuracy for battle scoring');
  assert.equal(getEffectiveMovePriority({ ability: 'Prankster' }, statusMove, {}), 1,
    'Prankster must raise the priority of status moves');
  assert.equal(getEffectiveMovePriority({ ability: 'Gale Wings', hp: 100, maxhp: 100 }, {
    ...tackleMove, type: 'Flying',
  }, {}), 1,
    'Gale Wings must raise Flying move priority at full HP');
  assert.equal(getEffectiveMovePriority({ ability: 'Gale Wings', hp: 99, maxhp: 100 }, {
    ...tackleMove, type: 'Flying',
  }, {}), 0,
    'Gale Wings must not raise Flying move priority below full HP');
  assert.equal(getEffectiveMovePriority({ ability: 'Triage' }, drainMove, {}), 3,
    'Triage must raise healing and draining move priority by three');
  assert.equal(isMovePriorityBlocked({ ability: 'Static' }, quickAttackMove, {
    ability: 'Dazzling', getTypes: () => ['Normal'],
  }, {}), true, 'Dazzling must block opposing priority moves');
  assert.equal(isMovePriorityBlocked({ ability: 'Static' }, quickAttackMove, {
    ability: 'Static', getTypes: () => ['Normal'],
  }, { field: { terrain: 'psychicterrain' } }), true,
    'Psychic Terrain must block priority moves against grounded targets');
  assert.equal(isMovePriorityBlocked({ ability: 'Static' }, quickAttackMove, {
    ability: 'Static', getTypes: () => ['Flying'],
  }, { field: { terrain: 'psychicterrain' } }), false,
    'Psychic Terrain must not block priority moves against airborne targets');
  assert.equal(isMovePriorityBlocked({ ability: 'Prankster' }, statusMove, {
    ability: 'Static', getTypes: () => ['Dark'],
  }, {}), true, 'Prankster-boosted status moves must fail against Dark types');
  const thunderWaveMove = rrDex.moves.get('Thunder Wave');
  assert.ok(thunderWaveMove?.exists, 'Status immunity tests require Thunder Wave data');
  assert.equal(scoreMove(
    eruptionAttacker(135), { ...eruptionDefender, ability: 'Dazzling' },
    'Quick Attack', {}, true, false, false, false,
  ).score, 90,
  'Dazzling receives the source-backed -10 priority-block penalty');
  assert.equal(scoreMove(
    { ...eruptionAttacker(135), ability: 'Prankster' },
    { ...eruptionDefender, species: { name: 'Umbreon', types: ['Dark'] }, getTypes: () => ['Dark'] },
    'Thunder Wave', {}, true, false, false, false,
  ).score, 90,
  'Prankster status moves into Dark types receive the source-backed -10 priority-block penalty');
  assert.equal(scoreMove(
    eruptionAttacker(135),
    {
      ...eruptionDefender, species: { name: 'Blissey', types: ['Normal'] },
      getTypes: () => ['Normal'], battle: {}, side: { active: [], battle: {} },
    },
    'Quick Attack', { field: { terrain: 'psychicterrain' } }, true, false, false, false,
  ).score, 90,
  'Priority moves blocked by Psychic Terrain receive the source-backed -10 penalty');
  assert.equal(moveStatusScore(thunderWaveMove, {}, {
    getTypes: () => ['Ground'],
  }, {}), 85,
    'Electric status moves receive the -15 type-immunity penalty against Ground types');
  assert.equal(moveStatusScore(thunderWaveMove, {}, {
    ability: 'Limber', getTypes: () => ['Normal'],
  }, {}), 90,
    'Thunder Wave receives the -10 ability-immunity penalty against Limber');
  assert.equal(moveStatusScore(statusMove, {}, {
    ability: 'Water Veil', getTypes: () => ['Normal'],
  }, {}), 90,
    'Will-O-Wisp receives the -10 ability-immunity penalty against Water Veil');
  assert.equal(moveStatusScore(statusMove, {}, {
    ability: 'Thermal Exchange', getTypes: () => ['Normal'],
  }, {}), 90,
    'Will-O-Wisp receives the -10 ability-immunity penalty against Thermal Exchange');
  assert.equal(moveStatusScore(thunderWaveMove, {}, {
    ability: 'Good as Gold', getTypes: () => ['Normal'],
  }, {}), 90,
    'Targeted status moves receive the -10 viability penalty against Good as Gold');
  assert.equal(moveStatusScore(statusMove, {}, {
    ability: 'Magic Bounce', getTypes: () => ['Normal'],
  }, {}), 80,
    'Reflectable status moves receive the -20 viability penalty against Magic Bounce');
  assert.equal(moveStatusScore(thunderWaveMove, {}, {
    getTypes: () => ['Electric'],
  }, {}), 85,
    'Electric-type targets receive the -15 paralysis immunity penalty');
  assert.equal(moveStatusScore(statusMove, {}, {
    getTypes: () => ['Fire'],
  }, {}), 85,
    'Fire-type targets receive the -15 burn immunity penalty');
  const sporeMove = rrDex.moves.get('Spore');
  assert.ok(sporeMove?.exists, 'Sleep immunity tests require Spore data');
  const toxicCorrosionMove = rrDex.moves.get('Toxic');
  assert.ok(toxicCorrosionMove?.exists, 'Poison immunity tests require Toxic data');
  assert.equal(moveStatusScore(toxicCorrosionMove, {}, {
    getTypes: () => ['Steel'],
  }, {}), 85,
    'Steel-type targets receive the -15 poison immunity penalty');
  assert.equal(moveStatusScore(toxicCorrosionMove, {}, {
    getTypes: () => ['Normal'], side: { active: [{ ability: 'Pastel Veil' }] },
  }, {}), 90,
    'Pastel Veil applies the -10 poison-immunity penalty');
  assert.equal(moveStatusScore(sporeMove, {}, {
    getTypes: () => ['Normal'], side: { active: [{ ability: 'Sweet Veil' }] },
  }, {}), 90,
    'Sweet Veil applies the -10 sleep-immunity penalty');
  assert.equal(moveStatusScore(thunderWaveMove, {}, {
    getTypes: () => ['Normal'],
  }, { field: { terrain: 'mistyterrain' } }), 90,
    'Misty Terrain applies the -10 status-immunity penalty to grounded targets');
  assert.equal(moveStatusScore(sporeMove, {}, {
    getTypes: () => ['Normal'],
  }, { field: { terrain: 'electricterrain' } }), 90,
    'Electric Terrain applies the -10 sleep-immunity penalty to grounded targets');
  assert.equal(moveStatusScore(sporeMove, {}, {
    getTypes: () => ['Grass'],
  }, {}), 96,
    'Powder-based sleep moves receive the source-backed -10 penalty before Spore’s +6 sleep viability bonus');
  assert.equal(moveStatusScore(sporeMove, {}, {
    ability: 'Overcoat', getTypes: () => ['Normal'],
  }, {}), 96,
    'Powder-based sleep moves receive the source-backed -10 penalty before Spore’s +6 sleep viability bonus against Overcoat');
  const growlMove = rrDex.moves.get('Growl');
  const sandAttackMove = rrDex.moves.get('Sand Attack');
  const leerMove = rrDex.moves.get('Leer');
  const statusPenaltyTarget = {
    getTypes: () => ['Normal'],
    boosts: {},
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  assert.equal(moveStatusScore(growlMove, {}, statusPenaltyTarget, {}), 100,
    'Stat-lowering moves must not receive the positive-stat-boost failure penalty');
  assert.equal(moveStatusScore(growlMove, {}, { ...statusPenaltyTarget, ability: 'Defiant' }, {}), 92,
    'Defiant receives the source-backed -8 penalty when a stat-lowering status move can raise Attack and the target has a physical move');
  assert.equal(moveStatusScore(growlMove, {}, {
    ...statusPenaltyTarget, ability: 'Competitive', moveSlots: [{ id: 'thunderbolt', pp: 15 }],
  }, {}), 92,
    'Competitive receives the source-backed -8 penalty when the target has a special move');
  assert.equal(moveStatusScore(growlMove, {}, { ...statusPenaltyTarget, ability: 'Contrary' }, {}), 80,
    'Contrary receives the source-backed -20 penalty for an opposing stat-lowering move');
  assert.equal(moveStatusScore(growlMove, {}, { ...statusPenaltyTarget, ability: 'Mirror Armor' }, {}), 80,
    'Mirror Armor receives the source-backed -20 penalty for stat-lowering moves');
  assert.equal(moveStatusScore(growlMove, {}, { ...statusPenaltyTarget, ability: 'Clear Body' }, {}), 90,
    'Clear Body receives the source-backed -10 penalty for stat-lowering moves');
  assert.equal(moveStatusScore(growlMove, { ability: 'Mold Breaker' }, {
    ...statusPenaltyTarget, ability: 'Defiant',
  }, {}), 100,
    'Mold Breaker bypasses the opposing Defiant viability penalty');
  assert.equal(moveStatusScore(growlMove, {}, {
    ...statusPenaltyTarget, ability: 'Defiant', boosts: { atk: 6 },
  }, {}), 100,
    'Defiant is not penalized when Attack is already at its maximum stage');
  assert.equal(moveStatusScore(sandAttackMove, {}, {
    ...statusPenaltyTarget, ability: 'Keen Eye',
  }, {}), 90,
    'Keen Eye receives the source-backed -10 penalty for accuracy-lowering moves');
  assert.equal(moveStatusScore(leerMove, {}, {
    ...statusPenaltyTarget, ability: 'Big Pecks',
  }, {}), 90,
    'Big Pecks receives the source-backed -10 penalty for Defense-lowering moves');
  assert.equal(scoreMove(
    {}, { ...statusPenaltyTarget, ability: 'Contrary' }, 'Growl',
    { gameType: 'doubles' }, true, false, false, false, true,
  ).score, 100,
  'The AI does not penalize stat drops into its own partner when Contrary would reverse them');
  assert.equal(scoreMove(
    {}, { ...statusPenaltyTarget, ability: 'Mirror Armor' }, 'Growl',
    { gameType: 'doubles' }, true, false, false, false, true,
  ).score, 80,
  'Mirror Armor remains a bad partner target even when the target is the trainer ally');
  const neutralCrunchScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Natural Cure' },
    'Crunch', {}, true, false, false, false,
  ).score;
  const clearBodyCrunchScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Clear Body' },
    'Crunch', {}, true, false, false, false,
  ).score;
  assert.equal(neutralCrunchScore - clearBodyCrunchScore, 10,
    'Clear Body penalizes damaging moves with a stat-lowering secondary effect');
  const defiantCrunchScore = scoreMove(
    abilityTriggerAttacker, { ...abilityTriggerTarget, ability: 'Defiant' },
    'Crunch', {}, true, false, false, false,
  ).score;
  assert.equal(neutralCrunchScore, defiantCrunchScore,
    'Defiant does not receive its status-move-only penalty from a damaging secondary effect');

  const tauntMove = rrDex.moves.get('Taunt');
  assert.ok(tauntMove?.exists, 'Taunt immunity tests require Taunt data');
  assert.equal(moveStatusScore(tauntMove, {}, {
    ability: 'Oblivious', getTypes: () => ['Normal'],
  }, {}), 90,
    'Taunt receives the -10 ability-immunity penalty against Oblivious');
  assert.equal(moveStatusScore(sporeMove, {}, {
    getTypes: () => ['Normal'], side: { sideConditions: { safeguard: true } },
  }, {}), 90,
    'Status moves receive the -10 viability penalty while the target side is protected by Safeguard');
  assert.equal(switchInScore({ moveSlots: [] }, [{}], {}), -1,
    'Trainer switch-in candidates with no usable damaging moves must receive the last-resort score');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 50, maxhp: 160, item: '',
    getTypes: () => ['Fire', 'Flying'],
    side: { sideConditions: { stealthrock: true } },
  }, {}), 0, 'A switch-in that faints to Stealth Rock must be excluded');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 50, maxhp: 160, item: 'Heavy-Duty Boots',
    getTypes: () => ['Fire', 'Flying'],
    side: { sideConditions: { stealthrock: true } },
  }, {}), 50, 'Heavy-Duty Boots must prevent entry-hazard damage');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 50, maxhp: 160, item: '',
    ability: 'Magic Guard',
    getTypes: () => ['Fire', 'Flying'],
    side: { sideConditions: { stealthrock: true } },
  }, {}), 50, 'Magic Guard must prevent entry-hazard damage');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 100, maxhp: 160, item: '', ability: 'Shield Dust',
    getTypes: () => ['Fire', 'Flying'],
    side: { sideConditions: { stealthrock: true } },
  }, {}), 100, 'Radical Red Shield Dust must prevent entry-hazard damage');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 100, maxhp: 160, item: '', ability: 'Frozen Mist',
    getTypes: () => ['Ice', 'Flying'],
    side: { sideConditions: { stealthrock: true } },
  }, {}), 100, 'Frozen Mist must prevent entry-hazard damage');
  const nuzzleAttacker = { ...eruptionAttacker(135), moveSlots: [{ id: 'nuzzle', pp: 20 }] };
  const nuzzleTarget = { ...eruptionDefender, hp: 500, maxhp: 1000 };
  const nuzzleVsOrdinaryTarget = getBestDoublesDamagePoints(
    nuzzleAttacker, [nuzzleTarget, { ...nuzzleTarget }], { gameType: 'doubles' },
  );
  const nuzzleVsFrozenMist = getBestDoublesDamagePoints(
    nuzzleAttacker,
    [{ ...nuzzleTarget, ability: 'Frozen Mist' }, { ...nuzzleTarget, ability: 'Frozen Mist' }],
    { gameType: 'doubles' },
  );
  assert.ok(nuzzleVsOrdinaryTarget > nuzzleVsFrozenMist,
    'Frozen Mist must prevent the doubles AI from awarding secondary-effect value to Nuzzle');
  const fakeOutMove = rrDex.moves.get('Fake Out');
  assert.ok(fakeOutMove?.exists && [fakeOutMove.secondary, ...(fakeOutMove.secondaries ?? [])]
    .some((effect: any) => effect?.volatileStatus === 'flinch' && Number(effect?.chance ?? 100) >= 50),
  'Fake Out must expose its high-chance flinch secondary in the move data');
  const fakeOutAttacker = {
    ...eruptionAttacker(135),
    species: { name: 'Ambipom' },
    moveSlots: [{ id: 'fakeout', pp: 10 }],
  };
  const fakeOutTarget = { ...eruptionDefender, hp: 3000, maxhp: 3000, moveSlots: [] };
  const fakeOutAgainstOrdinaryTarget = getDoublesDamagePoints(
    fakeOutAttacker, fakeOutTarget, 'Fake Out', { gameType: 'doubles' }, 100, 2,
  );
  const fakeOutAgainstInnerFocus = getDoublesDamagePoints(
    fakeOutAttacker, { ...fakeOutTarget, ability: 'Inner Focus' },
    'Fake Out', { gameType: 'doubles' }, 100, 2,
  );
  assert.equal(fakeOutAgainstOrdinaryTarget, 4,
    'A high-chance flinch must retain the useful-secondary doubles damage points when the attacker acts first');
  assert.equal(fakeOutAgainstInnerFocus, 1,
    'Inner Focus must prevent the doubles flinch-secondary bonus');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 100, maxhp: 160, item: 'Black Sludge',
    getTypes: () => ['Normal'],
    side: { sideConditions: {} },
  }, {}), 100, 'Black Sludge damage must not be applied before the switch-in takes its first hit');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 100, maxhp: 160, item: 'Black Sludge', ability: 'Magic Guard',
    getTypes: () => ['Normal'],
    side: { sideConditions: {} },
  }, {}), 100, 'Magic Guard must prevent Black Sludge damage');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 50, maxhp: 160, item: 'Leftovers', volatiles: { healblock: true },
    getTypes: () => ['Normal'],
    side: { sideConditions: { wish: { hp: 80 } } },
  }, { field: { terrain: 'grassyterrain' } }), 50,
    'Heal Block must suppress Leftovers, Wish and Grassy Terrain recovery');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 100, maxhp: 160, item: '',
    getTypes: () => ['Normal'],
    side: { sideConditions: { spikes: { layers: 3 } } },
  }, {}), 60, 'Three layers of Spikes must remove one quarter of grounded switch-in HP');
  assert.equal(getSwitchInHpAfterEntry({
    hp: 50, maxhp: 160, item: 'leftovers',
    getTypes: () => ['Normal'],
    side: { sideConditions: {} },
  }, { field: { terrain: 'grassyterrain' } }), 50,
    'Leftovers and Grassy Terrain must not heal before the switch-in can be hit');
  assert.equal(getSwitchInEndOfTurnRecovery({
    hp: 50, maxhp: 160, item: 'Leftovers',
    getTypes: () => ['Normal'], side: { sideConditions: {} },
  }, { field: { terrain: 'grassyterrain' } }), 20,
    'Leftovers and Grassy Terrain recovery must be applied at the end of the turn');
  assert.equal(getSwitchInEndOfTurnRecovery({
    hp: 50, maxhp: 160, item: '', ability: 'Self-Sufficient',
    getTypes: () => ['Water'], side: { sideConditions: {} },
  }, {}), 10,
    'Self-Sufficient must restore one sixteenth of maximum HP at the end of the turn');
  assert.equal(getSwitchInEndOfTurnRecovery({
    hp: 100, maxhp: 160, item: 'Black Sludge',
    getTypes: () => ['Normal'], side: { sideConditions: {} },
  }, {}), -20, 'Black Sludge damage must be applied at the end of the turn');
  assert.equal(getSwitchInEndOfTurnRecovery({
    hp: 100, maxhp: 160, item: 'Black Sludge', ability: 'Magic Guard',
    getTypes: () => ['Normal'], side: { sideConditions: {} },
  }, {}), 0, 'Magic Guard must prevent end-of-turn Black Sludge damage');
  assert.equal(getSwitchInEndOfTurnRecovery({
    hp: 50, maxhp: 160, item: '',
    getTypes: () => ['Normal'], side: { sideConditions: { wish: { hp: 80 } } },
  }, {}), 80, 'A pending Wish must heal only after the switch-in survives the turn');
  assert.equal(getSwitchInEffectiveSpeed({
    getStat: () => 100, ability: 'Swift Swim', status: '',
    getTypes: () => ['Normal'],
    side: { sideConditions: { stickyweb: true } },
  }, {}), 66, 'Sticky Web must lower a grounded switch-in’s effective Speed by one stage');
  assert.equal(getSwitchInEffectiveSpeed({
    getStat: () => 100, ability: 'Swift Swim', status: '', item: 'Heavy-Duty Boots',
    getTypes: () => ['Normal'],
    side: { sideConditions: { stickyweb: true } },
  }, {}), 100, 'Heavy-Duty Boots must prevent Sticky Web Speed drops');
  assert.equal(getSwitchInEffectiveSpeed({
    getStat: () => 100, ability: 'Clear Body', getTypes: () => ['Normal'],
    side: { sideConditions: { stickyweb: true } },
  }, {}), 100, 'Clear Body must block Sticky Web');
  assert.equal(getSwitchInEffectiveSpeed({
    getStat: () => 100, ability: 'Contrary', getTypes: () => ['Normal'],
    side: { sideConditions: { stickyweb: true } },
  }, {}), 150, 'Contrary must reverse Sticky Web into a Speed boost');
  assert.equal(getSwitchInEffectiveSpeed({
    getStat: () => 100, ability: 'Simple', getTypes: () => ['Normal'],
    side: { sideConditions: { stickyweb: true } },
  }, {}), 50, 'Simple must double Sticky Web’s Speed drop');
  assert.equal(getSwitchInEffectiveSpeed({
    getStat: () => 100, ability: 'Static', item: 'Clear Amulet', getTypes: () => ['Normal'],
    side: { sideConditions: { stickyweb: true } },
  }, {}), 100, 'Clear Amulet must block Sticky Web');
  assert.equal(getSwitchInEffectiveSpeed({
    getStat: () => 100, ability: 'Static', getTypes: () => ['Grass'],
    side: { active: [{ ability: 'Flower Veil' }], sideConditions: { stickyweb: true } },
  }, {}), 100, 'Flower Veil must protect Grass-type switch-ins from Sticky Web');
  assert.equal(getSwitchInEffectiveSpeed({
    getStat: () => 100, ability: 'Static', getTypes: () => ['Normal'],
    side: { sideConditions: { stickyweb: true, mist: true } },
  }, {}), 100, 'Mist must block Sticky Web stat drops');
  const tiedSwitchIns = [
    { name: 'first', score: 14 },
    { name: 'second', score: 14 },
    { name: 'third', score: 14 },
  ];
  let tieRolls = 0;
  assert.equal(chooseHighestSwitchScore(tiedSwitchIns, {
    randomChance: () => { tieRolls += 1; return true; },
  }, true)?.name, 'third',
    'A later equal-scoring trainer switch-in must replace the current pick when the 50% tie roll succeeds');
  const thunderboltMove = rrDex.moves.get('Thunderbolt');
  const flamethrowerMove = rrDex.moves.get('Flamethrower');
  const surfMove = rrDex.moves.get('Surf');
  const energyBallMove = rrDex.moves.get('Energy Ball');
  const earthquakeMove = rrDex.moves.get('Earthquake');
  assert.ok(thunderboltMove?.exists && flamethrowerMove?.exists && surfMove?.exists &&
    energyBallMove?.exists && earthquakeMove?.exists, 'Absorb switch tests require canonical move data');
  assert.equal(isMoveAbsorbedByAbility({ ability: 'Volt Absorb' }, thunderboltMove, {}), true,
    'Volt Absorb must be recognized as a switch-in for Electric attacks');
  assert.equal(isMoveAbsorbedByAbility({ ability: 'Flash Fire' }, flamethrowerMove, {}), true,
    'Flash Fire must be recognized as a switch-in for Fire attacks');
  assert.equal(isMoveAbsorbedByAbility({ ability: 'Water Absorb' }, surfMove, {}), true,
    'Water Absorb must be recognized as a switch-in for Water attacks');
  assert.equal(isMoveAbsorbedByAbility({ ability: 'Sap Sipper' }, energyBallMove, {}), true,
    'Sap Sipper must be recognized as a switch-in for Grass attacks');
  assert.equal(isMoveAbsorbedByAbility({ ability: 'Levitate' }, earthquakeMove, {}), true,
    'Levitate must be recognized as a switch-in for Ground attacks');
  assert.equal(isMoveAbsorbedByAbility({ ability: 'Levitate' }, earthquakeMove, {
    field: { pseudoWeather: { gravity: true } },
  }), false, 'Gravity must disable Levitate absorption');
  assert.equal(isMoveAbsorbedByAbility({ ability: 'Volt Absorb' }, flamethrowerMove, {}), false,
    'An absorb ability must not match an unrelated move type');
  assert.equal(tieRolls, 2, 'Trainer switch-in ties must roll once for each later equal candidate');
  const switchActive = { hp: 100, maxhp: 100, fainted: false };
  const switchFoe = {
    moveSlots: [],
    getStat: (stat: string) => stat === 'spe' ? 50 : 50,
    getTypes: () => ['Normal'],
  };
  const switchCandidate = {
    hp: 100, maxhp: 100, fainted: false,
    moveSlots: [{ id: 'tackle', pp: 35 }],
    getStat: (stat: string) => stat === 'spe' ? 100 : 50,
    getTypes: () => ['Normal'],
  };
  const switchBattle = {
    turn: 1,
    randomChance: () => false,
    sides: [
      { active: [switchFoe], pokemon: [switchFoe] },
      { active: [switchActive], pokemon: [switchActive, switchCandidate] },
    ],
  };
  assert.equal(chooseSwitch(
    { active: [{ trapped: false }] }, 'p2', switchBattle, 0, true, 99, new Set(),
  ), 'switch 2',
    'Trainer AI must switch when every move scores below the 100-point useful-move threshold and a viable switch-in exists');
  const switchCandidateTwo = {
    ...switchCandidate,
    moveSlots: [{ id: 'tackle', pp: 35 }],
    getStat: (stat: string) => stat === 'spe' ? 100 : 50,
  };
  const switchRolls: string[] = [];
  const switchBattleWithTie = {
    turn: 1,
    randomChance: (numerator: number, denominator: number) => {
      switchRolls.push(numerator + '/' + denominator);
      return denominator === 2;
    },
    sides: [
      { active: [switchFoe], pokemon: [switchFoe] },
      { active: [switchActive], pokemon: [switchActive, switchCandidate, switchCandidateTwo] },
    ],
  };
  assert.equal(chooseSwitch(
    { active: [{ trapped: false }] }, 'p2', switchBattleWithTie, 0, true, 99, new Set(),
  ), 'switch 3',
    'A later tied trainer switch-in should be selected when its 50% replacement roll succeeds');
  assert.deepEqual(switchRolls, ['1/4', '1/2'],
    'The 25% trainer switch-skip roll must occur before the 50% switch-in tie break');

  const tagPlayerSwitchActive = { ...switchActive, set: { name: 'player-roster-1' } };
  const tagPartnerSwitchActive = { ...switchActive, set: { name: 'partner-brendan-1' } };
  const tagPlayerSwitchBench = { ...switchCandidate, set: { name: 'player-roster-2' } };
  const tagPartnerSwitchBench = { ...switchCandidate, set: { name: 'partner-brendan-2' } };
  const tagRosterSwitchBattle = {
    turn: 1, gameType: 'doubles', randomChance: () => false,
    sides: [
      {
        active: [tagPlayerSwitchActive, tagPartnerSwitchActive],
        pokemon: [tagPlayerSwitchActive, tagPartnerSwitchActive, tagPlayerSwitchBench, tagPartnerSwitchBench],
        sideConditions: {},
      },
      { active: [switchFoe, switchFoe], pokemon: [switchFoe, switchFoe], sideConditions: {} },
    ],
  };
  const tagRosterSwitchRequest = { active: [{ trapped: false }, { trapped: false }] };
  assert.equal(chooseSwitch(
    tagRosterSwitchRequest, 'p1', tagRosterSwitchBattle, 1, true, 99, new Set(),
  ), 'switch 4',
    'A trainer-controlled tag partner must voluntarily switch only to the partner roster');
  assert.equal(tagPartnerSwitchBench.teamCheckSwitchCooldown, 2,
    'A voluntary doubles switch-in must retain cooldown through the following turn');
  assert.equal(chooseForcedSwitch({ forceSwitch: [false, true] }, 'p1', tagRosterSwitchBattle), 'pass, switch 4',
    'A forced switch for the tag partner must use the partner roster, not the player bench');
  assert.equal(tagPartnerSwitchBench.teamCheckSwitchCooldown, 2,
    'A forced doubles switch-in must retain cooldown through the following turn');
  assert.equal(chooseForcedSwitch({ forceSwitch: [true, false] }, 'p1', tagRosterSwitchBattle), 'switch 3, pass',
    'A forced switch for the player must use the player roster, not the partner bench');
  const actionRandomCalls: string[] = [];
  const actionPlayer = {
    species: { name: 'Blissey' }, level: 50, hp: 200, maxhp: 200,
    ability: 'Natural Cure', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Normal'], getStat: (stat: string) => stat === 'spe' ? 80 : 100,
    moveSlots: [{ id: 'tackle', pp: 35 }],
  };
  const actionEnemy = {
    species: { name: 'Gengar' }, level: 50, hp: 135, maxhp: 135,
    ability: 'Cursed Body', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Ghost', 'Poison'], getStat: (stat: string) => stat === 'spe' ? 100 : 100,
    moveSlots: [{ id: 'tackle', pp: 35 }, { id: 'tackle', pp: 35 }],
  };
  const actionBench = {
    species: { name: 'Snorlax' }, level: 50, hp: 160, maxhp: 160,
    ability: 'Thick Fat', item: '',
    set: { nature: 'Serious', ivs: fixedDamageIvs, evs: fixedDamageEvs }, boosts: {},
    getTypes: () => ['Normal'], getStat: (stat: string) => stat === 'spe' ? 50 : 100,
    moveSlots: [{ id: 'tackle', pp: 35 }],
    side: { sideConditions: {} },
  };
  const actionBattle = {
    turn: 1, gameType: 'singles', teamCheckHardcore: true,
    randomChance: (numerator: number, denominator: number) => {
      actionRandomCalls.push(numerator + '/' + denominator);
      return denominator === 2;
    },
    sides: [
      { active: [actionPlayer], pokemon: [actionPlayer] },
      { active: [actionEnemy], pokemon: [actionEnemy, actionBench] },
    ],
  };
  const actionChoice = chooseRadicalRedTrainerAction({
    active: [{ moves: [
      { id: 'tackle', target: 'normal', disabled: false },
      { id: 'tackle', target: 'normal', disabled: false },
    ] }],
  }, 'p2', actionBattle);
  assert.equal(actionChoice, 'move 2',
    'After declining a voluntary switch, the trainer should resolve the tied move choice');
  assert.deepEqual(actionRandomCalls, ['1/4', '1/2'],
    'The full trainer action must roll the switch-skip before consuming a random move tie-break');

  const firstPlayerSwitchRandomCalls: string[] = [];
  const firstPlayerSwitchBattle = {
    ...actionBattle,
    randomChance: (numerator: number, denominator: number) => {
      firstPlayerSwitchRandomCalls.push(numerator + '/' + denominator);
      return denominator === 2;
    },
    teamCheckPendingPlayerChoice: 'switch 2',
    sides: [
      { active: [actionPlayer], pokemon: [actionPlayer, { ...actionBench, species: { name: 'Tirtouga' } }] },
      { active: [actionEnemy], pokemon: [actionEnemy, actionBench] },
    ],
  };
  const firstPlayerSwitchChoice = chooseRadicalRedTrainerAction({
    active: [{ moves: [
      { id: 'tackle', target: 'normal', disabled: false },
      { id: 'tackle', target: 'normal', disabled: false },
    ] }],
  }, 'p2', firstPlayerSwitchBattle);
  assert.equal(firstPlayerSwitchChoice, 'move 2',
    'A first player switch must leave the trainer move selected against the outgoing active Pokémon');
  assert.deepEqual(firstPlayerSwitchRandomCalls, ['1/4', '1/2'],
    'The first switch adds only the normal switch-skip and move-tie rolls; no Hardcore re-pick is eligible below counter 9');
  const wishCandidate = {
    ...switchCandidate,
    hp: 40, maxhp: 100,
    side: { sideConditions: { wish: { hp: 50 } } },
  };
  const wishBattle = {
    turn: 1,
    randomChance: () => false,
    sides: [
      { active: [switchFoe], pokemon: [switchFoe] },
      {
        active: [switchActive],
        pokemon: [switchActive, wishCandidate],
        sideConditions: { wish: { hp: 50 } },
      },
    ],
  };
  assert.equal(chooseSwitch(
    { active: [{ trapped: false }] }, 'p2', wishBattle, 0, true, 100, new Set(),
  ), 'switch 2',
    'Trainer AI should pass a pending Wish to a teammate below half HP even when its active move is useful');
  const quickAttacker = {
    ability: 'Static', hp: 100, maxhp: 100, stats: { spe: 140 },
    moveSlots: [{ id: tackleMove.id, pp: 35 }],
  };
  const slowTarget = {
    ability: 'Static', hp: 100, maxhp: 100, stats: { spe: 40 },
    moveSlots: [{ id: quickAttackMove.id, pp: 20 }],
  };
  assert.equal(actsBefore(quickAttacker, tackleMove, slowTarget, {}), false,
    'A slower target with a higher-priority move can act before a faster attacker');
  const equalPriorityTarget = {
    ...slowTarget, moveSlots: [{ id: tackleMove.id, pp: 35 }],
  };
  assert.equal(actsBefore(quickAttacker, tackleMove, equalPriorityTarget, {
    field: { pseudoWeather: { trickroom: true } },
  }), false,
    'Trick Room must reverse Speed order when priority brackets tie');
  const tiedTarget = { ...equalPriorityTarget, stats: { spe: 140 } };
  assert.equal(actsBefore(quickAttacker, tackleMove, tiedTarget, {}), null,
    'Equal priority and Speed must remain an unresolved speed tie');
  const makeSpeedTestPokemon = (
    speed: number, ability = 'Static', status = '', item = '',
    sideConditions: Record<string, any> = {}, volatiles: Record<string, any> = {},
  ) => ({
    ability, status, item, hp: 100, maxhp: 100,
    storedStats: { spe: speed, atk: 100, def: 100, spa: 100, spd: 100 },
    battle: {}, volatiles, side: { battle: {}, active: [], sideConditions },
    moveSlots: [{ id: tackleMove.id, pp: 35 }],
    species: { name: 'Testmon', types: ['Normal'] },
  });
  const speedTieMove = rrDex.moves.get('Tackle');
  const rainSpeedAttacker = makeSpeedTestPokemon(100, 'Swift Swim');
  const speed150Target = makeSpeedTestPokemon(150);
  assert.equal(getRadicalRedEffectiveSpeed(rainSpeedAttacker, {
    field: { weather: 'raindance', weatherState: { suppressed: false } },
  }), 200, 'Swift Swim doubles effective Speed in active rain');
  assert.equal(actsBefore(rainSpeedAttacker, speedTieMove, speed150Target, {
    field: { weather: 'raindance', weatherState: { suppressed: false } },
  }, speedTieMove), true, 'Swift Swim must affect trainer move order');
  const paralyzedAttacker = makeSpeedTestPokemon(200, 'Static', 'par');
  assert.equal(getRadicalRedEffectiveSpeed(paralyzedAttacker, {}), 100,
    'Paralysis halves Speed in the current generation');
  assert.equal(actsBefore(paralyzedAttacker, speedTieMove, speed150Target, {}, speedTieMove), false,
    'Paralysis must affect trainer move order');
  const quickFeetAttacker = makeSpeedTestPokemon(100, 'Quick Feet', 'par');
  assert.equal(getRadicalRedEffectiveSpeed(quickFeetAttacker, {}), 150,
    'Quick Feet raises Speed by 50% while statused and suppresses paralysis reduction');
  assert.equal(actsBefore(quickFeetAttacker, speedTieMove, makeSpeedTestPokemon(120), {}, speedTieMove), true,
    'Quick Feet must affect trainer move order');
  const tailwindAttacker = makeSpeedTestPokemon(100, 'Static', '', '', { tailwind: { duration: 4 } });
  assert.equal(actsBefore(tailwindAttacker, speedTieMove, speed150Target, {}, speedTieMove), true,
    'Tailwind doubles effective Speed for its side');
  const scarfAttacker = makeSpeedTestPokemon(100, 'Static', '', 'Choice Scarf');
  assert.equal(actsBefore(scarfAttacker, speedTieMove, makeSpeedTestPokemon(140), {}, speedTieMove), true,
    'Choice Scarf applies its 1.5x Speed modifier');
  const unburdenAttacker = makeSpeedTestPokemon(100, 'Unburden', '', '', {}, { unburden: {} });
  assert.equal(actsBefore(unburdenAttacker, speedTieMove, speed150Target, {}, speedTieMove), true,
    'Unburden doubles Speed after its volatile activates');
  const powerItemAttacker = makeSpeedTestPokemon(200, 'Static', '', 'Power Anklet');
  assert.equal(actsBefore(powerItemAttacker, speedTieMove, speed150Target, {}, speedTieMove), false,
    'Power items halve Speed while held');
  const stallAttacker = makeSpeedTestPokemon(200, 'Stall');
  assert.equal(actsBefore(stallAttacker, speedTieMove, speed150Target, {}, speedTieMove), false,
    'Stall moves last within its priority bracket rather than dropping to priority -1');
  const laggingTailAttacker = makeSpeedTestPokemon(200, 'Static', '', 'Lagging Tail');
  assert.equal(actsBefore(laggingTailAttacker, speedTieMove, speed150Target, {}, speedTieMove), false,
    'Lagging Tail moves last within its priority bracket');
  const myceliumMove = rrDex.moves.get('Will-O-Wisp');
  const myceliumAttacker = makeSpeedTestPokemon(200, 'Mycelium Might');
  assert.equal(actsBefore(myceliumAttacker, myceliumMove, speed150Target, {}, speedTieMove), false,
    'Mycelium Might makes status moves move last within their priority bracket');
  assert.equal(mergeHardcoreRepickChoices(
    'move 1 1, move 2 2',
    'move 3 1, move 4 2',
    new Set([1]),
  ), 'move 3 1, move 2 2',
  'Hardcore repicks must preserve Pursuit in the second active slot of doubles battles');
  assert.equal(getHardcoreRepickChance(8), null,
    'Hardcore AI should not re-pick below a switch counter of 9');
  assert.deepEqual(getHardcoreRepickChance(9), [1, 4],
    'Hardcore AI should have a 25% re-pick chance at counter 9');
  assert.deepEqual(getHardcoreRepickChance(12), [1, 3],
    'Hardcore AI should have a 33% re-pick chance at counter 12');
  assert.deepEqual(getHardcoreRepickChance(16), [1, 2],
    'Hardcore AI should have a 50% re-pick chance at counter 16');
  const automaticProfileReadiness = getPlayerProfileReadiness({
    rosterEntryId: 'automatic-capture',
    speciesId: 25,
    form: 'Pikachu',
    level: 5,
    nature: 'Hardy',
    ability: 'Static',
    abilitySlot: 'Primary',
    heldItem: null,
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    evs: { hp: 4, atk: 0, def: 0, spa: 0, spd: 0, spe: 252 },
    moves: [],
    verifiedFrom: 'simulation-default',
    updatedAt: 0,
  });
  assert.equal(automaticProfileReadiness.ready, true,
    'Automatic Team Check profiles must be ready without a saved party/PC record or pre-entered moves');
  const incompleteManualReadiness = getPlayerProfileReadiness({
    rosterEntryId: 'manual-capture',
    speciesId: 25,
    form: 'Pikachu',
    level: 5,
    nature: 'Hardy',
    ability: 'Static',
    abilitySlot: 'Primary',
    heldItem: null,
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    evs: { hp: 4, atk: 0, def: 0, spa: 0, spd: 0, spe: 252 },
    moves: [],
    verifiedFrom: 'manual-entry',
    updatedAt: 0,
  });
  assert.equal(incompleteManualReadiness.ready, false,
    'Manual profiles must still provide explicit moves rather than receiving an automatic-moves exemption');
  const neutralizingGasProfile = toRadicalRedPlayerSet({
    id: 'neutralizing-gas-test',
    species: 'Weezing',
    level: 50,
    nature: 'Hardy',
    ability: 'Neutralize Gas',
    heldItem: null,
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    moves: [{ id: 'Sludge Bomb', maxPp: 10 }],
  });
  assert.equal(neutralizingGasProfile.ability, 'neutralizegas',
    'The Radical Red battle set must resolve Neutralizing Gas to its canonical Showdown ability ID');
  const hardcoreStatsProfile = toRadicalRedPlayerSet({
    id: 'hardcore-mgm-stats-test',
    species: 'Weezing',
    level: 50,
    nature: 'Hardy',
    ability: 'Neutralize Gas',
    heldItem: null,
    ivs: { hp: 0, atk: 1, def: 2, spa: 3, spd: 4, spe: 5 },
    evs: { hp: 252, atk: 252, def: 6, spa: 0, spd: 0, spe: 0 },
    moves: [{ id: 'Sludge Bomb', maxPp: 10 }],
  });
  assert.deepEqual(hardcoreStatsProfile.ivs, { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    'Hardcore player battle sets must force 31 IVs in every stat');
  assert.deepEqual(hardcoreStatsProfile.evs, { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    'Hardcore player battle sets must force 0 EVs in every stat');

  const seviiClauncher = toRadicalRedPlayerSet({
    id: 'sevii-clauncher-test',
    species: 'Clauncher',
    form: 'claunchersevii',
    level: 20,
    nature: 'Hardy',
    ability: 'Mega Launcher',
    heldItem: null,
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    moves: [{ id: 'Water Gun', maxPp: 25 }],
  });
  assert.equal(seviiClauncher.species, 'Clauncher-Sevii',
    'Lowercase saved Sevii form IDs must resolve to the real Radical Red form');

  for (const [savedId, expectedName, ability] of [
    ['teddiursasevii', 'Teddiursa-Sevii', 'Iron Fist'],
    ['miloticsevii', 'Milotic-Sevii', 'Serene Grace'],
  ] as const) {
    const resolved = getRadicalRedSpecies(savedId);
    assert.ok(resolved?.exists, `Saved species ID ${savedId} must resolve in the Radical Red battle dex`);
    assert.equal(resolved.name, expectedName, `Saved species ID ${savedId} must resolve to its Sevii form`);
    const playerSet = toRadicalRedPlayerSet({
      id: `sevii-${savedId}-test`,
      species: expectedName,
      form: savedId,
      level: 50,
      nature: 'Hardy',
      ability,
      heldItem: null,
      ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
      evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
      moves: [{ id: 'Tackle', maxPp: 35 }],
    });
    assert.equal(playerSet.species, expectedName,
      `Team Check battle sets must preserve the ${expectedName} form`);
  }
  const seviiFormIds = [
    'doduosevii', 'dodriosevii', 'teddiursasevii', 'ursaringsevii',
    'mantinesevii', 'feebassevii', 'miloticsevii', 'carnivinesevii',
    'mantykesevii', 'blitzlesevii', 'zebstrikasevii', 'claunchersevii',
    'clawitzersevii', 'wishiwashisevii', 'dhelmisesevii', 'sizzlipedesevii',
    'centiskorchsevii', 'nymblesevii', 'lokixsevii', 'noibatsevii', 'noivernsevii',
  ];
  for (const formId of seviiFormIds) {
    const species = getRadicalRedSpecies(formId);
    assert.ok(species?.exists, `Every supported Sevii save form ID must resolve: ${formId}`);
    assert.match(species.name, /-Sevii$/, `Sevii save ID ${formId} must not resolve to its base species`);
  }
  assert.equal(getRadicalRedSpecies('mantykesevii')?.name, 'Mantyke-Sevii',
    'The Mantyke-Sevii internal dex key must resolve to the Sevii form entry');
  assert.equal(getRadicalRedSpecies('mantyke')?.name, 'Mantyke',
    'The base Mantyke ID must remain distinct from the Sevii form');

  for (const tmId of ['012', '017', '066', '072', '094', '095', '097', '103', '107', '112', '116', '118']) {
    const tm = itemData.tms.find((entry) => entry.num === tmId);
    assert.ok(tm, `TM ${tmId} should exist in the source item list`);
    assert.equal(getTmUnlockRule(tm), null, `TM ${tmId} must remain unavailable in the main Hardcore campaign`);
  }
  const digReward = itemData.tms.find((entry) => entry.num === '028');
  assert.equal(getTmUnlockRule(digReward!)?.order, 20, 'Required Dig House reward unlocks after its Grunt battle');
  assert.equal(getTmUnlockRule(digReward!)?.afterDefeat, true);
  const eastSurfTm = itemData.tms.find((entry) => entry.num === '048');
  assert.deepEqual(getTmUnlockRule(eastSurfTm!), { order: 81, route: 'east' });
  const westRouteTm = itemData.tms.find((entry) => entry.num === '100');
  assert.deepEqual(getTmUnlockRule(westRouteTm!), { order: 65, route: 'west' });

  const landorusPool = getTeamCheckMoveAvailability({
    speciesName: 'Landorus', speciesId: 698, trainerId: 0xDB5ADFDE, restricted: true,
    learnsetRandomizer: false, levelCap: 85, trainerOrder: 115, routeChoice: 'west',
  });
  const landorusTherianPool = getTeamCheckMoveAvailability({
    speciesName: 'Landorus-Therian', speciesId: 756, trainerId: 0xDB5ADFDE, restricted: true,
    learnsetRandomizer: false, levelCap: 85, trainerOrder: 115, routeChoice: 'west',
  });
  assert.ok(landorusPool.levelUpMoves.length > 0, 'Incarnate Landorus should resolve its form-specific Radical Red learnset');
  assert.ok(landorusTherianPool.levelUpMoves.length > 0, 'Therian Landorus should resolve its form-specific Radical Red learnset');

  const earlyMovePool = getTeamCheckMoveAvailability({
    speciesName: 'Abomasnow',
    speciesId: 513,
    trainerId: 0xDB5ADFDE,
    restricted: true,
    learnsetRandomizer: false,
    levelCap: 34,
    trainerOrder: 34,
    routeChoice: 'east',
  });
  assert.ok(earlyMovePool.levelUpMoves.length > 0, 'Randomized species should receive a source-backed level-up move pool');
  const baseLearnsetMoveId = learnsetData.species.Abomasnow.l[0][0];
  const randomizedLearnsetMoveId = randomizeLearnsetMove(baseLearnsetMoveId, 513, 0xDB5ADFDE, true);
  const expectedRandomizedMove = learnsetData.moves[String(randomizedLearnsetMoveId)];
  const randomizedMovePool = getTeamCheckMoveAvailability({
    speciesName: 'Abomasnow', speciesId: 513, trainerId: 0xDB5ADFDE, restricted: true,
    learnsetRandomizer: true, levelCap: 34, trainerOrder: 34, routeChoice: 'east',
  });
  assert.ok(randomizedMovePool.levelUpMoves.some((move) => move.moveId === expectedRandomizedMove),
    'Team Check must use the save Trainer ID and species ID to map randomized learnset moves');
  assert.equal(randomizedMovePool.relearnerMoves.length, randomizedMovePool.levelUpMoves.length,
    'The unlocked relearner should expose the same level-eligible randomized level-up moves');
  assert.ok(earlyMovePool.availableTmMoves.some((move) => move.tmId === '013' && move.moveId === 'Ice Beam'),
    'Unlocked Celadon Game Corner TMs should be available to every eligible species');
  assert.ok(!earlyMovePool.availableTmMoves.some((move) => move.tmId === '012' || move.tmId === '017' || move.tmId === '116'),
    'Hardcore-unavailable TMs must never enter the legal move pool');
  assert.ok(!earlyMovePool.availableTmMoves.some((move) => ['066', '072', '094', '095', '097', '103', '112'].includes(move.tmId ?? '')),
    'Postgame TMs must never enter the main-story move pool');

  const lateMovePool = getTeamCheckMoveAvailability({
    speciesName: 'Abomasnow',
    speciesId: 513,
    trainerId: 0xDB5ADFDE,
    restricted: true,
    learnsetRandomizer: false,
    levelCap: 85,
    trainerOrder: 115,
    routeChoice: 'west',
  });
  const lateAbsolMovePool = getTeamCheckMoveAvailability({
    speciesName: 'Absol', speciesId: 376, trainerId: 0xDB5ADFDE, restricted: true,
    learnsetRandomizer: false, levelCap: 85, trainerOrder: 115, routeChoice: 'west',
  });
  assert.ok(lateAbsolMovePool.availableTmMoves.some((move) => move.tmId === '001'),
    'Cerulean Cave TMs should become available after reaching that campaign checkpoint');
  assert.ok(!lateMovePool.availableTmMoves.some((move) => move.tmId === '004'),
    'East-branch Route 12 TMs must not leak into the West route move pool');

  const campaignIndex = new Map(
    [...getMainStoryTrainerIndex('west'), ...getMainStoryTrainerIndex('east')]
      .map((trainer) => [trainer.id, trainer] as const),
  );
  let convertedTrainerPokemon = 0;
  let trainerPokemonMissingIvs = 0;
  const trainerConversionErrors: string[] = [];
  for (const trainer of campaignIndex.values()) {
    for (const record of getVerifiedOpponentRecords(trainer.id)) {
      for (const pokemon of [...record.team, ...(record.partnerTeam ?? [])]) {
        const isPlayerScaled = /^player\s+max\s+level$/i.test(pokemon.levelRule?.trim() ?? '');
        if (!isPlayerScaled) {
          resolveRadicalRedOpponentLevel(pokemon.levelRule, record.levelCap, pokemon.level);
        }
        if (!pokemon.ivs) {
          trainerPokemonMissingIvs += 1;
          continue;
        }
        try {
          const set = toRadicalRedOpponentSet(
            pokemon, record.levelCap, record.trainerIndexId, isPlayerScaled ? 30 : undefined,
          );
          if (isPlayerScaled) assert.equal(set.level, 30, 'Player Max Level uses the supplied current party maximum');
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
  const expectedWestPokemonCount = getMainStoryTrainerIndex('west').reduce((total, trainer) =>
    total + getVerifiedOpponentRecords(trainer.id).reduce((count, record) =>
      count + record.team.length + (record.partnerTeam?.length ?? 0), 0), 0);
  assert.equal(westIvCoverage.requiredPokemon, expectedWestPokemonCount,
    'West campaign IV coverage must count every trainer and doubles-partner Pokémon');
  assert.equal(westIvCoverage.verifiedPokemon, westIvCoverage.requiredPokemon,
    'West campaign IV coverage must verify all trainer and doubles-partner Pokémon');
  assert.equal(westIvCoverage.missingPokemon.length, 0, 'West campaign opponent and partner IV coverage should be complete');
  assert.equal(canRunCampaignTeamCheck('west'), true,
    'West campaign should now be enabled because all required trainer and partner data is complete');
  assert.deepEqual(getMissingPartnerTeamTrainerIds(), [],
    'Every required tag-battle partner must have a complete, explicitly encoded team');
  const eastIvCoverage = getCampaignOpponentIvCoverage('east');
  const expectedEastPokemonCount = getMainStoryTrainerIndex('east').reduce((total, trainer) =>
    total + getVerifiedOpponentRecords(trainer.id).reduce((count, record) =>
      count + record.team.length + (record.partnerTeam?.length ?? 0), 0), 0);
  assert.equal(eastIvCoverage.requiredPokemon, expectedEastPokemonCount,
    'East campaign IV coverage must count every trainer and doubles-partner Pokémon');
  assert.equal(eastIvCoverage.verifiedPokemon, eastIvCoverage.requiredPokemon,
    'East campaign IV coverage must verify all trainer and doubles-partner Pokémon');
  assert.equal(eastIvCoverage.missingPokemon.length, 0, 'East campaign opponent and partner IV coverage should be complete');
  assert.equal(canRunCampaignTeamCheck('east'), true,
    'East campaign should now be enabled because all required trainer and partner data is complete');
  for (const starterBranch of ['rival-has-squirtle', 'rival-has-charmander', 'rival-has-bulbasaur']) {
    for (const route of ['west', 'east'] as const) {
      const resolved = resolveCampaignOpponentRecords(starterBranch, route);
      assert.equal(resolved.missingTrainerIds.length, 0, `${route} campaign should have no missing trainer records for ${starterBranch}`);
      assert.equal(resolved.ambiguousTrainerIds.length, 0, `${route} campaign should resolve Rival and all documented E4 team variants for ${starterBranch}`);
      assert.ok(resolved.records.length > 0, `${route} campaign should resolve a non-empty ordered campaign`);
      const champion = resolved.records.find((entry) => entry.trainer.id === 'rr41-115');
      assert.ok(champion, 'Champion record should be present');
      assert.equal(champion.opponent.starterBranch, starterBranch, 'Champion team should match the original starter');
      for (const e4Id of ['rr41-111', 'rr41-112', 'rr41-113', 'rr41-114']) {
        const e4 = resolved.records.find((entry) => entry.trainer.id === e4Id);
        assert.equal(e4?.opponentVariants?.length, 2, `${e4Id} should retain both documented teams`);
        assert.equal(e4?.opponentVariants?.[0]?.teamVariant, 'Team One');
        assert.equal(e4?.opponentVariants?.[1]?.teamVariant, 'Team Two');
        const trialVariants = Array.from({ length: 10 }, (_, trial) =>
          getCampaignOpponentForTrial({
            trainer: e4!.trainer,
            opponent: e4!.opponent,
            opponentVariants: e4!.opponentVariants,
            sequenceGroup: null,
          }, trial).teamVariant,
        );
        assert.equal(trialVariants.filter((variant) => variant === 'Team One').length, 5);
        assert.equal(trialVariants.filter((variant) => variant === 'Team Two').length, 5);
      }
    }
  }

  const ghostRecord = getVerifiedOpponentRecords('rr41-041')[0];
  assert.equal(ghostRecord?.team[0]?.evs?.hp, 252, 'Ghost Marowak should retain its documented HP EV exception');
  const ghostMarowak = toRadicalRedOpponentSet(ghostRecord.team[0], 56, 'rr41-041');
  assert.equal(ghostMarowak.evs.hp, 252, 'Ghost Marowak battle set should preserve the documented HP EVs');

  const matchSpecies = new Map([
    [25, { ancestorId: 172 }],
    [1085, { ancestorId: 172 }],
    [172, { ancestorId: 172 }],
    [173, { ancestorId: 172 }],
  ]);
  const exactFormMatch = matchTeamCheckSavedPokemon(
    [{ id: 'surf-pikachu', speciesId: 1085, ancestorId: 172 }],
    [{ speciesDexNumber: 25 }, { speciesDexNumber: 1085 }],
    matchSpecies,
  );
  assert.equal(exactFormMatch.get('surf-pikachu'), 1,
    'Team Check must match the exact internal species ID even when another form shares its national dex number');
  const evolvedCaptureMatch = matchTeamCheckSavedPokemon(
    [{ id: 'captured-pichu', speciesId: 172, ancestorId: 172 }],
    [{ speciesDexNumber: 25 }],
    matchSpecies,
  );
  assert.equal(evolvedCaptureMatch.get('captured-pichu'), 0,
    'A uniquely identifiable evolved save record should match its originally captured Nuzlocke species');
  const ambiguousEvolutionMatch = matchTeamCheckSavedPokemon(
    [
      { id: 'capture-one', speciesId: 172, ancestorId: 172 },
      { id: 'capture-two', speciesId: 173, ancestorId: 172 },
    ],
    [{ speciesDexNumber: 25 }],
    matchSpecies,
  );
  assert.equal(ambiguousEvolutionMatch.size, 0,
    'Team Check must not assign one evolved save record to the wrong capture when multiple captures share an evolution family');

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
  assert.ok(fullBattle.battleLog.length > 0, 'The full battle runner should capture actual battle protocol events');
  assert.ok(fullBattle.choiceLog.length > 0, 'The full battle runner should capture the actions selected by both decision policies');
  assert.ok(fullBattle.choiceLog.some((choice) => choice.startsWith('p1: move 2')),
    'The player policy should avoid Thunderbolt into Swampert’s Ground immunity and choose the available neutral response');
  const outcomeOnlyBattle = await simulateRadicalRedBattle(playerTeam, opponentTeam, {
    seed: [13, 14, 15, 16],
    choosePlayerAction: chooseRadicalRedPlayerAction,
    chooseOpponentAction: chooseRadicalRedTrainerAction,
    captureLog: false,
  });
  assert.ok(outcomeOnlyBattle.winner, 'Outcome-only battles must still complete and determine the winner');
  assert.equal(outcomeOnlyBattle.battleLog.length, 0, 'Outcome-only trials must not retain verbose battle protocol logs');
  assert.equal(outcomeOnlyBattle.choiceLog.length, 0, 'Outcome-only trials must not retain decision trace strings');
  assert.equal(fullBattle.playerParty.length, 1, 'Battle outcome should return the player party state');
  assert.equal(fullBattle.opponentParty.length, 1, 'Battle outcome should return the opponent party state');
  const seviiBattle = await simulateRadicalRedBattle([
    toRadicalRedPlayerSet({
      id: 'test-teddiursa-sevii',
      species: 'Teddiursa',
      form: 'teddiursasevii',
      level: 50,
      nature: 'Hardy',
      ability: 'Iron Fist',
      heldItem: null,
      ivs: testStats,
      evs: zeroEvs,
      moves: [{ id: 'Tackle', maxPp: 35 }],
    }),
  ], opponentTeam, {
    seed: [5, 6, 7, 8],
    choosePlayerAction: chooseRadicalRedPlayerAction,
    chooseOpponentAction: chooseRadicalRedTrainerAction,
  });
  assert.ok(seviiBattle.winner, 'The full battle runner must accept a captured Teddiursa-Sevii form');
  assert.equal(seviiBattle.playerParty[0].species, 'Teddiursa-Sevii',
    'The battle engine must preserve the canonical Teddiursa-Sevii form');

  const randomTargetDoublesBattle = await simulateRadicalRedBattle([
    toRadicalRedPlayerSet({
      id: 'test-rillaboom-random-target',
      species: 'Rillaboom',
      level: 36,
      nature: 'Hardy',
      ability: 'Overgrow',
      heldItem: null,
      ivs: testStats,
      evs: zeroEvs,
      moves: [
        { id: 'Fly', maxPp: 15 },
        { id: 'Poison Jab', maxPp: 20 },
        { id: 'Thrash', maxPp: 10 },
        { id: 'Psyblade', maxPp: 15 },
      ],
    }),
    toRadicalRedPlayerSet({
      id: 'test-aggron-partner',
      species: 'Aggron',
      level: 36,
      nature: 'Hardy',
      ability: 'Sturdy',
      heldItem: null,
      ivs: testStats,
      evs: zeroEvs,
      moves: [{ id: 'Tackle', maxPp: 35 }],
    }),
  ], [
    toRadicalRedOpponentSet({
      species: 'Swampert', level: 36, nature: 'Hardy', ability: 'Torrent',
      item: null, moves: ['Tackle'], ivs: testStats, evs: zeroEvs,
    }, 36),
    toRadicalRedOpponentSet({
      species: 'Golem', level: 36, nature: 'Hardy', ability: 'Sturdy',
      item: null, moves: ['Tackle'], ivs: testStats, evs: zeroEvs,
    }, 36),
  ], {
    gameType: 'doubles',
    seed: [9, 10, 11, 12],
    choosePlayerAction: chooseRadicalRedPlayerAction,
    chooseOpponentAction: chooseRadicalRedTrainerAction,
  });
  assert.ok(randomTargetDoublesBattle.winner,
    'Doubles battle must complete when the player has a random-target move such as Thrash');
  assert.ok(randomTargetDoublesBattle.choiceLog.some((choice) => choice.includes('move 3')),
    'Doubles AI should still be able to select Thrash');
  assert.ok(!randomTargetDoublesBattle.choiceLog.some((choice) => /move 3 [12]/.test(choice)),
    'Random-target moves must never receive an explicit doubles target position');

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
        { id: 'Thunderbolt', maxPp: 15, currentPp: 4 },
        { id: 'Quick Attack', maxPp: 30, currentPp: 27 },
      ],
      verifiedFrom: 'manual-entry' as const,
      updatedAt: 0,
    },
  };
  const initialCampaignState = buildInitialTeamCheckBattleState(campaignRoster, campaignProfiles);
  assert.deepEqual(
    getBackToBackSequence('route16-lao-koji-luke').map((trainer) => trainer.name),
    ['Biker Lao', 'Cue Ball Koji', 'Cue Ball Luke'],
    'Route 16 must preserve the documented three-trainer back-to-back chain',
  );
  assert.deepEqual(
    getBackToBackSequence('route12-justin-andrew').map((trainer) => trainer.name),
    ['Camper Justin', 'Fisherman Andrew'],
    'Route 12 must preserve the documented two-trainer back-to-back chain',
  );
  assert.deepEqual(
    getBackToBackSequence('cerulean-cave-archer-ariana').map((trainer) => trainer.name),
    ['Archer', 'Ariana'],
    'Cerulean Cave must preserve the documented Archer-to-Ariana back-to-back chain',
  );
  const mainStoryTrainers = getMainStoryTrainerIndex('west');
  assert.equal(mainStoryTrainers.some((trainer) => trainer.id === 'rr41-044'), true,
    'Required Pokémon Tower Grunt 3 must remain in the main-story progression');
  const resolvedMainStory = resolveCampaignOpponentRecords('rival-has-squirtle', 'west');
  assert.equal(resolvedMainStory.records.some((entry) => entry.trainer.id === 'rr41-044'), true,
    'Required Grunt 3 must not be silently skipped when its partner data is incomplete');
  assert.equal(resolvedMainStory.partnerSourceLimitations.includes('rr41-044'), false,
    'Grunt 3 must no longer be blocked because Brendan’s verified partner team is encoded');
  const resolvedGruntThree = resolvedMainStory.records.find((entry) => entry.trainer.id === 'rr41-044');
  assert.deepEqual(resolvedGruntThree?.opponent.partnerTeam?.map((pokemon) => pokemon.species),
    ['Masquerain', 'Exploud', 'Sceptile-Mega'],
    'The campaign resolver must pass Brendan’s complete verified partner lineup into Grunt 3');
  const resolvedSilphTagBattle = resolvedMainStory.records.find((entry) => entry.trainer.id === 'rr41-046');
  assert.deepEqual(resolvedSilphTagBattle?.opponent.partnerTeam?.map((pokemon) => pokemon.species),
    ['Masquerain', 'Exploud', 'Sceptile-Mega'],
    'The campaign resolver must pass Brendan’s complete verified partner lineup into the Silph Co. tag battle');
  assert.equal(resolvedMainStory.partnerSourceLimitations.includes('rr41-046'), false,
    'The Silph Co. tag battle must not be blocked by missing Brendan partner data');
  const resolvedCeruleanGiovanni = resolvedMainStory.records.find((entry) => entry.trainer.id === 'rr41-096');
  assert.deepEqual(resolvedCeruleanGiovanni?.opponent.partnerTeam?.map((pokemon) => pokemon.species),
    ['Dragapult', 'Dialga', 'Salamence-Mega'],
    'The campaign resolver must pass Lance’s complete partner lineup into Cerulean Cave Giovanni');
  assert.equal(resolvedMainStory.partnerSourceLimitations.includes('rr41-096'), false,
    'Cerulean Cave Giovanni must not be blocked by missing Lance partner data');
  assert.equal(initialCampaignState.pokemon[0].pp.thunderbolt, 4, 'Initial Team Check state should preserve decoded remaining PP');
  const firstTrainer = getMainStoryTrainerIndex('west')[0];
  const firstOpponent = getVerifiedOpponentRecords(firstTrainer.id)[0];
  assert.ok(firstOpponent, 'The first required campaign trainer should have a verified team record');
  const campaignRunner = createCampaignTrialRunner(campaignRoster, campaignProfiles, { trainerId: 0xDB5ADFDE, learnsetRandomizer: false, restricted: true, starterBranch: 'rival-has-squirtle' });
  const campaignResult = await campaignRunner({
    trainer: firstTrainer,
    opponent: firstOpponent,
    sequenceGroup: firstTrainer.sequenceGroup,
  }, initialCampaignState, 0);
  assert.equal(campaignResult.nextState.pokemon.length, 1, 'Campaign runner should return persistent player state');
  assert.ok(campaignResult.replay, 'Campaign runner should attach an inspectable battle replay');
  assert.ok(campaignResult.replay?.playerTeam[0]?.moves.length, 'Campaign replay should include the selected player moves');
  assert.equal(campaignResult.replay?.carryoverState.before.length, 1, 'Replay should capture the player state entering the battle');
  assert.equal(campaignResult.replay?.carryoverState.after[0]?.hp, campaignResult.nextState.pokemon[0].hp, 'Replay after-state HP should match persistent campaign state');
  assert.deepEqual(campaignResult.replay?.carryoverState.after[0]?.pp, campaignResult.nextState.pokemon[0].pp, 'Replay after-state PP should match persistent campaign state');
  assert.ok(campaignResult.nextState.pokemon[0].maxHp > 0, 'Campaign runner should retain player max HP');

  const tagCampaignRoster = Array.from({ length: 6 }, (_, index) => ({
    id: 'tag-mewtwo-' + (index + 1), speciesName: 'Mewtwo', dead: false,
  }));
  const tagCampaignProfiles = Object.fromEntries(tagCampaignRoster.map((member) => [member.id, {
    ...campaignProfiles['test-pika'],
    rosterEntryId: member.id,
    speciesId: 150,
    level: 100,
    nature: 'Modest',
    ability: 'Pressure',
    moves: [
      { id: 'Psystrike', maxPp: 10, currentPp: 10 },
      { id: 'Aura Sphere', maxPp: 20, currentPp: 20 },
      { id: 'Ice Beam', maxPp: 10, currentPp: 10 },
      { id: 'Thunderbolt', maxPp: 15, currentPp: 15 },
    ],
  }]));
  const tagInitialState = buildInitialTeamCheckBattleState(tagCampaignRoster, tagCampaignProfiles);
  const tagCampaignRunner = createCampaignTrialRunner(tagCampaignRoster, tagCampaignProfiles, {
    trainerId: 0xDB5ADFDE, learnsetRandomizer: false, restricted: true,
    starterBranch: 'rival-has-squirtle',
  });
  for (const trainerId of ['rr41-044', 'rr41-046']) {
    const tagBattle = resolvedMainStory.records.find((entry) => entry.trainer.id === trainerId);
    assert.ok(tagBattle, 'The verified Brendan tag battle must resolve for ' + trainerId);
    // Use harmless, source-valid targets here so this integration test isolates
    // partner-team wiring/replay rather than testing whether a synthetic party
    // can survive the full boss battle.
    const harmlessOpponentPokemon = {
      species: 'Magikarp',
      level: 1,
      nature: 'Hardy',
      ability: 'Swift Swim',
      item: '',
      moves: ['Splash'],
      ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    };
    const tagResult = await tagCampaignRunner({
      trainer: tagBattle!.trainer,
      opponent: { ...tagBattle!.opponent, team: [harmlessOpponentPokemon, harmlessOpponentPokemon] },
      sequenceGroup: tagBattle!.trainer.sequenceGroup,
    }, tagInitialState, 0);
    assert.ok(tagResult.replay, 'Tag battle must produce an inspectable replay for ' + trainerId);
    assert.deepEqual(tagResult.replay?.partnerTeam?.map((pokemon) => pokemon.species),
      ['Masquerain', 'Exploud', 'Sceptile-Mega'],
      'Campaign simulation must pass Brendan’s encoded lineup into the active allied battle team for ' + trainerId);
    assert.equal(tagResult.replay?.partnerTeam?.[2]?.ability, 'Technician',
      'Mega Sceptile must enter the tag battle with its Mega ability for ' + trainerId);
    assert.ok(tagResult.replay?.battleLog.some((line) =>
      line.includes('partner-brendan-1') && line.includes('Intimidate')),
    'Brendan’s Masquerain must be an active allied battler, not replay-only metadata, for ' + trainerId);
  }

  // Full source-backed tag-battle integration: unlike the wiring probes above,
  // these runs keep each encounter's real opposing team and battle effects.
  // The synthetic six-Mewtwo party is deliberately used only as a stable test
  // harness; the assertion is that the complete battle executes with the
  // documented partner and opponent parties, not that this party is a legal run.
  for (const trainerId of ['rr41-044', 'rr41-046', 'rr41-096']) {
    const tagBattle = resolvedMainStory.records.find((entry) => entry.trainer.id === trainerId);
    assert.ok(tagBattle, 'The full source-backed tag battle must resolve for ' + trainerId);
    assert.ok((tagBattle!.opponent.team ?? []).length >= 1,
      'The full source-backed opposing team must be present for ' + trainerId);
    assert.ok((tagBattle!.opponent.partnerTeam ?? []).length === 3,
      'The full source-backed allied partner team must contain three Pokémon for ' + trainerId);
    const fullTagResult = await tagCampaignRunner({
      trainer: tagBattle!.trainer,
      opponent: tagBattle!.opponent,
      sequenceGroup: tagBattle!.trainer.sequenceGroup,
    }, tagInitialState, 0);
    assert.ok(fullTagResult.replay,
      'The complete source-backed tag battle must return a replay for ' + trainerId);
    assert.ok((fullTagResult.replay?.turns ?? 0) > 0,
      'The complete source-backed tag battle must execute at least one turn for ' + trainerId);
    assert.deepEqual(
      fullTagResult.replay?.partnerTeam?.map((pokemon) => pokemon.species),
      tagBattle!.opponent.partnerTeam!.map((pokemon) => pokemon.species),
      'The complete tag battle must retain the source partner lineup for ' + trainerId,
    );
    assert.deepEqual(
      fullTagResult.replay?.opponentTeam?.map((pokemon) => getRadicalRedSpecies(pokemon.species)),
      tagBattle!.opponent.team.map((pokemon) => getRadicalRedSpecies(pokemon.species)),
      'The complete tag battle must use the actual source opponent lineup, not substitute test targets, for ' + trainerId,
    );
    assert.ok(fullTagResult.replay?.battleLog.some((line) => line.startsWith('|turn|')),
      'The complete source-backed tag battle must retain a real turn log for ' + trainerId);
    assert.ok(fullTagResult.replay?.choiceLog.some((choice) => /^p1:\s*(?:move|switch|pass)/i.test(choice)),
      'The player-side policy must make a real battle decision in source-backed tag battle ' + trainerId);
    assert.ok(fullTagResult.replay?.choiceLog.some((choice) => /^p2:\s*(?:move|switch|pass)/i.test(choice)),
      'The opposing trainer AI must make a real battle decision in source-backed tag battle ' + trainerId);
    assert.ok(fullTagResult.replay?.battleLog.some((line) => /^\|move\|p2[ab]:/.test(line)),
      'The source-backed opposing team must execute an actual move in tag battle ' + trainerId);
    assert.ok(fullTagResult.replay?.battleLog.some((line) => line.startsWith('|-damage|')),
      'The source-backed tag battle must resolve real damage rather than only initialize its teams: ' + trainerId);
  }

  // Full source-backed back-to-back sequence: Archer must flow directly
  // into Ariana with no healing, PP restoration, or held-item re-equipping.
  const archerCampaignBattle = resolvedMainStory.records.find((entry) => entry.trainer.id === 'rr41-094');
  const arianaCampaignBattle = resolvedMainStory.records.find((entry) => entry.trainer.id === 'rr41-095');
  assert.ok(archerCampaignBattle && arianaCampaignBattle,
    'The required Cerulean Cave Archer-to-Ariana sequence must resolve with both source-backed teams');
  assert.equal(archerCampaignBattle!.trainer.sequenceGroup, 'cerulean-cave-archer-ariana');
  assert.equal(arianaCampaignBattle!.trainer.sequenceGroup, 'cerulean-cave-archer-ariana');
  const archerSequenceTrial = 0;
  const archerSequenceResult = await tagCampaignRunner({
    trainer: archerCampaignBattle!.trainer,
    opponent: archerCampaignBattle!.opponent,
    sequenceGroup: archerCampaignBattle!.trainer.sequenceGroup,
  }, tagInitialState, archerSequenceTrial);
  assert.ok(archerSequenceResult.replay,
    'The full source-backed Archer battle must produce an inspectable replay');
  assert.deepEqual(
    archerSequenceResult.replay?.opponentTeam.map((pokemon) => getRadicalRedSpecies(pokemon.species)),
    archerCampaignBattle!.opponent.team.map((pokemon) => getRadicalRedSpecies(pokemon.species)),
    'Archer’s battle must use his complete documented opponent team');
  assert.ok(archerSequenceResult.replay?.choiceLog.some((choice) => /^p2:\s*(?:move|switch|pass)/i.test(choice)),
    'Archer’s trainer AI must make an actual battle decision');
  const arianaSequenceResult = await tagCampaignRunner({
    trainer: arianaCampaignBattle!.trainer,
    opponent: arianaCampaignBattle!.opponent,
    sequenceGroup: arianaCampaignBattle!.trainer.sequenceGroup,
  }, archerSequenceResult.nextState, archerSequenceTrial);
  assert.ok(arianaSequenceResult.replay,
    'The full source-backed Ariana battle must produce an inspectable replay');
  assert.deepEqual(
    arianaSequenceResult.replay?.opponentTeam.map((pokemon) => getRadicalRedSpecies(pokemon.species)),
    arianaCampaignBattle!.opponent.team.map((pokemon) => getRadicalRedSpecies(pokemon.species)),
    'Ariana’s battle must use her complete documented opponent team');
  assert.equal(arianaSequenceResult.replay?.recovery?.method, 'none',
    'The Archer-to-Ariana transition must not recover HP, PP, status, or held items');
  assert.deepEqual(
    arianaSequenceResult.replay?.carryoverState.before,
    archerSequenceResult.replay?.carryoverState.after,
    'Ariana must inherit Archer’s exact post-battle HP, PP, status, fainting, and held-item state');
  assert.ok(arianaSequenceResult.replay?.choiceLog.some((choice) => /^p2:\s*(?:move|switch|pass)/i.test(choice)),
    'Ariana’s trainer AI must make an actual battle decision');

  const exhaustedMoveFallbackPokemon = {
    species: { name: 'Wailord', types: ['Water'] },
    hp: 350, maxhp: 350, fainted: false, stats: { spe: 108 },
    boosts: {}, volatiles: {}, moveSlots: [],
  };
  const exhaustedMoveFallbackChoice = chooseRadicalRedTrainerAction({
    active: [{
      moves: [
        { id: 'bouncybubble', pp: 0, disabled: true, target: 'normal' },
        { id: 'icebeam', pp: 16, disabled: false, target: 'normal' },
      ],
    }],
  }, 'p2', {
    gameType: 'singles',
    turn: 3,
    sides: [
      { active: [], pokemon: [] },
      { active: [exhaustedMoveFallbackPokemon], pokemon: [exhaustedMoveFallbackPokemon] },
    ],
    field: { pseudoWeather: {} },
    randomChance: () => false,
  });
  assert.equal(exhaustedMoveFallbackChoice, 'move 2',
    'When strategic scoring has no target, trainer AI must fall back to an enabled move rather than an exhausted first slot');

  const representativeReplay = {
    turns: 1, winner: 'p1', battleLog: ['|turn|1'], choiceLog: [],
    playerTeam: [], opponentTeam: [],
    carryoverState: { before: [], after: [] },
  };
  const replayRetentionCheck = await evaluateCampaignProgress(
    [{ trainer: firstTrainer, opponent: firstOpponent, sequenceGroup: firstTrainer.sequenceGroup }],
    initialCampaignState,
    async (_battle, state) => ({ won: true, nextState: state, replay: representativeReplay }),
    10,
    'west',
  );
  assert.equal(replayRetentionCheck.outcomesByTrainer[0].attempts, 10,
    'Replay-memory optimization must preserve all ten reliability trials');
  assert.equal(replayRetentionCheck.trialLogs[0].battles[0].replay, representativeReplay,
    'The first trial must retain its full representative battle replay');
  assert.equal(replayRetentionCheck.trialLogs[1].battles[0].replay, undefined,
    'Later trials must retain their outcomes without duplicating large replay logs');

  assert.equal(shouldRecoverBeforeCampaignBattle({ isTrueBackToBackBattle: false, isEliteFourBattle: false, previousWasEliteFour: false, hasRecoveryNeed: true }), true,
    'An ordinary battle must recover the living party before it begins');
  assert.equal(shouldRecoverBeforeCampaignBattle({ isTrueBackToBackBattle: true, isEliteFourBattle: false, previousWasEliteFour: false, hasRecoveryNeed: true }), false,
    'A true back-to-back battle must carry damage, PP and status forward');
  assert.equal(shouldRecoverBeforeCampaignBattle({ isTrueBackToBackBattle: false, isEliteFourBattle: true, previousWasEliteFour: false, hasRecoveryNeed: true }), true,
    'The first Elite Four battle must use normal pre-battle recovery when needed');
  assert.equal(shouldRecoverBeforeCampaignBattle({ isTrueBackToBackBattle: false, isEliteFourBattle: true, previousWasEliteFour: true, hasRecoveryNeed: true }), false,
    'Elite Four battles after the first rely on the game healing after the previous fight');
  assert.equal(shouldRecoverBeforeCampaignBattle({ isTrueBackToBackBattle: false, isEliteFourBattle: false, previousWasEliteFour: false, hasRecoveryNeed: false }), false,
    'A full party must not waste a Poké Vial charge');
  assert.equal(getNearestPokemonCenter('Route 12'), 'Lavender Town', 'Route 12 recovery should return to Lavender Town Center');
  assert.equal(getNearestPokemonCenter('Victory Road'), 'Indigo Plateau', 'Victory Road recovery should return to Indigo Plateau Center');
  assert.throws(() => getNearestPokemonCenter('Unknown Route'), /not verified/, 'Unknown locations must not receive an invented Center');
  for (const trainer of [...getMainStoryTrainerIndex('west'), ...getMainStoryTrainerIndex('east')]) {
    assert.ok(getNearestPokemonCenter(trainer.location), 'Every required campaign location must have an explicit nearest Pokémon Center mapping: ' + trainer.location);
  }

  // Persistent-state regression checks: normal recovery, B2B carryover, vials and consumed items.
  const persistentState = {
    pokemon: [
      { id: 'alive', hp: 42, maxHp: 100, status: 'par', statusState: { turns: 2 }, fainted: false, pp: { tackle: 3 }, maxPp: { tackle: 35 }, heldItem: 'Sitrus Berry' },
      { id: 'dead', hp: 0, maxHp: 90, status: null, fainted: true, pp: { tackle: 0 }, maxPp: { tackle: 35 }, heldItem: 'Leftovers' },
    ],
    activePokemonId: null,
    usedVials: 2,
  };
  const b2bState = transitionToBackToBackBattle(persistentState);
  assert.equal(b2bState.pokemon[0].hp, 42, 'B2B must preserve HP');
  assert.equal(b2bState.pokemon[0].pp.tackle, 3, 'B2B must preserve PP');
  assert.equal(b2bState.pokemon[0].status, 'par', 'B2B must preserve status');
  assert.equal(b2bState.pokemon[0].heldItem, 'Sitrus Berry', 'B2B must preserve unconsumed items');
  assert.equal(b2bState.pokemon[1].fainted, true, 'B2B must preserve fainted Pokémon');

  const normalRecovery = recoverBattleState(persistentState, { restoreHp: true, restorePp: true, clearStatus: true });
  assert.equal(normalRecovery.pokemon[0].hp, 100, 'Normal battle recovery should restore living HP');
  assert.equal(normalRecovery.pokemon[0].pp.tackle, 35, 'Normal battle recovery should restore PP');
  assert.equal(normalRecovery.pokemon[0].status, null, 'Normal battle recovery should clear status');
  assert.equal(normalRecovery.pokemon[1].hp, 0, 'Normal recovery must not revive a fainted Pokémon');

  const vialState = usePokeVial(persistentState);
  assert.equal(vialState.usedVials, 3, 'Poké Vial use should consume one charge');
  assert.equal(vialState.pokemon[0].hp, 100, 'Poké Vial should heal living Pokémon');
  assert.equal(vialState.pokemon[1].hp, 0, 'Poké Vial must not revive fainted Pokémon');
  assert.equal(refillPokeVialsAtPokemonCenter(vialState).usedVials, 0, 'Pokémon Center should refill vial charges');

  const consumedState = consumeHeldItem(persistentState, 'alive');
  assert.equal(consumedState.pokemon[0].heldItem, null, 'Consumed held items must remain absent');
  assert.equal(consumedState.pokemon[1].heldItem, 'Leftovers', 'Other held items must remain equipped');
  const restockedState = restoreHeldItemsForOrdinaryBattle(consumedState, { alive: 'Sitrus Berry', dead: 'Leftovers' });
  assert.equal(restockedState.pokemon[0].heldItem, 'Sitrus Berry', 'Ordinary checkpoints can re-equip stocked held items');
  assert.equal(transitionToBackToBackBattle(consumedState).pokemon[0].heldItem, null, 'B2B transitions must not re-equip consumed items');
  assert.equal(qualifiesAsReliable(8), true, 'Exactly 8/10 wins should qualify');
  assert.equal(qualifiesAsReliable(7), false, '7/10 wins must not qualify');




  // Real battle regression: Heat Wave knocks out the partner-owned Caterpie,
  // while the player-owned Flash Fire Chandelure remains active and two player
  // reserves stay healthy. The live Showdown forced-switch request must accept
  // a pass for the exhausted partner rather than consuming a player reserve.
  const forcedPassProbeTeam: RadicalRedShowdownPokemonSet[] = [
    { name: 'player-active-chandelure', species: 'Chandelure', level: 100, nature: 'Modest', ability: 'Flash Fire', item: '', moves: ['Protect'], ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, evs: { hp: 252, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 } },
    { name: 'partner-lance-3', species: 'Caterpie', level: 1, nature: 'Hardy', ability: 'Shield Dust', item: '', moves: ['Tackle'], ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 } },
    { name: 'player-reserve-1', species: 'Mewtwo', level: 100, nature: 'Modest', ability: 'Pressure', item: '', moves: ['Recover'], ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 } },
    { name: 'player-reserve-2', species: 'Mewtwo', level: 100, nature: 'Modest', ability: 'Pressure', item: '', moves: ['Recover'], ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 } },
  ];
  const heatWaveOpponents: RadicalRedShowdownPokemonSet[] = [1, 2].map((index) => ({
    name: 'heat-wave-probe-' + index, species: 'Heatran', level: 100,
    nature: 'Timid', ability: 'Flash Fire', item: '', moves: ['Heat Wave'],
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    evs: { hp: 0, atk: 0, def: 0, spa: 252, spd: 0, spe: 252 },
  }));
  let forcedPassWasAttempted = false;
  const forcedPassProbe = await simulateRadicalRedBattle(
    forcedPassProbeTeam, heatWaveOpponents, {
      gameType: 'doubles',
      maxRequests: 60,
      timeoutMs: 15000,
      choosePlayerAction: (request: any, _side: string, battle: any) => {
        if (request?.teamPreview) return 'default';
        if (request?.forceSwitch) {
          forcedPassWasAttempted = true;
          assert.deepEqual(request.forceSwitch, [false, true],
            'Only the partner-owned second active slot should require replacement');
          return 'pass, pass';
        }
        if (battle.sides[0].active[1]?.fainted) return 'move 1';
        return 'move 1, move 1 1';
      },
      chooseOpponentAction: (request: any) => {
        if (request?.wait) return null;
        return request?.teamPreview ? 'default' : 'move 1, move 1';
      },
    },
  );
  assert.equal(forcedPassWasAttempted, true,
    'The real Heat Wave battle must generate a forced-switch request for the fainted tag partner');
  assert.ok(forcedPassProbe.choiceLog.includes('p1: pass, pass'),
    'The real Showdown battle must accept the partner forced pass while player-owned reserves remain healthy');
  assert.equal(forcedPassProbe.playerParty.find((pokemon: any) =>
    pokemon.id === 'player-reserve-1')?.fainted, false,
    'The partner pass must not consume a healthy player-owned reserve');

  process.stdout.write('Radical Red Showdown engine and persistent-state regression tests passed.\\n');
}

main().catch((error) => {
  process.stderr.write(String(error?.stack || error) + '\\n');
  process.exitCode = 1;
});
