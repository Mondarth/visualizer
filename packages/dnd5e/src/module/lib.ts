import { createLogger } from '@mondarth/visualizer-api';

/** The module's ID, which its settings, flags and texts are under. A unit test makes sure that the manifest has the same. */
export const MODULE_ID = 'mondarth-visualizer-dnd5e';

/** The prefix of the localization keys. */
export const LANG = MODULE_ID.toUpperCase() as Uppercase<typeof MODULE_ID>;

/** Writes to the console. */
export const log = createLogger(MODULE_ID);

/**
 * Remember what is worked out from an object, such as from the rules in force, for as long as that is the same one.
 * @param make - Works it out
 * @returns What gives the result
 */
export function remembering<Source extends object, T>(make: (source: Source) => T): (source: Source) => T {
  const made = new WeakMap<Source, { result: T }>();
  return source => {
    const known = made.get(source) ?? { result: make(source) };
    made.set(source, known);
    return known.result;
  };
}
