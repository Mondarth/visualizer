import type { Comparisons } from '@module/compare/comparisons';
import { startCatalogue } from '@module/events/catalogue';
import type { PlaySource } from '@module/events/catalogue';
import { MODULE_ID } from '@module/lib/constants';
import { log } from '@module/lib/logger';
import { readOutsideRules } from '@module/outside/settings';
import type { Castings, RecordStore, ReportChannel, Source } from './ports';
import type { TurnReport } from './record';
import { OUTSIDE } from './record';
import { Recorder } from './recorder';
import { recordTurnEvents } from './turn-events';
import { Watcher } from './watcher';

/**
 * Start observing play, and recording what every client observes. To be called once, when the game is ready.
 * @param options - What to do it with
 * @param options.channel - Carries reports to the client that records them
 * @param options.store - Holds the records
 * @param options.sources - Observe play on this client
 * @param options.events - Name what happens in play, for charts to follow
 * @param options.castings - Acts on what is made to wait for its last turn
 * @param options.comparisons - Compare what came of it with what was expected
 */
export function startLive(options: {
  channel: ReportChannel;
  store: RecordStore;
  sources: Source[];
  events: PlaySource[];
  castings?: Castings;
  comparisons: Comparisons;
}): void {
  const { channel, store, sources, events, castings, comparisons } = options;
  const recorder = new Recorder(store, readOutsideRules);
  channel.receive((combat, report) => {
    recorder.add(combat, report);
  });

  // Everybody sees turns change, so the client that keeps the record can note them by itself.
  const noteTurn = (combat: Combat.Implementation): void => {
    const { id, started, round, combatant, previous } = combat;
    if (!game.user?.isActiveGM || !started || !id || !combatant?.id) return;
    recorder.add(id, { type: 'turn', turn: { round, combatant: combatant.id }, first: !previous?.combatantId });
  };
  // On the active GM's client `combatTurnChange` waits for Foundry's own handling of the turn, by which time players may
  // have reported what they did in it. It is still needed for turns that change as a combatant is removed.
  Hooks.on('updateCombat', noteTurn);
  Hooks.on('combatTurnChange', noteTurn);
  if (game.combat) noteTurn(game.combat);

  const sink = {
    report: (report: TurnReport, place?: typeof OUTSIDE): void => {
      if (place) channel.send(place, report);
      else if (game.combat?.started && game.combat.id) channel.send(game.combat.id, report);
    },
    recorded: () => [game.combat?.id ?? '', OUTSIDE].flatMap(place => store.read(place)?.uses ?? []),
  };
  for (const source of sources) source.start(sink);

  const watcher = new Watcher(
    store,
    (combat, run) => {
      recorder.add(combat, { type: 'run', run });
    },
    castings,
  );
  Hooks.on('deleteCombat', combat => {
    if (combat.id) watcher.leave(combat.id, combat.getFlag(MODULE_ID, 'record')?.runs ?? []);
  });
  const noteEvent = recordTurnEvents(store, (combat, report) => {
    recorder.add(combat, report);
  });
  startCatalogue(events, observation => {
    log.debug(observation.event, observation);
    watcher.hear(observation);
    noteEvent(observation);
    comparisons.hear(observation);
  });
  comparisons.start();
}
