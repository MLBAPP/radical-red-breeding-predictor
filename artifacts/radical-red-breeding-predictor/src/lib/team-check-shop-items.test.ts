import { getTeamCheckPickupTrainerIds, getTeamCheckPassedAreas, getTeamCheckCollectibleHeldItemInventory, getTeamCheckItemAcquisitionSources, getTeamCheckMgmStatEligibleHeldItems } from './team-check-item-sources';
import assert from 'node:assert/strict';
import { getTeamCheckNewlyUnlockedAbilityShopStock, getTeamCheckShopHeldItemInventory, getTeamCheckShopHeldItemSource, isTeamCheckHeldItemUnlocked } from './team-check-shop-items';

const beforeSaffron = getTeamCheckShopHeldItemInventory(50, true);
assert.deepEqual(beforeSaffron, {});

const saffron = getTeamCheckShopHeldItemInventory(51, true);
for (const item of ['cheriberry', 'chestoberry', 'rawstberry', 'aspearberry', 'persimberry']) {
  assert.equal(saffron[item], 99, item + ' should be renewable after reaching Saffron');
}
assert.equal(saffron.abilitycapsule, 99, 'Ability Pills should be repeat-purchasable in the Saffron Fan Club');
assert.equal(saffron.dreampatch, 99, 'Dream Patches should be repeat-purchasable in the Saffron Fan Club');
assert.equal(saffron.lumberry, undefined);
assert.equal(getTeamCheckShopHeldItemSource('abilitycapsule', 50), null);
assert.equal(getTeamCheckShopHeldItemSource('abilitycapsule', 51), 'Saffron City Fan Club');
assert.equal(getTeamCheckShopHeldItemSource('dreampatch', 50), null);
assert.equal(getTeamCheckShopHeldItemSource('dreampatch', 51), 'Saffron City Fan Club');
assert.equal(getTeamCheckShopHeldItemSource('dreammist', 51), 'Saffron City Fan Club', 'the save parser internal Dream Mist key must resolve to Dream Patch shop stock');
for (const item of ['powerbracer', 'powerbelt', 'powerlens', 'powerband', 'poweranklet', 'powerweight', 'destinyknot', 'rednectar', 'yellownectar', 'pinknectar', 'purplenectar']) {
  assert.equal(saffron[item], 99, item + ' should be renewable from the Saffron Fan Club');
}

const cinnabar = getTeamCheckShopHeldItemInventory(85, true);
assert.equal(cinnabar.whiteherb, 99);
assert.equal(cinnabar.lumberry, 99);
assert.equal(getTeamCheckShopHeldItemSource('lumberry', 84), null);
assert.equal(getTeamCheckShopHeldItemSource('lumberry', 85), 'Cinnabar Pokémon Lab');
for (const oneTimeReward of ['focussash', 'expertbelt', 'choiceband', 'choicespecs', 'choicescarf']) {
  assert.equal(getTeamCheckShopHeldItemSource(oneTimeReward, 115), null, oneTimeReward + ' must remain save-owned rather than being treated as repeatable shop stock');
}

assert.deepEqual(getTeamCheckNewlyUnlockedAbilityShopStock(50, 51, true), { abilitycapsule: 99, dreampatch: 99 });
assert.deepEqual(getTeamCheckNewlyUnlockedAbilityShopStock(51, 52, true), {}, 'shop stock must not refill after each battle');
assert.deepEqual(getTeamCheckNewlyUnlockedAbilityShopStock(undefined, 1, true), {});
assert.deepEqual(getTeamCheckNewlyUnlockedAbilityShopStock(50, 51, false), {});
assert.equal(isTeamCheckHeldItemUnlocked('electricseed', 27, true), false);
assert.equal(isTeamCheckHeldItemUnlocked('electricseed', 28, true), true);
assert.equal(isTeamCheckHeldItemUnlocked('Electric Seed', 27, true), false);
assert.equal(isTeamCheckHeldItemUnlocked('mistyseed', 52, true), false);
assert.equal(isTeamCheckHeldItemUnlocked('mistyseed', 53, true), true);
assert.equal(isTeamCheckHeldItemUnlocked('psychicseed', 81, true), false);
assert.equal(isTeamCheckHeldItemUnlocked('psychicseed', 82, true), true);
assert.equal(isTeamCheckHeldItemUnlocked('oranberry', 1), true);
for (const item of ['weaknesspolicy', 'throatspray', 'airballoon', 'lightclay', 'damprock', 'heatrock', 'icyrock', 'smoothrock', 'ejectbutton', 'boosterenergy']) {
  assert.equal(isTeamCheckHeldItemUnlocked(item, 115, true), false, item + ' is unobtainable in Hardcore');
  assert.equal(isTeamCheckHeldItemUnlocked(item, 115, false), true, item + ' must not be blocked in ordinary mode');
}
for (const item of [
  'Weakness Policy', 'Throat Spray', 'Air Balloon', 'Light Clay',
  'Heat Rock', 'Damp Rock', 'Smooth Rock', 'Icy Rock', 'Eject Button', 'Booster Energy',
]) {
  assert.deepEqual(getTeamCheckItemAcquisitionSources(item), [],
    item + ' must not be shown as an obtainable Hardcore held item');
}
assert.equal(isTeamCheckHeldItemUnlocked('electricseed', 1, false), true, 'terrain seed gates are Hardcore-only');
assert.deepEqual(getTeamCheckShopHeldItemInventory(115, false), {}, 'non-Hardcore runs must not use this Hardcore shop list');

