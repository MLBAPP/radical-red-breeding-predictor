/**
 * Verified repeat-purchase held items for Radical Red 4.1 Hardcore.
 *
 * Prices and vendors are sourced from the 4.1 item/TM location guide.
 * These are renewable shop supplies, not claims that the player already owns
 * them. The simulator may equip them once the relevant shop is reachable.
 *
 * Ability Pills and Dream Patches are repeat-purchasable in the Saffron City
 * Fan Club. Radical Red 4.1 replaced the older Bottle Cap NPC mechanic with
 * Dream Patch. Save-owned quantities remain separate from renewable shop stock.
 */

export type ShopHeldItem = {
  itemKey: string;
  availableFromTrainerOrder: number;
  shop: string;
};

const SHOP_HELD_ITEMS: ShopHeldItem[] = [
  // Saffron City Fanclub: unlocked when the campaign reaches Saffron.
  { itemKey: 'cheriberry', availableFromTrainerOrder: 51, shop: 'Saffron City Fanclub' },
  { itemKey: 'chestoberry', availableFromTrainerOrder: 51, shop: 'Saffron City Fanclub' },
  { itemKey: 'rawstberry', availableFromTrainerOrder: 51, shop: 'Saffron City Fanclub' },
  { itemKey: 'aspearberry', availableFromTrainerOrder: 51, shop: 'Saffron City Fanclub' },
  { itemKey: 'persimberry', availableFromTrainerOrder: 51, shop: 'Saffron City Fanclub' },
  { itemKey: 'abilitycapsule', availableFromTrainerOrder: 51, shop: 'Saffron City Fan Club' },
  { itemKey: 'dreampatch', availableFromTrainerOrder: 51, shop: 'Saffron City Fan Club' },
  { itemKey: 'powerbracer', availableFromTrainerOrder: 51, shop: 'Saffron City Fan Club' },
  { itemKey: 'powerbelt', availableFromTrainerOrder: 51, shop: 'Saffron City Fan Club' },
  { itemKey: 'powerlens', availableFromTrainerOrder: 51, shop: 'Saffron City Fan Club' },
  { itemKey: 'powerband', availableFromTrainerOrder: 51, shop: 'Saffron City Fan Club' },
  { itemKey: 'poweranklet', availableFromTrainerOrder: 51, shop: 'Saffron City Fan Club' },
  { itemKey: 'powerweight', availableFromTrainerOrder: 51, shop: 'Saffron City Fan Club' },
  { itemKey: 'destinyknot', availableFromTrainerOrder: 51, shop: 'Saffron City Fan Club' },
  { itemKey: 'rednectar', availableFromTrainerOrder: 51, shop: 'Saffron City Fan Club' },
  { itemKey: 'yellownectar', availableFromTrainerOrder: 51, shop: 'Saffron City Fan Club' },
  { itemKey: 'pinknectar', availableFromTrainerOrder: 51, shop: 'Saffron City Fan Club' },
  { itemKey: 'purplenectar', availableFromTrainerOrder: 51, shop: 'Saffron City Fan Club' },

  // Cinnabar Pokémon Lab: repeat-purchase stock available after reaching the Lab.
  { itemKey: 'whiteherb', availableFromTrainerOrder: 85, shop: 'Cinnabar Pokémon Lab' },
  { itemKey: 'lumberry', availableFromTrainerOrder: 85, shop: 'Cinnabar Pokémon Lab' },
];

/**
 * Return renewable shop stock unlocked by the current campaign checkpoint.
 * A generous per-item count represents repeat purchases funded by the user's
 * planned Nugget farming; it is not added to the save's owned inventory.
 */
export function getTeamCheckShopHeldItemInventory(
  trainerOrder: number,
  hardcore: boolean,
): Record<string, number> {
  if (!Number.isFinite(trainerOrder) || !hardcore) return {};
  return Object.fromEntries(
    SHOP_HELD_ITEMS
      .filter((item) => trainerOrder >= item.availableFromTrainerOrder)
      .map((item) => [item.itemKey, 99]),
  );
}

export function getTeamCheckShopHeldItemSource(itemKey: string, trainerOrder: number): string | null {
  const normalizedKey = itemKey.toLowerCase().replace(/[^a-z0-9]/g, '');
  const canonicalKey = normalizedKey === 'dreammist' ? 'dreampatch' : normalizedKey;
  const item = SHOP_HELD_ITEMS.find((entry) =>
    entry.itemKey === canonicalKey && trainerOrder >= entry.availableFromTrainerOrder,
  );
  return item?.shop ?? null;
}

/**
 * Shop resources become renewable at the exact point the campaign first
 * reaches Saffron. Return stock only on that unlock transition so a depleted
 * trial balance is not refilled after every later battle.
 */
export function getTeamCheckNewlyUnlockedAbilityShopStock(
  previousTrainerOrder: number | undefined,
  currentTrainerOrder: number,
  hardcore: boolean,
): Record<string, number> {
  const previouslyReachedSaffron = previousTrainerOrder !== undefined && previousTrainerOrder >= 51;
  if (!hardcore || currentTrainerOrder < 51 || previouslyReachedSaffron) return {};
  return { abilitycapsule: 99, dreampatch: 99 };
}

/**
 * Hardcore progression gates for terrain seeds. The boss must be defeated
 * before the corresponding seed can be used or farmed for Team Check.
 */
const HARDCORE_UNOBTAINABLE_HELD_ITEMS = new Set([
  'weaknesspolicy',
  'throatspray',
  'airballoon',
  'lightclay',
  'damprock',
  'heatrock',
  'icyrock',
  'smoothrock',
  'ejectbutton',
  'boosterenergy',
]);

/**
 * Enforce Hardcore-specific availability without restricting ordinary-mode
 * runs. Terrain seeds become legal only after their corresponding boss.
 */
export function isTeamCheckHeldItemUnlocked(
  itemKey: string,
  trainerOrder: number,
  hardcore = false,
): boolean {
  const key = itemKey.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!hardcore) return true;
  if (HARDCORE_UNOBTAINABLE_HELD_ITEMS.has(key)) return false;
  if (key === 'electricseed') return trainerOrder > 27;
  if (key === 'mistyseed') return trainerOrder > 52;
  if (key === 'psychicseed') return trainerOrder > 81;
  return true;
}
