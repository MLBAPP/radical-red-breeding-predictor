import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  randomizeAbility,
  POOL_RESTRICTED,
  POOL_NORMAL,
  trainerIdFromParts,
} from "./radicalRedAbilities.js";

const fx = JSON.parse(
  readFileSync(new URL("./known-mappings.json", import.meta.url)),
);
assert.equal(POOL_RESTRICTED.length, 207);
assert.equal(POOL_NORMAL.length, 236);
assert.equal(trainerIdFromParts(0xDFDE, 0xDB5A), 0xDB5ADFDE);

let fails = [];
for (const [species, orig, expected] of fx.rows) {
  const got = randomizeAbility(orig, species, fx.trainerId, POOL_RESTRICTED);
  if (got !== expected) fails.push({ species, orig, expected, got });
}
assert.equal(fx.rows.length, 2917);
assert.equal(fails.length, 0, "mismatches: " + JSON.stringify(fails.slice(0, 5)));
console.log(`All ${fx.rows.length} known mappings pass.`);

// In-game confirmed: Caterpie primary Flame Body (49), hidden Effect Spore (27); Bulbasaur hidden Drought (70).
assert.equal(randomizeAbility(19, 10, fx.trainerId), 49);
assert.equal(randomizeAbility(50, 10, fx.trainerId), 27);
assert.equal(randomizeAbility(34, 1, fx.trainerId), 70);
console.log("In-game checks pass (Caterpie, Bulbasaur).");

// Current Scaled Species run spot-checks (Trainer ID 0xFBECCF21).
// Rockruff primary Screen Cleaner, Archen primary Blaze, Venipede secondary Shed Skin.
const currentRunTrainerId = 0xFBECCF21;
assert.equal(randomizeAbility(190, 961, currentRunTrainerId, POOL_RESTRICTED), 253);
assert.equal(randomizeAbility(144, 619, currentRunTrainerId, POOL_RESTRICTED), 66);
assert.equal(randomizeAbility(68, 596, currentRunTrainerId, POOL_RESTRICTED), 61);
console.log("Current-run ability observations pass (Rockruff, Archen, Venipede).");
