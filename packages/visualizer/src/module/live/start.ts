import type { Castings, GameSystem, Sink } from '@mondarth/visualizer-api';
import { blocksOf, OUTSIDE } from '@mondarth/visualizer-api';
import { Listeners } from '@module/api/listeners';
import type { Comparisons } from '@module/compare/comparisons';
import { startCatalogue } from '@module/events/catalogue';
import { createFoundryEvents } from '@module/events/foundry-events';
import { MODULE_ID } from '@module/lib/constants';
import { log } from '@module/lib/logger';
import { readOutsideRules } from '@module/outside/settings';
import type { RecordStore, ReportChannel } from './ports';
import { Recorder } from './recorder';
import { recordTurnEvents } from './turn-events';
import { Watcher } from './watcher';

/** What is needed of a game system to observe play. */
type Observed = Pick<GameSystem, 'editions' | 'events' | 'sources' | 'turns' | 'castings' | 'start'>;

/**
 * Start recording what every client observes. To be called once, when the game is ready.
 * @param options - What to do it with
 * @param options.channel - Carries reports to the client that records them
 * @param options.store - Holds the records
 * @param options.comparisons - Compare what came of it with what was expected
 * @returns What starts observing play on this client, in the way of a game system. Called again, it stops what it started before
 */
export function startLive(options: {
  channel: ReportChannel;
  store: RecordStore;
  comparisons: Comparisons;
}): (system: Observed) => void {
  const { channel, store, comparisons } = options;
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

  let castings: Castings | undefined;
  const watcher = new Watcher(
    store,
    (combat, run) => {
      recorder.add(combat, { type: 'run', run });
    },
    {
      complete: (...casting) => castings?.complete(...casting),
      end: (...casting) => castings?.end(...casting),
    },
  );
  Hooks.on('deleteCombat', combat => {
    if (combat.id) watcher.leave(combat.id, combat.getFlag(MODULE_ID, 'record')?.runs ?? []);
  });
  let latest: Observed | undefined;
  const noteEvent = recordTurnEvents(
    store,
    () => latest?.turns.events ?? [],
    (combat, report) => {
      recorder.add(combat, report);
    },
  );

  const listeners = new Listeners();
  return system => {
    listeners.stop();
    latest = system;
    watcher.refresh();
    ({ castings } = system);
    // Something can still be on its way when it is stopped.
    const isCurrent = (): boolean => latest === system;
    const { listen } = listeners;
    const sink: Sink = {
      report: (report, place) => {
        if (!isCurrent()) return;
        if (place) channel.send(place, report);
        else if (game.combat?.started && game.combat.id) channel.send(game.combat.id, report);
      },
      recorded: () => [game.combat?.id ?? '', OUTSIDE].flatMap(place => store.read(place)?.uses ?? []),
    };
    for (const source of system.sources) source.start(sink, listen);
    const named = blocksOf(system.editions).flatMap(({ vocabulary }) => vocabulary.events);
    startCatalogue(
      [createFoundryEvents(named), ...system.events],
      observation => {
        if (!isCurrent()) return;
        log.debug(observation.event, observation);
        watcher.hear(observation);
        noteEvent(observation);
        comparisons.hear(observation);
      },
      listen,
      named,
    );
    system.start?.(listen);
  };
}
