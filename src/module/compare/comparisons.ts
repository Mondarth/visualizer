import { createSubscriber } from 'svelte/reactivity';

import { log } from '@module/lib/logger';
import type { Observation } from '@module/model/runtime';
import type { Finding, Judgement } from './compare';
import { compare } from './compare';
import type { Evidence, Notes } from './evidence';
import { gather } from './evidence';

/**
 * Compares the damage that is done with what the rules lead one to expect. It tells of Armor Class and hidden rolls, so it works for a GM
 * only, and nothing of it leaves the GM's client.
 */
export class Comparisons {
  readonly #notes: Notes;
  readonly #judge: (card: string) => Judgement | undefined;
  #evidence: readonly Evidence[] = [];
  /** By card. Kept, as the card can be deleted. */
  readonly #judgements = new Map<string, Judgement>();
  readonly #listeners = new Set<() => void>();
  readonly #subscribe = createSubscriber(update => {
    this.#listeners.add(update);
    return () => this.#listeners.delete(update);
  });

  /**
   * Create the comparisons.
   * @param notes - Reads how things are at the moment
   * @param judge - Reads what a module that automates play decided about a card
   */
  constructor(notes: Notes, judge: (card: string) => Judgement | undefined) {
    this.#notes = notes;
    this.#judge = judge;
  }

  /** Begin to notice what is decided about a card later. To be called once, when the game is ready. */
  start(): void {
    Hooks.on('updateChatMessage', ({ id }) => {
      if (id && this.#evidence.some(({ card }) => card === id)) this.#review(id);
    });
  }

  /**
   * Take in something that happened.
   * @param observation - What happened
   */
  hear(observation: Observation): void {
    if (!game.user?.isGM) return;
    const gathered = gather(this.#evidence, observation, this.#notes);
    if (gathered === this.#evidence) return;
    this.#evidence = gathered;
    for (const card of this.#judgements.keys()) {
      if (!gathered.some(known => known.card === card)) this.#judgements.delete(card);
    }
    this.#review(observation.card ?? '');
  }

  /**
   * Compare what came of a card. Whatever does so in a Svelte component or effect is told when it changes.
   * @param card - The ID of the card
   * @returns What was found, for the latest attack made from it. Nothing for a player
   */
  of(card: string): Finding[] {
    this.#subscribe();
    const evidence = game.user?.isGM ? this.#evidence.findLast(known => known.card === card) : undefined;
    return evidence ? compare(evidence, this.#judgements.get(card)) : [];
  }

  #review(card: string): void {
    const judgement = this.#judge(card);
    if (judgement) this.#judgements.set(card, judgement);
    log.debug('compared', this.of(card));
    for (const listener of this.#listeners) listener();
  }
}
