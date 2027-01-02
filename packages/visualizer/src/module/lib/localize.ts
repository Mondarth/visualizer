import { MODULE_ID } from './constants';

/** Turns a localization key, and any data for its placeholders, into text. Text that is not a key is left as it is. */
export type Localize = (key: string, data?: Record<string, string>) => string;

/** The prefix of the module's own localization keys. */
export const LANG = MODULE_ID.toUpperCase() as Uppercase<typeof MODULE_ID>;

/**
 * Localize with Foundry's current language.
 * @param key - A localization key, or text
 * @param data - Values for the placeholders
 * @returns The text
 */
export const localize: Localize = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

/**
 * List words as a sentence of Foundry's current language does.
 * @param words - The words
 * @param type - `conjunction` for "and", `disjunction` for "or"
 * @returns The list
 */
export const listed = (words: readonly string[], type: 'conjunction' | 'disjunction'): string =>
  new Intl.ListFormat(game.i18n.lang, { type }).format(words);
