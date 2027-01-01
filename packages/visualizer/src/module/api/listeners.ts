/** Listens to one of Foundry's hooks, until the game system is loaded again. Takes what `Hooks.on` takes. */
export type Listen = <K extends Hooks.HookName>(hook: K, heard: Hooks.Function<K>) => void;

/** Listeners that are removed together. */
export class Listeners {
  #off: (() => void)[] = [];

  /**
   * Listen to a hook.
   * @param hook - Its name
   * @param heard - Called with what the hook passes on. What it returns counts, as with `Hooks.on`
   */
  readonly listen: Listen = (hook, heard) => {
    const id = Hooks.on(hook, heard);
    this.#off.push(() => {
      Hooks.off(hook, id);
    });
  };

  /** Stop listening to all of them. */
  stop(): void {
    for (const off of this.#off) off();
    this.#off = [];
  }
}
