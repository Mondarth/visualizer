import type { Source } from '@module/live/ports';
import type { Budget } from '@module/model/definitions/vocabulary-5e';

/** What midi-qol records of an actor's turn, as far as its settings have it do so. Read from its 14.7 source. */
interface MidiActions {
  action?: boolean;
  bonusActionsUsed?: number;
  reactionsUsed?: number;
}

/** Reports what midi-qol itself counts as spent. */
export const midiSpendingSource: Source = {
  id: 'midi-qol',
  isAvailable: () => game.modules.get('midi-qol')?.active ?? false,
  start: sink => {
    Hooks.on('updateActor', (actor, _changes, _options, userId) => {
      if (userId !== game.userId || !game.combat?.started) return;
      const flags = actor.flags as { 'midi-qol'?: { actions?: MidiActions } };
      const actions = flags['midi-qol']?.actions;
      if (!actions) return;
      const budgets: Record<Budget, number> = {
        action: actions.action ? 1 : 0,
        bonusAction: actions.bonusActionsUsed ?? 0,
        reaction: actions.reactionsUsed ?? 0,
      };
      for (const { id, actor: own } of game.combat.combatants) {
        if (id && own?.uuid === actor.uuid) {
          sink.report({ type: 'spending', spending: { source: 'midi-qol', combatant: id, budgets } });
        }
      }
    });
  },
};
