import { offerSystem, loadSystem } from '@module/api/systems';
import { itemMenuEntry } from '@module/apps/menu-entries';
import { describeDnd5e, DND5E_MODULE } from '@module/dnd5e/register';
import type { GameSystem } from '@module/api/game-system';
import type { Listen } from '@module/api/listeners';

/**
 * Describe dnd5e, going by the modules that are active in the mock `game`.
 * @returns The description
 */
export const describeSystem = (): GameSystem => describeDnd5e({ itemMenuEntry });

/**
 * Load the description of dnd5e, going by the modules that are active in the mock `game`, which has to be installed.
 * @returns What was loaded
 */
export function loadDnd5e(): GameSystem {
  offerSystem(DND5E_MODULE, describeSystem());
  const system = loadSystem(DND5E_MODULE);
  if (!system) throw new Error('The mock game is of another system');
  return system;
}

// Listens as Visualizer has game systems do it, but for good.
export const listen: Listen = (hook, heard) => void Hooks.on(hook, heard);