console.log('Team Check shop-held-item tests passed.');


const eligibleStatItems = getTeamCheckMgmStatEligibleHeldItems([
  { atk: 129, spe: 90, def: 80, spa: 70 },
  { atk: 80, spe: 130, def: 125, spa: 124 },
]);
for (const item of ['focussash', 'galladite', 'lifeorb', 'toxtricitite', 'assaultvest', 'steelixite']) {
  assert.equal(eligibleStatItems.has(item), true, item + ' should unlock from a living Pokémon with the required 125+ base stat');
}
for (const item of ['choicespecs', 'charizarditex', 'charizarditey']) {
  assert.equal(eligibleStatItems.has(item), false, item + ' should remain locked without 125+ base Special Attack');
}
assert.equal(getTeamCheckMgmStatEligibleHeldItems([{ spa: 125 }]).has('choicespecs'), true);
assert.equal(getTeamCheckMgmStatEligibleHeldItems([{ spa: 124 }]).has('choicespecs'), false, '124 base stat must not qualify');
assert.equal(getTeamCheckMgmStatEligibleHeldItems([{ spe: 125 }]).has('lifeorb'), true);
assert.equal(getTeamCheckMgmStatEligibleHeldItems([{ spe: 124 }]).has('lifeorb'), false);

const mtMoonBeforeRockSmash = getTeamCheckCollectibleHeldItemInventory(115, ['Mt. Moon']);
assert.equal(mtMoonBeforeRockSmash.scopelens, undefined, 'Rock Smash pickups stay locked before Rock Smash is unlocked');
const mtMoonAfterRockSmash = getTeamCheckCollectibleHeldItemInventory(115, ['Mt. Moon'], ['Rock Smash']);
assert.equal(mtMoonAfterRockSmash.scopelens, 1, 'Rock Smash pickups unlock after the field move is recorded');
const fuchsiaWithoutStrength = getTeamCheckCollectibleHeldItemInventory(115, ['Fuchsia City']);
assert.equal(fuchsiaWithoutStrength.rarecandy, undefined, 'Strength-gated pickups stay locked without Strength');
const fuchsiaWithStrength = getTeamCheckCollectibleHeldItemInventory(115, ['Fuchsia City'], ['Strength']);
assert.equal(fuchsiaWithStrength.rarecandy, 1, 'Strength-gated pickups unlock when Strength is recorded');

const route2WithoutCut = getTeamCheckCollectibleHeldItemInventory(115, ['Route 2']);
assert.equal(route2WithoutCut.tm057temperflare, undefined, 'Cut-gated pickups stay locked before Cut is unlocked');
const route2WithCut = getTeamCheckCollectibleHeldItemInventory(115, ['Route 2'], ['Cut']);
assert.equal(route2WithCut.tm057temperflare, 1, 'Cut-gated pickups unlock when Cut is recorded');
const route6WithoutWaterAccess = getTeamCheckCollectibleHeldItemInventory(115, ['Route 6']);
assert.equal(route6WithoutWaterAccess.pinsirite, undefined, 'Surf/Rock Smash alternate access remains locked without either field move');
const route6WithRockSmash = getTeamCheckCollectibleHeldItemInventory(115, ['Route 6'], ['Rock Smash']);
assert.equal(route6WithRockSmash.pinsirite, 1, 'an either/or field-move requirement accepts Rock Smash alone');
const route22WithSurf = getTeamCheckCollectibleHeldItemInventory(115, ['Route 22'], ['Surf']);
assert.equal(route22WithSurf.scizorite, 1, 'Surf-gated pickups unlock when Surf is recorded');

// Recording an encounter is not passing an area: trainers decide that.
const atBrendan = getTeamCheckPassedAreas(2);
assert.ok(atBrendan.includes('Viridian City') && atBrendan.includes('Route 2'));
assert.ok(!atBrendan.includes('Viridian Forest'), 'Brendan is not beaten yet');
assert.ok(!getTeamCheckPassedAreas(2, { 'rr41-002': true }).includes('Viridian Forest'), 'Lass Anne and Sammy remain');
assert.ok(getTeamCheckPassedAreas(2, { 'rr41-002': true, 'rr41-003': true, 'rr41-005': true }).includes('Viridian Forest'),
  'the optional Ace Nelle does not gate the forest');
assert.ok(getTeamCheckPassedAreas(6).includes('Pewter City'));
assert.equal(getTeamCheckCollectibleHeldItemInventory(2, ['Viridian Forest'], [], atBrendan).silverpowder, 1,
  'reaching the forest is enough for its wild-held items');
assert.equal(getTeamCheckCollectibleHeldItemInventory(2, [], [], atBrendan).silverpowder, undefined,
  'an unvisited area gives no wild-held items');

// Descriptions that put an item behind a trainer are honoured.
assert.deepEqual(getTeamCheckPickupTrainerIds('Viridian Forest', 'In the east part near a Bug Catcher, a bit further than where Brendan was.'), ['rr41-002']);
assert.deepEqual(getTeamCheckPickupTrainerIds('Viridian Forest', 'In the bottom right corner of the forest.'), []);
assert.deepEqual(getTeamCheckPickupTrainerIds('Pallet Town', "From Daisy in Rival's house after getting the Pokedex."), []);
assert.equal(getTeamCheckPickupTrainerIds('Viridian Forest', 'From Lass Anne, after defeating her.').length, 1);
