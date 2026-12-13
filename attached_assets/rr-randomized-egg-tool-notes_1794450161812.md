# Radical Red 4.1 randomized egg tool: verified logic and handoff notes

Written from the Geki save (Hardcore / Random Species / Random Abilities / Random Learnset). Items are labelled **Verified**, **Likely** or **Not verified**.

## 1. What the tool should do

The player clicks a Pokémon they want. The tool shows which Pokémon to put in the day care with Ditto to hatch it. It reads the randomizer settings from the player's own save file.

## 2. How a randomized egg is decided (Verified on Geki's save)

Two species swaps are applied in a row to the parent's base form.

1. Take the parent that is not Ditto. Find its **base form** (the first stage of its evolution line). Radical Red's ROM does this with the normal evolution table, which is unchanged. Blastoise, Wartortle and Squirtle all give Squirtle.
2. **First swap:** `middle = Map(base)`. This is the species stored inside the egg. Checked in a save taken while the egg was in the party: the egg held species ID 17 (Pidgeotto), not the final hatch.
3. **Second swap:** `hatch = Map(middle)`. This is what actually hatches (Pawmot).

Worked example: Squirtle line, then Pidgeotto, then Pawmot. Confirmed in game.
Second example: Gastly line (Gengar), then Salazzle, then Rampardos. Confirmed in game.
Third example, from the player's own tests: a Poliwhirl and Ditto hatched Snorunt. This was supplied by the player and not re-checked here.

Because the second swap acts directly on the stored species, the hatch is often an evolved form (Pawmot, Poliwhirl, Rampardos). Nothing walks it back to a base form.

## 3. The swap formula (Verified against Geki's save)

```js
const slot = (Math.imul(speciesId, trainedId >>> 0) >>> 0) % pool.count;
const mapped = pool.speciesIds[slot];
```

- `speciesId` is the internal species ID. In the Dex export JSON this is the `id` field, not `dexId`. The two differ for forms (Pawmot: id 845, dexId 923).
- `trainedId` is the 32-bit trainer ID stored at byte offset `0x00A` of save section 0. For Geki it is `0xDB5ADFDE` (3680165854). The ID is even, which means only even slots are ever used and many species share a slot.
- `pool` is the randomizer pool. The default pool has 1,032 entries and includes duplicates. **Duplicates must be kept**, because removing them shifts the slot positions.

### Check run on Geki's save

Slots computed as `imul(id, trainedId) % 1032`. Species in the same row came from the same "Original Pkm" list in the tracker, so they must share a slot.

| Result species | Originals checked | Slots |
|---|---|---|
| Pawmot | Pidgeotto, Altaria-Mega, Gabite | 942, 942, 942 |
| Squirtle | Zygarde-Complete, Rellor | 156, 156 |
| Blastoise | Shuckle, Virizion | 406, 406 |
| Bulbasaur | Sableye, Arceus-Ghost, Eternatus-Eternamax | 20, 20, 20 |
| Pidgeotto | Squirtle, Blaziken-Mega, Chimecho, Hydrapple | 218, 218, 218, 218 |
| Rampardos | Spiritomb, Salazzle | 578, 578 |
| Salazzle | Gastly, Gible, Stufful | 752, 752, 752 |

Every group matches except the generic "Unown" entry (slot 350 versus 156 for the others in its group). The tracker's "Unown" label stands for several internal IDs, so this is probably a form-ID issue. **Not verified.**

Chain check: Squirtle sits in slot 218, which is Pidgeotto's group. Pidgeotto sits in slot 942, which is Pawmot's group. Gastly sits in slot 752 (Salazzle's group) and Salazzle in slot 578 (Rampardos's group).

## 4. Reverse lookup for the click-a-Pokémon feature

To find what to breed for a target T:

1. `middles` = every original species whose slot maps to T (use the pool, keeping duplicates).
2. For each middle M, `bases` = every original species whose slot maps to M.
3. Keep only bases that are **first-stage** Pokémon (no pre-evolution). Any Pokémon in that evolution line can go in the day care with Ditto.
4. Show every route found. A target can have several routes, or none.

The tracker's `originalpokemon has 'X'` advanced search runs step 1 and 2 in the forward direction (it returns what X turns into).

## 5. Reading the save (Verified from the tracker's source)

- The file has two save slots of 14 sectors each (0x1000 bytes per sector). Pick the slot with the higher save counter (u32 at sector offset `0xFFC`). Find sectors by ID (u16 at sector offset `0xFF4`). Do not assume sector order.
- Trainer ID: sector 0, offset `0x00A`, 32-bit little-endian.
- Randomizer flags (all in sector 0 unless noted):
  - Random species: offset `0xF2C`, bit `0x1`
  - Random learnsets: offset `0xF2C`, bit `0x2`
  - Random abilities: offset `0xF2C`, bit `0x4`
  - Scaled species: offset `0xF2B`, bit `0x4`
  - Hardcore: sector 4, offset `0xDB2`, bit `0x10`
  - Restricted: sector 4, offset `0xDC3`, bit `0x40`
- Pokémon in a Radical Red save are stored **unencrypted**, unlike vanilla Fire Red. A party member is 100 bytes starting at logical SB1 offset `0x38 + 100 * slot`, with the species ID as a 16-bit value at byte `0x20`. An egg has bit 30 set in the 32-bit word at byte `0x48`.

## 5b. What the ROM contains (Verified)

- The egg-species routine is vanilla logic. It walks back through the unmodified evolution table to the base form, with the usual special cases for the Nidoran line.
- There is no stored table of species swaps in the ROM. The swap is computed from the trainer ID at runtime.

## 6. Where the pool comes from (Not verified by me)

- The default pool of 1,032 entries lives in the live Radical Red Pokédex project, in files named `displayMethods.js` and `randomizerMetadata.js` (function `mapSpeciesFromRandomizerPool`). This was reported by an earlier working session. The public copy of the repo I could clone did not contain these files, so I could not read the pool myself.
- A save may select a different pool through event flags. Geki has all twelve investigated branch flags off, which falls back to the default pool. That is an inference, not a detected setting.

## 7. Not verified yet

- Split evolution lines, baby Pokémon that need incense (for example the Mantine line), and other special hatch cases.
- Form handling. The tool must use the internal `id`, and the Electric/Poison Mantine the player reported needs its exact ID confirmed.
- Other saves with different trainer IDs, settings or pools.
- Egg vendor (shard) rewards. An earlier session treated them as the ordinary swap applied to the starters. That is likely wrong, because Treecko appeared in a calculated list but is unobtainable in Geki's run. Do not reuse those lists.
- The 11 player-tested pairs (Blastoise to Pawmot, Charmeleon to Sandaconda, Empoleon to Lileep, Typhlosion to Mantine, Blaziken to Wooper, Aggron to Beldum, Boltund to Stunfisk, Mightyena to Tarountula, Sandslash to Squawkabilly, Sandaconda to Poliwhirl, Gengar to Rampardos). They make a good regression test once the pool is loaded: base form, then pool lookup, then pool lookup again, should reproduce every one.

## 8. Suggested build order

1. Save reader (trainer ID, flags, pool choice).
2. Pool loader that preserves duplicates and the slot order.
3. `Map()` function and reverse lookup.
4. Base-form finder from the Dex export evolution data.
5. Regression test against the 11 hatch pairs above.
6. Interface (sprites, click to pick, show the day care parent line).
