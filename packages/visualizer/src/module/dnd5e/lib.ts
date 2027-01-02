import { createLogger } from '@mondarth/visualizer-api';

/** The ID that settings, flags and texts are under. It is Visualizer's, until this is a module of its own. */
export const MODULE_ID = 'mondarth-visualizer';

/** The prefix of the localization keys. */
export const LANG = MODULE_ID.toUpperCase() as Uppercase<typeof MODULE_ID>;

/** Writes to the console. */
export const log = createLogger(MODULE_ID);

/**
 * Put off working something out until it is asked for, and then do it once. Visualizer's functions cannot be used any sooner.
 * @param make - Works it out
 * @returns What gives the result
 */
export function once<T>(make: () => T): () => T {
  let made: { result: T } | undefined;
  return () => (made ??= { result: make() }).result;
}
