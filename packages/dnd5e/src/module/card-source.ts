import type { OutsideTraits, RecordedUse, Sink, Source, Turn } from '@mondarth/visualizer-api';
import { budgetIn, NO_TURN, OUTSIDE, sameTurn } from '@mondarth/visualizer-api';
import { ownRuling, rulesOf } from '@dnd5e/visualizer';
import { grantOptions } from '@dnd5e/grants';
import type { Category } from '@dnd5e/definitions/needs-5e';
import { budgetEachTurn, budgetFor, dnd5e2024 } from '@dnd5e/definitions/vocabulary-5e';
import type { CardContext, CardRefiner } from './card-reading';
import { readCard } from './card-reading';
import type { Dnd5eActor, Dnd5eMessage } from './types';
import { featuresOf } from './types';

/** Changes come in bursts, several for each use. */
const SETTLE = 50;

/** How far back to look for what was rolled from a card. */
const RECENT = 200;

interface TrackedCard {
  /** As in the record. */
  combatant: string;
  turn: Turn;
  /** What was last reported of it. */
  reported?: string;
}

/**
 * Find the record that something belongs in.
 * @param of - What was done
 * @param of.turn - The turn it was done in
 * @returns The record of what is done outside combat, or `undefined` for that of the current combat
 */
const placeOf = ({ turn }: { turn: Turn }): typeof OUTSIDE | undefined =>
  sameTurn(turn, NO_TURN) ? OUTSIDE : undefined;

/**
 * Tell whether something takes one of the budget that the GM can limit.
 * @param activation - What it takes to use it
 * @returns Whether it does, at once or on every turn that it lasts
 */
const isLimited = (activation: string | null): boolean =>
  [budgetFor(activation), budgetEachTurn(activation)].some(
    paid => paid !== undefined && budgetIn(dnd5e2024, paid)?.limitedOutside,
  );

/**
 * Find what the GM's rules for outside combat need to know about a use.
 * @param message - The card, or an attack rolled from it
 * @param actor - The actor whose card it is
 * @param activation - What it takes to use it
 * @returns What they need
 */
function traitsOf(message: Dnd5eMessage, actor: Dnd5eActor, activation: string | null): OutsideTraits {
  const type = message.system.item?.type ?? '';
  const isAttack = type === 'weapon' || message.system.activity?.type === 'attack';
  const ruling = ownRuling(message.getAssociatedItem());
  const features = featuresOf(actor);
  const attackAction = grantOptions(rulesOf('2024'), features).find(
    ({ grant, modifier }) => grant.id === 'attack-action' && !modifier,
  );
  const category: Category | undefined = type === 'spell' ? 'spell' : isAttack ? 'attack' : undefined;
  return {
    type,
    ...(category && { category }),
    ...(isLimited(activation) && { limited: true }),
    ...(ruling && { ruling }),
    attacks: attackAction?.grant.attacks ?? 1,
  };
}

/**
 * Find what was rolled from a card.
 * @param message - The card, or an attack rolled from it: then only what was rolled after that attack counts
 * @param recent - The recent messages
 * @returns The messages, oldest first
 */
function followsOf(message: Dnd5eMessage, recent: readonly Dnd5eMessage[]): Dnd5eMessage[] {
  const cards = [message.id, ...(message.type === 'attack' ? [message.system.origin?.id] : [])];
  const later = recent.slice(recent.findIndex(({ id }) => id === message.id) + 1);
  return later.filter(({ system }) => system.origin && cards.includes(system.origin.id));
}

/**
 * Create the source that reads dnd5e's chat cards. Each client reports the cards it made, and looks at them again as
 * anything changes, since a card fills up as its activity goes on.
 * @param refiners - What adds the knowledge of optional modules
 * @returns The source
 */
export function createCardSource(refiners: readonly CardRefiner[]): Source {
  const id = 'dnd5e';
  const tracked = new Map<string, TrackedCard>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const examine = (sink: Sink): void => {
    const recent = (game.messages?.contents ?? []).slice(-RECENT) as unknown as Dnd5eMessage[];
    for (const [card, state] of tracked) {
      const message = game.messages?.get(card) as unknown as Dnd5eMessage | undefined;
      const place = placeOf(state);
      const actor = (place
        ? fromUuidSync(state.combatant)
        : game.combat?.combatants.find(({ id: known }) => known === state.combatant)?.actor) as unknown as
        Dnd5eActor | null | undefined;
      if (!message || !actor) continue;

      const context: CardContext = {
        follows: followsOf(message, recent),
        actor,
        findActor: uuid => (fromUuidSync(uuid) as unknown as Dnd5eActor | null) ?? undefined,
      };
      const plain = readCard(message, context);
      if (!plain) {
        if (state.reported !== undefined) sink.report({ type: 'retract', id: card }, place);
        delete state.reported;
        continue;
      }
      const reading = refiners.reduce((refined, refiner) => refiner.refine(refined, message, context), plain);
      const use: RecordedUse = {
        ...reading,
        source: id,
        combatant: state.combatant,
        turn: state.turn,
        ...(place && { outside: traitsOf(message, actor, reading.activation) }),
      };
      const reported = JSON.stringify(use);
      if (reported === state.reported) continue;
      state.reported = reported;
      sink.report({ type: 'use', use }, place);
      // Outside combat only the latest of each actor counts, so nothing about an earlier one is news any more.
      if (!place) continue;
      for (const [earlier, { combatant, turn, reported: known }] of tracked) {
        if (earlier === card) break;
        if (known !== undefined && combatant === state.combatant && placeOf({ turn })) tracked.delete(earlier);
      }
    }
  };

  const track = (message: Dnd5eMessage): void => {
    const { combat } = game;
    const { actor, token } = message.speaker;
    const combatant = combat?.combatants.find(({ actorId, tokenId }) =>
      token ? tokenId === token : actorId === actor,
    );
    if (!combat?.started || !combatant?.id || !combat.combatant?.id) {
      const uuid = message.getAssociatedActor()?.uuid;
      if (uuid) tracked.set(message.id, { combatant: uuid, turn: NO_TURN });
      return;
    }
    // Nobody can still act on what was used before the last round.
    for (const [card, state] of tracked) {
      if (!placeOf(state) && state.turn.round < combat.round - 1) tracked.delete(card);
    }
    const turn = { round: combat.round, combatant: combat.combatant.id };
    tracked.set(message.id, { combatant: combatant.id, turn });
  };

  return {
    id,
    start: (sink, listen) => {
      const examineSoon = (): void => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          examine(sink);
        }, SETTLE);
      };

      for (const use of sink.recorded()) {
        if (use.source === id && game.messages?.some(message => message.id === use.id && message.isAuthor)) {
          tracked.set(use.id, { combatant: use.combatant, turn: use.turn, reported: JSON.stringify(use) });
        }
      }

      listen('createChatMessage', (message, _options, userId) => {
        if (userId === game.userId) track(message as unknown as Dnd5eMessage);
        examineSoon();
      });
      listen('deleteChatMessage', (message, _options, userId) => {
        const card = message.id ?? '';
        tracked.delete(card);
        // Whoever deletes it is there to say so. Its author may not be.
        const known = userId === game.userId && sink.recorded().find(use => use.id === card);
        if (known) sink.report({ type: 'retract', id: card }, placeOf(known));
      });
      listen('updateChatMessage', examineSoon);
      listen('createActiveEffect', examineSoon);
      listen('deleteActiveEffect', examineSoon);
      listen('updateActor', examineSoon);
    },
  };
}
