# Bundled Radical Red data

- `randomizer-metadata.json` is extracted without reordering from `src/randomizerMetadata.js` in the Radical-Red-Pokedex `feature/advanced-search-export` branch. The pool arrays, including duplicate IDs, are retained as published.
- `species.json` contains the internal species IDs, names, family ancestors, and egg groups from that branch's `data.js`.
- `encounter-locations.json` preserves the source encounter buckets, including day/night, rods, gifts, trades, static encounters, roaming encounters, and raids. Location records are mapped once for a run.
- `held-items.json` joins each source species' item slots to the source item names by internal ID. The source does not provide odds, so the app does not show percentages.
- `mansion-shards.json` contains Green, Blue, and Red starter lists transcribed from the community Egg Vendor reference sheet. It is not an in-game verified reward table, and no randomized outcome is calculated from it.
- Sprite images are loaded from the same source repository at commit `586393ab3f1eb6356aaac61f563f6e1ac17131ce`; the app does not bundle the image files.

Source: https://github.com/sangvo1991/Radical-Red-Pokedex/tree/feature/advanced-search-export

Shard reference: https://docs.google.com/spreadsheets/d/15mUFUcN8250hRL7iUOJPX0s1rMcgVuJPuHANioL4o2o/
