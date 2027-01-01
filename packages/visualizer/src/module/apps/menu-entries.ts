import { canView } from '@module/access/access';
import { currentSystem } from '@module/api/systems';
import { MODULE_ID } from '@module/lib/constants';
import { LANG, localize } from '@module/lib/localize';
import type { Differences } from '@module/compare/differences';
import type { LiveTurns } from '@module/live/live-turns';
import type { PreferenceStore } from '@module/live/preferences';
import { ActivityDiagramApp } from './activity-diagram-app';
import { LiveTurnsApp } from './live-turns-app';

/** An entry for a menu of Foundry's. */
export interface MenuEntry {
  icon: string;
  label: string;
  onClick: () => void;
}

/**
 * Describe the menu entry that shows an item's diagrams.
 * @param document - What the menu belongs to
 * @returns The entry, or `undefined` for anything but an item with charts that the user may see
 */
export function itemMenuEntry(document: unknown): MenuEntry | undefined {
  const item = canView(document) ? currentSystem()?.documents.asItem(document) : undefined;
  return (
    item && {
      icon: 'fa-solid fa-diagram-project',
      label: `${LANG}.Diagram.Show`,
      onClick: () => void new ActivityDiagramApp(item).render({ force: true }),
    }
  );
}

/**
 * Find what was used in a chat message.
 * @param element - The message in the chat log
 * @returns The item, if it still exists
 */
function itemOf(element: HTMLElement): unknown {
  const message = game.messages?.get(element.dataset['messageId'] ?? '');
  return message && currentSystem()?.documents.itemOf(message);
}

/**
 * Add "Show State Diagram" to the menu in the header of every item's sheet, if there are charts of it. Game systems add it to menus of
 * their own. Chat cards have it too: they may be all that a player sees of an
 * item that a GM lets them see the diagrams of.
 */
export function registerMenuEntries(): void {
  Hooks.on('getHeaderControlsApplicationV2', (app, controls) => {
    if (!(app instanceof foundry.applications.api.DocumentSheetV2)) return;
    const entry = itemMenuEntry(app.document);
    if (entry) controls.push({ action: `${MODULE_ID}.showDiagram`, ...entry });
  });

  Hooks.on('getChatMessageContextOptions', (_app, options) => {
    options.push({
      icon: 'fa-solid fa-diagram-project',
      label: `${LANG}.Diagram.Show`,
      visible: element => itemMenuEntry(itemOf(element)) !== undefined,
      onClick: (_event, element) => itemMenuEntry(itemOf(element))?.onClick(),
    });
  });

  const closeUnviewable = (): void => {
    for (const app of foundry.applications.instances.values()) {
      if (app instanceof ActivityDiagramApp && !app.isViewable) void app.close();
    }
  };
  Hooks.on('updateItem', closeUnviewable);
  Hooks.on('updateActor', closeUnviewable);
}

/**
 * Add "Show Turns" to the header of the combat tracker, for everybody: what a player sees in the window is limited to what
 * they may observe, or were granted access to. Foundry's scene controls would not do, as they need a scene.
 * @param live - What the window shows
 * @param preferences - How the user wants it shown
 * @param differences - What was unexpected, for a GM
 */
export function registerTurnsButton(live: LiveTurns, preferences: PreferenceStore, differences: Differences): void {
  Hooks.on('renderCombatTracker', (_app, element) => {
    const action = `${MODULE_ID}.showTurns`;
    const header = element.querySelector('.combat-tracker-header');
    if (!currentSystem() || !header || header.querySelector(`[data-action="${action}"]`)) return;

    const button = document.createElement('button');
    const label = localize(`${LANG}.Live.Open`);
    button.type = 'button';
    button.className = 'inline-control combat-control icon fa-solid fa-hourglass-half';
    button.dataset['action'] = action;
    button.dataset['tooltip'] = label;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', event => {
      // The tracker would ask the current combat to do it, and fail if there is none.
      event.stopPropagation();
      void new LiveTurnsApp(live, preferences, differences).render({ force: true });
    });
    // Foundry keeps a place free beside the menu of the encounter.
    const free = header.querySelector('.control-buttons.right .spacer');
    if (free) free.replaceWith(button);
    else header.append(button);
  });
}
