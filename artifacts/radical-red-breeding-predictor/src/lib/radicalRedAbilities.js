// Radical Red randomized-ability formula (reverse-engineered from the Squirrels-patched FireRed ROM).
//
// STATUS: matches all 2,917 mappings in the tested dex export (trainer ID 0xDB5ADFDE) and the
// in-game Caterpie / Bulbasaur checks. The `x > N` wrap rule is fitted to that data (the ROM code,
// read statically, wraps at `x >= N`). Unusual edge cases are NOT independently verified.
//
// Inputs must be Radical Red's own species IDs (the dex export "id", NOT the national dex number)
// and original ability IDs from the base stats table (the dex export "originalId").
// trainerId is the 32-bit value (SID * 65536 + TID) - the same value stored as each Pokemon's OT ID.
//
// Pool order is exactly as stored in the ROM. Do NOT sort or deduplicate.

export const POOL_RESTRICTED = Object.freeze([
  1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
  17, 18, 19, 20, 21, 22, 23, 24, 26, 27, 28, 29, 30, 31, 32, 33,
  34, 37, 38, 39, 40, 41, 42, 43, 44, 46, 47, 48, 49, 50, 51, 52,
  53, 54, 55, 56, 57, 58, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69,
  70, 71, 72, 73, 75, 77, 78, 79, 81, 82, 83, 84, 85, 86, 87, 88,
  89, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105,
  106, 107, 108, 109, 110, 112, 113, 114, 115, 116, 119, 121, 122, 123,
  124, 125, 126, 127, 128, 129, 130, 132, 133, 135, 136, 137, 138, 139,
  140, 141, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154, 158,
  160, 161, 162, 163, 166, 167, 169, 171, 175, 177, 178, 179, 185, 186,
  187, 188, 189, 190, 192, 193, 194, 195, 196, 198, 199, 200, 201, 202,
  203, 204, 206, 208, 209, 210, 215, 216, 217, 218, 220, 221, 222, 223,
  224, 225, 226, 227, 228, 229, 230, 231, 233, 234, 235, 236, 237, 238,
  239, 240, 241, 242, 243, 244, 245, 246, 248, 249, 251, 74, 254, 255, 253
]);

// Normal pool: ROM 0x1162ED6 (236 entries). Not verified against any game run.
export const POOL_NORMAL = Object.freeze([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
  17, 18, 19, 20, 21, 22, 23, 24, 26, 27, 28, 29, 30, 31, 32, 33,
  34, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50,
  51, 52, 53, 54, 55, 56, 57, 58, 60, 61, 62, 63, 64, 65, 66, 67,
  68, 69, 70, 71, 72, 73, 75, 77, 78, 79, 80, 81, 82, 83, 84, 85,
  86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101,
  102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117,
  118, 119, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134,
  135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146, 147, 148, 149, 150,
  151, 152, 153, 154, 157, 158, 160, 161, 162, 163, 166, 167, 169, 171, 172, 173,
  175, 176, 177, 178, 179, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190, 191,
  192, 193, 194, 195, 196, 197, 198, 199, 200, 201, 202, 203, 204, 206, 207, 208,
  209, 210, 212, 213, 214, 215, 216, 217, 218, 220, 221, 222, 223, 224, 225, 226,
  227, 228, 229, 230, 231, 233, 234, 235, 236, 237, 238, 239, 240, 241, 242, 243,
  244, 245, 246, 247, 248, 249, 251, 252, 74, 254, 255, 253
]);

export function randomizeAbility(originalAbility, speciesId, trainerId, pool = POOL_RESTRICTED) {
  const N = pool.length;
  const tid = trainerId >>> 0;
  let x = (originalAbility + speciesId + ((tid & 0xFFFF) % N)) & 0xFFFF;
  if (x > N) x = (x - N + 2) & 0xFFFF;
  x ^= ((tid >>> 16) & 0xFFFF) % 255;
  return pool[x % N];
}

// Combine the two 16-bit halves read from the save (SaveBlock2 +0x0A = TID, +0x0C = SID).
export function trainerIdFromParts(tid, sid) {
  return (((sid & 0xFFFF) << 16) | (tid & 0xFFFF)) >>> 0;
}
