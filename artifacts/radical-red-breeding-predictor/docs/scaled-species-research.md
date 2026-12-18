# Scaled Species Randomizer research

Mode detection and progression event flags are separate from the normal Species Randomizer. Event flags are read from the reconstructed fourteen-sector logical save at event flag base 0xEE0. Branch order follows [JwowSquared/Radical-Red-Pokedex commit 586393ab3f1eb6356aaac61f563f6e1ac17131ce](https://github.com/JwowSquared/Radical-Red-Pokedex/commit/586393ab3f1eb6356aaac61f563f6e1ac17131ce), including the 0x930 guard and special flags 0x94F, 0x103E, and 0x104A.

## Progression pools

| Checkpoint | Pool size | Meaning |
|---|---:|---|
| Start | 330 | Initial pool |
| Misty | 569 | Misty checkpoint |
| Erika | 904 | Erika checkpoint |
| Silph Co. (Giovanni event) | 927 | Team Rocket/Silph Co. story event; not a Gym badge |
| Sabrina | 979 | Psychic-type Gym Leader in Saffron City |
| Clair | 1032 | Clair checkpoint |

Sabrina is the Psychic-type Gym Leader in Saffron City. Giovanni is the Team Rocket boss encountered during the Silph Co. story event; that 927-slot checkpoint is kept separate from Gym Leader milestones. Original pool ordering and duplicate slots are preserved.

## Empirically verified mapping formula

For the tested Radical Red 4.1 Scaled Species save, the deterministic mapping is:

```ts
const slot = (Math.imul(originalSpeciesId, trainerId >>> 0) >>> 0) % pool.count;
const mappedSpeciesId = pool.speciesIds[slot];
```

The game uses internal Radical Red species IDs. The active progression pool is selected from the save's checkpoint flags. Pool order and duplicate slots are significant and must remain unchanged. The normal Species Randomizer implementation remains untouched; Scaled Species has its own mapping entry point.

Evidence from the user's save:
- 21/21 wild encounter observations matched: nine starting Route 1 species, nine post-Misty Route 1 species, plus the starter observations.
- Day Care tests at the starting 330-slot checkpoint: Wooper × Wooper hatched Archen; Tynamo × Tynamo hatched Venipede. Both match the two-step egg route (base species → first replacement → final hatch).
- The same Route 1 source encounters remap after Misty using the 569-slot pool.

This verifies the formula for the tested starting and post-Misty checkpoints. Later checkpoints and special non-deterministic branches remain separately identified by save flags; do not extrapolate the empirical test coverage beyond those checkpoints.

## Breeding and encounter scope

Wild/gift/trade/raid source records use one mapping step. Ordinary Day Care egg prediction uses two mapping steps. A species' wild encounter milestone does not by itself determine whether it can be produced by breeding; parent eligibility still depends on its Egg Group and the Day Care rules. Undiscovered-group species such as Groudon cannot be Day Care parents.

The source encounter records do not currently encode a verified badge-unlock milestone for every individual location. Do not invent a badge suffix. Add a location requirement only when its exact progression gate is supported by source data or a direct in-game observation.
