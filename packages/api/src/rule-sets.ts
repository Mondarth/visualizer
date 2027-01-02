import type { Blocks } from './blocks';
import type { MachineDefinition, Provenance, Transition } from './definition';
import { generalEvents } from './general-events';
import type { Vocabulary } from './vocabulary';

/*
 * Changes come in sets that a GM turns on and off as a whole. A set holds only what differs from the charts, rules, formulas
 * and vocabulary of the game system. It is plain data, whoever made it.
 *
 * The game system is described by such sets too, one for each edition. They have nothing below them, so all that they do is add.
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
    'capabilities',
    'categories',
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
  /** Why it is so, for whoever reads or edits it. */
  note?: string;
}

/** Changes that belong together: what all kinds of sets have. */
export interface ChangeSet {
  id: string;
  /** What it is called. Text, or a localization key. */
  label: string;
  /** What it does, for a person. Text, or a localization key. */
  hint: string;
  /** The ID of Foundry's package for the game system that it is for. It cannot be used with another. */
  system: string;
  /** What it came with, such as the ID of a module. */
  source: string;
  changes: readonly Change[];
}

/** Changes to a game system. */
export interface RuleSet extends ChangeSet {
  /** Whether it changes how the game is played, or corrects how the game system is described. */
  kind: 'homebrew' | 'correction';
}

/** One edition of a game system. Charts name its ID as their `ruleset`. */
export interface EditionSet extends ChangeSet {
  kind: 'system';
  /** Counts up with each release that changes something in it, from 1. */
  version: number;
  /** The ID of the edition whose vocabulary it has as well. That has to come before it. */
  vocabularyOf?: string;
}

/**
 * The IDs, by table, of what the code of a game system's module relies on. None of it can be missing from an edition, and no change
 * set can take any of it away.
 */
export type Needs = Partial<Record<(typeof TABLES)[Exclude<keyof typeof TABLES, 'charts'>][number], readonly string[]>>;

interface Entry {
  id: string;
}

const from = (set: RuleSet): { provenance: Provenance } => ({ provenance: { origin: 'set', ref: set.label } });

const entriesOf = (blocks: Blocks, block: 'vocabulary' | 'formulas' | 'rules', table: string): readonly Entry[] =>
  (block === 'vocabulary' ? blocks.vocabulary[table as (typeof TABLES)['vocabulary'][number]] : blocks[block]) ?? [];

/**
 * Put a table in the place of another.
 * @param blocks - The blocks
 * @param block - The building block that it belongs to
 * @param table - Its name
 * @param entries - What it has now
 * @returns The blocks with that
 */
const withTable = (
  blocks: Blocks,
  block: 'vocabulary' | 'formulas' | 'rules',
  table: string,
  entries: readonly Entry[],
): Blocks =>
  block === 'vocabulary'
    ? { ...blocks, vocabulary: { ...blocks.vocabulary, [table]: entries } }
    : { ...blocks, [block]: entries };

/**
 * Make the blocks of one edition.
 * @param set - What describes it
 * @param former - The editions before it
 * @returns Its blocks
 * @throws {Error} If it does anything but add, adds something twice, or refers to an edition that does not come before it
 */
function blocksOfEdition(set: EditionSet, former: readonly Blocks[]): Blocks {
  const { id: edition, vocabularyOf, version, changes } = set;
  const shared = former.find(({ vocabulary }) => vocabulary.id === vocabularyOf)?.vocabulary;
  if (vocabularyOf !== undefined && !shared) throw new Error(`${edition} needs ${vocabularyOf} before it`);
  if (!Number.isInteger(version) || version < 1) throw new Error(`${edition} has no version`);
  const empty = { budgets: [], activations: [], resources: [], events: generalEvents, properties: [], rolls: [] };
  let blocks: Blocks = { vocabulary: { ...(shared ?? empty), id: edition } };
  for (const { block, table, id, do: how, value } of changes) {
    if (block === 'charts' || !(TABLES[block] as readonly string[]).includes(table)) {
      throw new Error(`${edition}: ${block} has no ${table} for an edition`);
    }
    const entries = entriesOf(blocks, block, table);
    if (how !== 'add') throw new Error(`${edition} has nothing below it that it could ${how}, such as ${id}`);
    if (entries.some(entry => entry.id === id)) throw new Error(`${edition}: ${id} is twice in ${table}`);
    blocks = withTable(blocks, block, table, [...entries, { id, ...value }]);
  }
  return blocks;
}

/**
 * Make the blocks of a game system from the sets that describe it. What can happen in any game is part of all of them.
 * @param editions - The sets, one for each edition
 * @returns The blocks, in the same order
 * @throws {Error} If something is wrong with a set
 */
export const blocksOf = (editions: readonly EditionSet[]): Blocks[] =>
  editions.reduce<Blocks[]>((former, set) => [...former, blocksOfEdition(set, former)], []);

/**
 * Find what the code of a game system's module relies on, and is not there.
 * @param blocks - The blocks, for each edition of the game
 * @param needs - What it relies on
 * @returns A description of each, empty if nothing is missing
 */
export const missingFrom = (blocks: readonly Blocks[], needs: Needs): string[] =>
  blocks.flatMap(one =>
    Object.entries(needs).flatMap(([table, ids]) => {
      const block = table === 'formulas' || table === 'rules' ? table : 'vocabulary';
      const there = new Set(entriesOf(one, block, table).map(({ id }) => id));
      return ids.filter(id => !there.has(id)).map(id => `${one.vocabulary.id} lacks ${id} in ${table}`);
    }),
  );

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
    if (change.do === 'change' && !current.some(one => entriesOf(one, block, table).some(entry => entry.id === id))) {
      throw new Error(`${table} has no ${id} to change`);
    }
    return current.map(one =>
      withTable(
        one,
        block,
        table,
        changed(entriesOf(one, block, table), change, block === 'vocabulary' ? {} : from(set)),
      ),
    );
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
