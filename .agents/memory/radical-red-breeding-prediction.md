---
name: Radical Red Day Care breeding prediction
description: Constraints for predicting randomized Day Care egg species in Radical Red 4.1.
---

The Radical-Red-Pokedex `feature/advanced-search-export` source provides the ordered `pool_1032` species IDs used by the standard Radical Red 4.1 species randomizer. It has 1,032 slots; duplicate IDs are intentional and must remain in order. With no explicit species-branch key, the source falls back to `pool_1032`.

For one mapping, calculate `slot = (Math.imul(speciesId, trainerId >>> 0) >>> 0) % pool.count`, then read `pool.speciesIds[slot]`. Ordinary Day Care breeding maps the parent's base/ancestor species twice: source species → intermediate species → hatched species. The chains Squirtle → Pidgeotto → Pawmot and Poliwag → Kirlia → Snorunt match the run observations.

Shard-vendor eggs are a separate mechanic. Do not apply the ordinary Day Care mapping or `pool_1032` to Green, Blue, or Red Shard rewards until the vendor's selection and randomizer steps are independently verified. Community-listed starter pools do not establish the actual randomized reward.

**Why:** Pool order and duplicates affect deterministic results, and a plausible but unverified shard prediction would mislead the player.

**How to apply:** Parse the save locally for its Trainer ID and settings, use internal species IDs and the ordered source pool for ordinary Day Care calculations, and keep shard-vendor data and conclusions separate.

Sources:
- https://github.com/sangvo1991/Radical-Red-Pokedex/tree/feature/advanced-search-export
- https://github.com/sangvo1991/Radical-Red-Pokedex/blob/586393ab3f1eb6356aaac61f563f6e1ac17131ce/src/displayMethods.js
- https://docs.google.com/spreadsheets/d/15mUFUcN8250hRL7iUOJPX0s1rMcgVuJPuHANioL4o2o/
