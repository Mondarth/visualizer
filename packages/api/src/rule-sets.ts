import type { Blocks } from './blocks';
import type { MachineDefinition, Provenance, Transition } from './definition';
import type { Vocabulary } from './vocabulary';

/*
 * Changes come in sets that a GM turns on and off as a whole. A set holds only what differs from the charts, rules, formulas
 * and vocabulary of the game system. It is plain data, whoever made it.
 */

/** What can be changed, by the building block that it belongs to. */
const TABLES = {
  vocabulary: [
    'budgets',
    'activations',
    'resources',
    'events',
    'properties',
    'rolls',
    'values',
    'paths',
    'questions',
  ] as const satisfies readonly (keyof Vocabulary)[],
  formulas: ['formulas'],
  rules: ['rules'],
  charts: ['transitions'],
} as const;

/** One thing that a set changes, in whichever building block it is. */
export interface Change {
  block: 'vocabulary' | 'formulas' | 'rules' | 'charts';
  /** The table in it, such as `budgets`, `rules` or `transitions`. */
  table: string;
  /** The ID of the chart, for a part of one. */
  chart?: string;
  /** The ID of the entry. */
  id: string;
  /** Add an entry, change some fields of one, or take one away. */
  do: 'add' | 'change' | 'remove';
  /** The entry without its ID, or the fields that change. */
  value?: object;
  /** What those fields were when the change was made. */
  was?: object;
}

/** Changes to the game system that belong together. */
export interface RuleSet {
  id: string;
  /** What it is called. Text, or a localization key. */
  label: string;
  /** What it does, for a person. Text, or a localization key. */
  hint: string;
  /** Whether it changes how the game is played, or corrects how this module describes it. */
  kind: 'homebrew' | 'correction';
  /** The ID of the game system that it changes. It cannot be used with another. */
  system: string;
  /** What it came with, such as the ID of a module. */
  source: string;
  changes: readonly Change[];
}

interface Entry {
  id: string;
}

const from = (set: RuleSet): { provenance: Provenance } => ({ provenance: { origin: 'set', ref: set.label } });

/**
 * Change an entry of a table.
 * @param entries - The table
 * @param change - What changes
 * @param more - What the entry has besides, such as where it comes from
 * @returns The table with that. It is the same if it has nothing to change or take away
 */
function changed(entries: readonly Entry[], change: Change, more: object = {}): readonly Entry[] {
  const { id, do: how, value } = change;
  const known = entries.find(entry => entry.id === id);
  if (how === 'remove') return known ? entries.filter(entry => entry !== known) : entries;
  if (how === 'change' && !known) return entries;
  const result = { ...(how === 'change' && known), ...value, ...more, id };
  return known ? entries.map(other => (other === known ? result : other)) : [...entries, result];
}

/**
 * Apply a change set to the blocks of a game system. What it changes in charts is left to `chartUnder`.
 * @param blocks - The blocks, for each edition of the game
 * @param set - The set. What it adds is added to every edition, and what it changes is changed in those that have it
 * @returns The blocks with that
 * @throws {Error} If it changes something that none of them has
 */
export function blocksUnder(blocks: readonly Blocks[], set: RuleSet): readonly Blocks[] {
  return set.changes.reduce((current, change) => {
    const { block, table, id } = change;
    const tables: readonly string[] = TABLES[block];
    if (!tables.includes(table)) throw new Error(`${block} has no ${table}`);
    if (block === 'charts') return current;
    const entriesOf = (one: Blocks): readonly Entry[] =>
      (block === 'vocabulary' ? one.vocabulary[table as (typeof TABLES)['vocabulary'][number]] : one[block]) ?? [];
    if (change.do === 'change' && !current.some(one => entriesOf(one).some(entry => entry.id === id))) {
      throw new Error(`${table} has no ${id} to change`);
    }
    return current.map((one): Blocks => {
      if (block !== 'vocabulary') return { ...one, [block]: changed(entriesOf(one), change, from(set)) };
      return { ...one, vocabulary: { ...one.vocabulary, [table]: changed(entriesOf(one), change) } };
    });
  }, blocks);
}

/**
 * Apply change sets to a chart.
 * @param machine - The chart
 * @param sets - The sets that are on. The first that changes something decides it
 * @returns The chart with what they change, without transitions between states that it does not have
 */
export function chartUnder(machine: MachineDefinition, sets: readonly RuleSet[]): MachineDefinition {
  let transitions: readonly Entry[] = machine.transitions;
  // The first comes last, so that it decides.
  for (const set of sets.toReversed()) {
    for (const change of set.changes) {
      if (change.block === 'charts' && change.chart === machine.id) {
        transitions = changed(transitions, change, from(set));
      }
    }
  }
  if (transitions === machine.transitions) return machine;
  const states = new Set(machine.nodes.map(({ id }) => id));
  const fitting = (transitions as readonly Transition[]).filter(
    ({ from: start, to }) => states.has(start) && states.has(to),
  );
  return { ...machine, transitions: fitting };
}

/**
 * Find the change set that decides something.
 * @param sets - The sets that are on, the one that decides first
 * @param table - The table that it is in
 * @param id - The ID of the entry
 * @param field - The field of it
 * @returns The set, or `undefined` if it is as the game system has it
 */
export const decidedBy = (sets: readonly RuleSet[], table: string, id: string, field: string): RuleSet | undefined =>
  sets.find(({ changes }) =>
    changes.some(
      change => change.table === table && change.id === id && (change.do !== 'change' || field in (change.value ?? {})),
    ),
  );
