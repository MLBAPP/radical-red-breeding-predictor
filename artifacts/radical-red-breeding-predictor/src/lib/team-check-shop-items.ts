/**
 * Verified repeat-purchase held items for Radical Red 4.1 Hardcore.
 *
 * Prices and vendors are sourced from the 4.1 item/TM location guide.
 * These are renewable shop supplies, not claims that the player already owns
 * them. The simulator may equip them once the relevant shop is reachable.
 *
 * Ability Pills and Ability Patches are repeat-purchasable in Saffron City.
 * Bottle Caps remain finite and are tracked from the loaded save. The free
 * Route 2/Cerulean pickups and raid drops are not assumed: the loaded save's
 * inventory is the authority on whether those optional sources were obtained.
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
  { itemKey: 'abilitypatch', availableFromTrainerOrder: 51, shop: 'Saffron City' },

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
  const item = SHOP_HELD_ITEMS.find((entry) =>
    entry.itemKey === itemKey && trainerOrder >= entry.availableFromTrainerOrder,
  );
  return item?.shop ?? null;
}
