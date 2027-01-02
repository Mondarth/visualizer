import type { Basis, Ruleset } from '@mondarth/visualizer-api';

/** Keeps something of each edition of the game, with and without homebrew. */
export class Registry<Kept> {
  readonly #kept: Record<Basis, Map<Ruleset, Kept>> = { inForce: new Map(), expected: new Map() };

  /**
   * Keep something.
   * @param ruleset - The edition
   * @param kept - What to keep. It replaces what was kept before
   * @param basis - Which change sets it is with
   */
  set(ruleset: Ruleset, kept: Kept, basis: Basis): void {
    this.#kept[basis].set(ruleset, kept);
  }

  /**
   * Forget something.
   * @param ruleset - The edition
   * @param basis - Which change sets it is with
   */
  delete(ruleset: Ruleset, basis: Basis): void {
    this.#kept[basis].delete(ruleset);
  }

  /**
   * Find something.
   * @param ruleset - The edition
   * @param basis - Which change sets it is with. Those in force, if left out
   * @returns What is kept
   */
  get(ruleset: Ruleset | undefined, basis: Basis = 'inForce'): Kept | undefined {
    return this.#kept[basis].get(ruleset ?? '');
  }
}
