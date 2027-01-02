import { MODULE_ID } from './constants';

/** The prefix of the module's own localization keys. */
export const LANG = MODULE_ID.toUpperCase() as Uppercase<typeof MODULE_ID>;

/**
 * List words as a sentence of Foundry's current language does.
 * @param words - The words
 * @param type - `conjunction` for "and", `disjunction` for "or"
 * @returns The list
 */
export const listed = (words: readonly string[], type: 'conjunction' | 'disjunction'): string =>
  new Intl.ListFormat(game.i18n.lang, { type }).format(words);
