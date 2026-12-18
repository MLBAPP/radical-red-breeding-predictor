# Scaled Species Randomizer research

Scaled Species mode detection and progression event flags are separate from the normal Species Randomizer. Event flags are read from the reconstructed fourteen-sector logical save at event flag base 0xEE0. CFRU extended flags are read from the extended flag region at 0xF24.

## Progression pools

| Checkpoint | Pool size |
|---|---:|
| Start | 330 |
| Misty | 569 |
| Erika | 904 |
| Silph Co. (Giovanni event) | 927 |
| Sabrina | 979 |
| Clair | 1032 |

Pool order and duplicate slots are significant and must remain unchanged.

## Mapping formula

```ts
const slot = (Math.imul(originalSpeciesId, trainerId >>> 0) >>> 0) % pool.count;
const mappedSpeciesId = pool.speciesIds[slot];
```

Wild/gift/trade/raid source records use one mapping step. Day Care egg prediction uses two mapping steps. The normal Species Randomizer path remains separate.

## Verification limits

The formula matched 21/21 observed wild encounter results and two Day Care hatch observations across the starting and post-Misty checkpoints. Later checkpoints and special non-deterministic branches are identified separately and are not represented as empirically verified. The UI must show predictions as unavailable when the save flags do not select a recognized deterministic pool.
