/**
 * Name a document, going by the token for an actor that has one of its own.
 * @param uuid - The UUID of the document
 * @returns Its name, or nothing if it is not there
 */
export function nameOfDocument(uuid: string): string {
  const document = fromUuidSync(uuid) as { name?: string; token?: { name?: string } | null } | null;
  return document?.token?.name ?? document?.name ?? '';
}
