import { registerMenuEntries, registerTurnsButton } from '@module/apps/menu-entries';
import { startCatalogue } from '@module/events/catalogue';
import { availablePlaySources } from '@module/events/sources';
import { log } from '@module/lib/logger';
import { combatFlagStore, gmChannel } from '@module/live/foundry-ports';
import { LiveTurns } from '@module/live/live-turns';
import { registerPreferences } from '@module/live/preferences';
import { availableSources } from '@module/live/sources';
import { startLive } from '@module/live/start';

Hooks.once('init', () => {
  log.info('Initializing');
  registerMenuEntries();
  registerTurnsButton(new LiveTurns(combatFlagStore), registerPreferences());
});

Hooks.once('ready', () => {
  if (game.system.id !== 'dnd5e') return;
  startLive({ channel: gmChannel, store: combatFlagStore, sources: availableSources() });
  startCatalogue(availablePlaySources(), observation => {
    log.debug(observation.event, observation);
  });
});
