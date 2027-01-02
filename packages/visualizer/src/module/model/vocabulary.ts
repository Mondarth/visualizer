import type { Basis, Vocabulary } from '@mondarth/visualizer-api';
import { Registry } from './registry';

const known = new Registry<Vocabulary>();

/**
 * Make a vocabulary known.
 * @param vocabulary - The vocabulary. It replaces one with the same ID
 * @param basis - Which change sets it is with
 * @throws {Error} If it contradicts itself
 */
export function registerVocabulary(vocabulary: Vocabulary, basis: Basis = 'inForce'): void {
  const problems = checkVocabulary(vocabulary);
  if (problems.length > 0) throw new Error(`Vocabulary ${vocabulary.id}: ${problems.join('; ')}`);
  known.set(vocabulary.id, vocabulary, basis);
}

/**
 * Forget a vocabulary.
 * @param id - Its ID
 * @param basis - Which change sets it is with
 */
export function forgetVocabulary(id: string, basis: Basis): void {
  known.delete(id, basis);
}

/**
 * Find a vocabulary.
 * @param id - Its ID, which definitions name as their `ruleset`
 * @param basis - Which change sets it is with. Those in force, if left out
 * @returns The vocabulary, or `undefined` if there is none
 */
export const vocabularyOf = (id: string | undefined, basis?: Basis): Vocabulary | undefined => known.get(id, basis);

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
    paths = [],
    capabilities = [],
    categories = [],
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
    paths,
    capabilities,
    categories,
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
  const limited = budgets.filter(({ limitedOutside }) => limitedOutside);
  const healths = paths.filter(({ health }) => health);
  const onlyOne = [
    ...(limited.length > 1 ? ['more than one budget is limited outside combat'] : []),
    ...(healths.length > 1 ? ['damage is taken from more than one path'] : []),
  ];
  return [...twice, ...unpaid, ...onlyOne];
}
