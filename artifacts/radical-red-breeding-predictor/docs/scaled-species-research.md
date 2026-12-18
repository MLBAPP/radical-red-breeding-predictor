# Scaled Species Randomizer research

Mode detection and progression event flags are separate from the normal Species Randomizer. Event flags are read from the reconstructed fourteen-sector logical save at event flag base 0xEE0. Branch order follows [JwowSquared/Radical-Red-Pokedex commit 586393ab3f1eb6356aaac61f563f6e1ac17131ce](https://github.com/JwowSquared/Radical-Red-Pokedex/commit/586393ab3f1eb6356aaac61f563f6e1ac17131ce), including the 0x930 guard and special flags 0x94F, 0x103E, and 0x104A.

Pools: Start 330, Misty 569, Erika 904, Giovanni (Silph Co.) 927, Sabrina 979, Clair 1032. Original ordering and duplicate slots are preserved.

## Mapping formula is unknown
No recovered source establishes how an original species maps to a Scaled output slot. Production mapScaledSpecies therefore always returns unknown / NOT VERIFIED and is not based on the normal Trainer ID multiplication.

The workbench has three generic test-only candidates: FNV-1a over Trainer ID, checkpoint, and species; Xorshift32 seeded by XOR of those values; and a species-only integer hash to test whether Trainer ID/checkpoint are ignored. These are hypotheses, not known Radical Red algorithms, and never drive production predictions. Test multiple species, checkpoints, and distinct Trainer IDs; a few matches are not proof.

Community reports and the Radical Red 4.1 changelog support wild encounter reshuffles after Misty, Erika, Giovanni at Silph Co., Sabrina, and Clair, including day/night tables. Boss names are used rather than badge ordinals because community descriptions conflict about Sabrina's ordinal. Chillet trade remains Chillet. Mythicals unlock after Clair except Arceus and Eternatus. Reports about eggs, gifts, raids, vendors, and shard eggs do not establish that every source uses the same transformation.
