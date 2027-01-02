import { openApi } from '@module/api/api';
import { currentSystem } from '@module/api/systems';
import { registerHouseRulesMenu } from '@module/apps/house-rules-app';
import { registerMenuEntries, registerTurnsButton } from '@module/apps/menu-entries';
import { renderAgain } from '@module/apps/svelte-app';
import { Comparisons } from '@module/compare/comparisons';
import { Differences, registerKeptCases } from '@module/compare/differences';
import { registerHouseRules } from '@module/house-rules/settings';
import { LANG } from '@module/lib/localize';
import { log } from '@module/lib/logger';
import { foundryStore, gmChannel, registerRecords } from '@module/live/foundry-ports';
import { LiveTurns } from '@module/live/live-turns';
import { carryOverPreferences, registerPreferences } from '@module/live/preferences';
import { startLive } from '@module/live/start';
import { registerSetPages } from '@module/set-page/sheet';
import { registerOutsideRules } from '@module/outside/settings';

const comparisons = new Comparisons(() => currentSystem()?.comparison);
const differences = new Differences(comparisons);

Hooks.once('init', () => {
  log.info('Initializing');
  registerRecords();
  registerOutsideRules();
  registerHouseRules();
  registerKeptCases();
  registerMenuEntries();
  registerSetPages();
  registerTurnsButton(new LiveTurns(foundryStore, comparisons), registerPreferences(), differences);
});

Hooks.once('setup', () => {
  let follow: ReturnType<typeof startLive> | undefined;
  const begin = (): void => {
    const system = currentSystem();
    if (!system) return;
    registerHouseRulesMenu();
    follow ??= startLive({ channel: gmChannel, store: foundryStore, comparisons });
    follow(system);
  };
  let isReady = false;
  openApi(() => {
    // Until then there is nothing to follow.
    if (!isReady) return;
    begin();
    renderAgain();
  });

  Hooks.once('ready', () => {
    isReady = true;
    if (!currentSystem()) {
      log.info(`No module describes ${game.system.id}.`);
      if (game.user?.isGM) {
        ui.notifications?.warn(`${LANG}.Api.NoSystem`, { format: { system: game.system.title } });
      }
      return;
    }
    carryOverPreferences().catch((error: unknown) => {
      log.error('The former display options could not be carried over.', error);
    });
    begin();
  });
});
