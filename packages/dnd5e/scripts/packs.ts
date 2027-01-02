import { createHash } from 'node:crypto';

/** What is needed here of a set. The rest of it is kept as it is. */
export interface PackedSet {
  id: string;
  label: string;
  kind: string;
  source: string;
}

/** A journal as Foundry keeps it in a compendium, with where it goes in the database. */
export interface Journal<Kept> {
  _id: string;
  _key: string;
  name: string;
  pages: { _id: string; _key: string; name: string; type: string; title: object; system: Kept }[];
}

/**
 * Make an ID that is the same in every build, so that Foundry still finds the original of a copy after an update.
 * @param name - What it is for
 * @returns The ID, in the form that Foundry wants
 */
const idOf = (name: string): string => createHash('sha256').update(name).digest('hex').slice(0, 16);

/**
 * Put a set into a journal of its own.
 * @param set - The set
 * @param set.label - The localization key of its name. Foundry does not translate the names of documents
 * @param nameOf - Finds a name by its key
 * @returns The journal, with one page
 */
export function journalOf<Kept extends PackedSet>(
  { label, ...system }: Kept,
  nameOf: (key: string) => string,
): Journal<Omit<Kept, 'label'>> {
  const journal = idOf(`${system.source}.${system.id}`);
  const page = idOf(`${system.source}.${system.id}.page`);
  const name = nameOf(label);
  return {
    _id: journal,
    _key: `!journal!${journal}`,
    name,
    pages: [
      {
        _id: page,
        _key: `!journal.pages!${journal}.${page}`,
        name,
        type: 'mondarth-visualizer.set',
        // The journal has the same name.
        title: { show: false, level: 1 },
        system,
      },
    ],
  };
}

/**
 * Find the compendium that a set belongs in.
 * @param set - The set
 * @param set.kind - Its kind
 * @returns The name of the compendium in the manifest
 */
export const packOf = ({ kind }: Pick<PackedSet, 'kind'>): 'game-system' | 'homebrew-examples' =>
  kind === 'system' ? 'game-system' : 'homebrew-examples';
