import { createSubscriber } from 'svelte/reactivity';

import type { Case, Comparison, DescribedFinding, Finding, Words } from '@module/api/comparison';
import type { Observation } from '@module/model/runtime';

/**
 * What the game system compares, for whoever may see it. It can tell of hidden rolls and of an enemy's defences, so that is a GM only.
 */
export class Comparisons {
  readonly #read: () => Comparison | undefined;
  readonly #listeners = new Set<() => void>();
  #known: Comparison | undefined;
  #unwatch: (() => void) | undefined;
  readonly #subscribe = createSubscriber(update => {
    this.#listeners.add(update);
    return () => this.#listeners.delete(update);
  });

  /**
   * Create it.
   * @param read - Finds what compares for the game system, if anything does
   */
  constructor(read: () => Comparison | undefined) {
    this.#read = read;
  }

  /**
   * Tell whether anything is compared for this user.
   * @returns Whether it is
   */
  get active(): boolean {
    return this.#comparison !== undefined;
  }

  /**
   * Find the modules that have a part in it.
   * @returns Their IDs
   */
  get modules(): readonly string[] {
    return this.#comparison?.modules ?? [];
  }

  /**
   * Take in something that happened.
   * @param observation - What happened
   */
  hear(observation: Observation): void {
    this.#comparison?.hear(observation);
  }

  /**
   * Find what came of a use. Whatever does so in a Svelte component or effect is told when it changes.
   * @param card - The ID of its chat card
   * @returns What was found. Nothing for a player
   */
  of(card: string): Finding[] {
    this.#subscribe();
    return this.#comparison?.of(card) ?? [];
  }

  /**
   * Find all that differs from what was expected. Whatever does so in a Svelte component or effect is told when it changes.
   * @returns The cases, the most recent first. None for a player
   */
  differing(): Case[] {
    this.#subscribe();
    return this.#comparison?.differing() ?? [];
  }

  /**
   * Put a finding into words.
   * @param finding - What was found
   * @param words - Finds the words
   * @returns The words
   */
  describe(finding: Finding, words: Words): DescribedFinding {
    return this.#comparison?.describe(finding, words) ?? { label: words.nameOf(finding.target), value: finding.result };
  }

  /**
   * Find whom a finding names.
   * @param finding - What was found
   * @returns The UUIDs of the actors
   */
  actorsIn(finding: Finding): string[] {
    return this.#comparison?.actorsIn(finding) ?? [finding.target];
  }

  get #comparison(): Comparison | undefined {
    if (!game.user?.isGM) return undefined;
    const comparison = this.#read();
    if (comparison !== this.#known) {
      this.#unwatch?.();
      this.#known = comparison;
      this.#unwatch = comparison?.watch(() => {
        for (const listener of this.#listeners) listener();
      });
    }
    return comparison;
  }
}
