import type { GameSystem, Listen } from '@mondarth/visualizer-api';
import { offerSystem, loadSystem } from '@module/api/systems';
import { itemMenuEntry } from '@module/apps/menu-entries';
import { MODULE_ID } from '@dnd5e/lib';
import { describeDnd5e } from '@dnd5e/register';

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
  offerSystem(MODULE_ID, describeSystem());
  const system = loadSystem(MODULE_ID);
  if (!system) throw new Error('The mock game is of another system');
  return system;
}

// Listens as Visualizer has game systems do it, but for good.
export const listen: Listen = (hook, heard) => void Hooks.on(hook, heard);
