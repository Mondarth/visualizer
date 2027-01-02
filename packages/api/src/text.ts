/** Turns a localization key, and any data for its placeholders, into text. Text that is not a key is left as it is. */
export type Localize = (key: string, data?: Record<string, string>) => string;

/**
 * Localize with Foundry's current language.
 * @param key - A localization key, or text
 * @param data - Values for the placeholders
 * @returns The text
 */
export const localize: Localize = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

/**
 * Name a document, going by the token for an actor that has one of its own.
 * @param uuid - The UUID of the document
 * @returns Its name, or nothing if it is not there
 */
export function nameOfDocument(uuid: string): string {
  const document = fromUuidSync(uuid) as { name?: string; token?: { name?: string } | null } | null;
  return document?.token?.name ?? document?.name ?? '';
}
