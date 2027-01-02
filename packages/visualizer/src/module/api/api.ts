import type { GameSystem, VisualizerApi } from '@mondarth/visualizer-api';
import { itemMenuEntry } from '@module/apps/menu-entries';
import { MODULE_ID } from '@module/lib/constants';
import { LANG } from '@module/lib/localize';
import { log } from '@module/lib/logger';
import { shared } from './shared';
import { loadSystem, offerSystem } from './systems';

const api: VisualizerApi = Object.freeze({ version: 0, registerSystem: offerSystem, itemMenuEntry, ...shared });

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
