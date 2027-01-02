import type { Vocabulary } from '@mondarth/visualizer-api';

const known = new Map<string, Vocabulary>();

/**
 * Make a vocabulary known.
 * @param vocabulary - The vocabulary. It replaces one with the same ID
 * @throws {Error} If it contradicts itself
 */
export function registerVocabulary(vocabulary: Vocabulary): void {
  const problems = checkVocabulary(vocabulary);
  if (problems.length > 0) throw new Error(`Vocabulary ${vocabulary.id}: ${problems.join('; ')}`);
  known.set(vocabulary.id, vocabulary);
}

/**
 * Forget a vocabulary.
 * @param id - Its ID
 */
export function forgetVocabulary(id: string): void {
  known.delete(id);
}

/**
 * Find a vocabulary.
 * @param id - Its ID, which definitions name as their `ruleset`
 * @returns The vocabulary, or `undefined` if there is none
 */
export const vocabularyOf = (id: string | undefined): Vocabulary | undefined => known.get(id ?? '');

/**
 * Check a vocabulary for names that are used twice or lead nowhere.
 * @param vocabulary - The vocabulary
 * @returns A description of each problem, empty if there are none
 */
export function checkVocabulary(vocabulary: Vocabulary): string[] {
  const {
    budgets,
    activations,
    resources,
    events,
    properties,
    rolls,
    values = [],
    questions = [],
    outside,
  } = vocabulary;
  const tables = {
    budgets: [...budgets, ...resources],
    activations,
    events,
    statuses: events.flatMap(({ status }) => (status === undefined ? [] : { id: status })),
    properties,
    rolls,
    values,
    questions,
    categories: outside?.categories ?? [],
  };
  const twice = Object.entries(tables).flatMap(([table, entries]) => {
    const ids = entries.map(({ id }) => id);
    return [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))].map(id => `${id} is twice in ${table}`);
  });
  const unpaid = activations.flatMap(({ id, pays, paysElsewhere, paysEachTurn }) =>
    [pays, paysElsewhere, paysEachTurn].flatMap(budget =>
      budget === undefined || budgets.some(entry => entry.id === budget)
        ? []
        : [`${id} pays with unknown budget ${budget}`],
    ),
  );
  const limit = outside?.budget;
  const unlimited =
    limit === undefined || budgets.some(({ id }) => id === limit)
      ? []
      : [`outside combat limits unknown budget ${limit}`];
  return [...twice, ...unpaid, ...unlimited];
}
