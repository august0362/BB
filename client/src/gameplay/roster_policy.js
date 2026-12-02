/**
 * Centralized, reversible tank retirement policy (M10).
 * Keeps original tank assets and definitions intact while excluding retired
 * tanks from player-facing UI, selection, and recommendation pools.
 */
export const RETIREMENT_ENABLED = true;

export const RETIRED_TANK_IDS = Object.freeze(
  RETIREMENT_ENABLED
    ? [
        10000001, // Iron Man
        10000032, // Teddy Bear
        10000033, // Pea Shooter
        10000040, // Werewolf
        10000053, // Superman
        10000060, // Minion
        10000072, // Apocalypse / Strike
        10000073, // Baymax
        10000109, // Stone God
        10000111, // Tsubasa
      ]
    : []
);

const retiredSet = new Set(RETIRED_TANK_IDS);

export function isRetiredTank(tankId) {
  return retiredSet.has(Number(tankId));
}
