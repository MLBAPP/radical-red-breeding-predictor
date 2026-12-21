import assert from "node:assert/strict";
import {
  randomizeAbility,
  POOL_RESTRICTED,
  POOL_NORMAL,
  trainerIdFromParts,
} from "./radicalRedAbilities.js";

// Keep the ROM pool sizes/order and save-ID composition guarded in CI.
assert.equal(POOL_RESTRICTED.length, 207);
assert.equal(POOL_NORMAL.length, 236);
assert.equal(trainerIdFromParts(0xDFDE, 0xDB5A), 0xDB5ADFDE);

// In-game confirmed: Caterpie primary Flame Body (49), hidden Effect Spore (27);
// Bulbasaur hidden Drought (70), using the user's verified Trainer ID.
const verifiedTrainerId = 0xDB5ADFDE;
assert.equal(randomizeAbility(19, 10, verifiedTrainerId), 49);
assert.equal(randomizeAbility(50, 10, verifiedTrainerId), 27);
assert.equal(randomizeAbility(34, 1, verifiedTrainerId), 70);

// Current-run spot checks documented from the user's save (Trainer ID 0xFBECCF21).
const currentRunTrainerId = 0xFBECCF21;
assert.equal(randomizeAbility(190, 961, currentRunTrainerId, POOL_RESTRICTED), 253);
assert.equal(randomizeAbility(144, 619, currentRunTrainerId, POOL_RESTRICTED), 66);
assert.equal(randomizeAbility(68, 596, currentRunTrainerId, POOL_RESTRICTED), 61);

console.log("PASS: ability pool sizes, Trainer ID composition, verified in-game mappings, and current-run observations.");
