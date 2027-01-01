import { replaceBlocks } from '@module/model/blocks';
import type { GameSystem } from './game-system';

/** What modules registered, by their IDs. Nothing of it is used before it is loaded. */
const offered = new Map<string, GameSystem>();
let loaded: { module: string; system: GameSystem } | undefined;

/**
 * Take in what a module describes of a game system, until the module says that it is ready.
 * @param id - The ID of the module
 * @param system - What it describes. It replaces what the module registered before
 */
export function offerSystem(id: string, system: GameSystem): void {
  offered.set(id, system);
}

/**
 * Load what a module registered, in the place of what was loaded of it before.
 * @param id - The ID of the module
 * @returns What was loaded, or `undefined` if there is nothing for the game system of this world
 * @throws {Error} If something is wrong with it, or another module describes the game system. What was loaded before stays
 */
export function loadSystem(id: string): GameSystem | undefined {
  const system = offered.get(id);
  if (system?.system !== game.system.id) return undefined;
  if (loaded && loaded.module !== id) {
    throw new Error(`${loaded.module} describes ${system.system} already, so ${id} cannot`);
  }
  replaceBlocks(system.blocks, loaded?.system.blocks);
  loaded = { module: id, system };
  return system;
}

/**
 * Find what describes the game system of this world.
 * @returns What was loaded, or `undefined` if no module described it yet
 */
export const currentSystem = (): GameSystem | undefined => loaded?.system;
