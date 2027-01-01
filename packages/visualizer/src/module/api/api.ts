import type { MenuEntry } from '@module/apps/menu-entries';
import { itemMenuEntry } from '@module/apps/menu-entries';
import { MODULE_ID } from '@module/lib/constants';
import { LANG } from '@module/lib/localize';
import { log } from '@module/lib/logger';
import type { GameSystem } from './game-system';
import { loadSystem, offerSystem } from './systems';

/** What Visualizer offers to other modules. It is not stable yet: anything can change with its version. */
export interface VisualizerApi {
  /** Goes up with every change that modules have to be adapted to. */
  readonly version: number;
  /**
   * Register what a module describes of a game system. It is used once the module sends the hook
   * `mondarth-visualizer.moduleReady`, with its ID. To change something, register it again, and send the hook again.
   * @param module - The ID of the module
   * @param system - What it describes
   */
  registerSystem: (module: string, system: GameSystem) => void;
  /**
   * Make an entry that opens the diagrams of an item, for a menu that Visualizer does not know of.
   * @param document - What the menu is for
   * @returns The entry, or `undefined` if there are no charts of it, or the user may not see them
   */
  itemMenuEntry: (document: unknown) => MenuEntry | undefined;
}

const api: VisualizerApi = Object.freeze({ version: 0, registerSystem: offerSystem, itemMenuEntry });

/**
 * Let other modules register. To be called once, during `setup`, when each of them has had the chance to listen.
 * @param onLoaded - Told whenever a game system has been loaded, or loaded again
 */
export function openApi(onLoaded: (system: GameSystem) => void): void {
  const own = game.modules.get(MODULE_ID);
  // For whoever begins to listen too late for the hook.
  if (own) own.api = api;
  Hooks.on(`${MODULE_ID}.moduleReady`, id => {
    try {
      const system = loadSystem(id);
      if (!system) return;
      log.info(`Loaded ${id}`);
      onLoaded(system);
    } catch (error) {
      log.error(`${id} could not be loaded.`, error);
      if (game.user?.isGM) ui.notifications?.error(`${LANG}.Api.LoadFailed`, { format: { module: id } });
    }
  });
  Hooks.callAll(`${MODULE_ID}.ready`, api);
}
