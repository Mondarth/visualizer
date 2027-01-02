import type {
  Blocks,
  Case,
  Change,
  Comparison,
  EditionSet,
  Expression,
  Finding,
  GameSystem,
  MachineDefinition,
  Operation,
  Rule,
  TurnReader,
  Vocabulary,
} from '@mondarth/visualizer-api';
import { activeNodes, generalEvents } from '@mondarth/visualizer-api';
import { advance, startRun } from '@module/engine/run';

/*
 * A made-up game, unlike 5e on purpose: three equal actions in a turn, and a growing penalty for each further strike. There is no
 * Bonus Action, save or Concentration. It holds the model, the engine and the display to knowing no particular game.
 */

export const threeActions: Vocabulary = {
  id: 'three-actions',
  budgets: [
    {
      id: 'effort',
      label: 'effort',
      plural: 'Efforts',
      amount: 3,
      counter: 'turn.efforts',
      ownTurnOnly: true,
      limitedOutside: true,
    },
  ],
  activations: [{ id: 'quick', pays: 'effort' }],
  resources: [{ id: 'turn.strikes', label: 'strike' }],
  events: [
    ...generalEvents,
    { id: 'strike', label: 'strike' },
    { id: 'wounded', label: 'wounded', changes: 'system.wounds' },
    { id: 'stunned', label: 'stunned', status: 'dazed' },
  ],
  properties: [{ id: 'landed', label: 'landed', dependsOn: { role: 'target', path: 'system.guard' } }],
  values: [
    { id: 'force', label: 'the force', from: { event: 'force' } },
    { id: 'strikes', label: 'the strikes before', from: { role: 'self', path: 'turn.strikes' } },
    { id: 'guard', label: 'the guard', from: { role: 'target', path: 'system.guard' } },
  ],
  questions: [
    { id: 'strike.penalty', combine: 'sum', otherwise: 0 },
    { id: 'strike.cost', combine: 'mostSpecific', otherwise: 1 },
    { id: 'strike.most', combine: 'highest' },
  ],
  capabilities: [{ id: 'long-arms' }],
  rolls: [{ id: 'clash', label: 'clash', bonus: 'system.skills.{ability}' }],
  paths: [{ id: 'system.wounds', health: true }],
};

const set = (path: string, value: number): Operation => ({
  do: 'change',
  role: 'self',
  path,
  mode: 'override',
  value: { value },
});
const efforts = (is: '=' | '>'): Expression => ({
  op: 'compare',
  left: { role: 'self', path: 'turn.efforts' },
  is,
  right: { value: 0 },
});

const provenance = { origin: 'rules', ref: 'made up' } as const;

/** Its rules, one of which nobody has without a feature. */
export const threeActionRules: readonly Rule[] = [
  {
    id: 'tiring',
    label: 'Tiring',
    about: ['strike'],
    gives: { 'strike.penalty': { formula: '5 * @strikes' }, 'strike.most': { value: 3 } },
    provenance,
  },
  {
    id: 'guarded',
    label: 'Guarded',
    about: ['strike'],
    when: { op: 'compare', left: { event: 'landed' }, is: '=', right: { value: false } },
    gives: { 'strike.penalty': { value: 2 } },
    provenance,
  },
  {
    id: 'sweep',
    label: 'Sweep',
    about: ['strike'],
    scope: { feature: 'sweep' },
    gives: { 'strike.cost': { value: 2 }, 'strike.most': { value: 5 } },
    provenance,
  },
  {
    id: 'long-sweep',
    label: 'Long Sweep',
    about: ['strike'],
    scope: { feature: 'sweep', needs: 'long-arms' },
    gives: { 'strike.cost': { value: 0 } },
    provenance,
  },
];

/**
 * Put blocks into the form that a module describes an edition in.
 * @param blocks - The blocks
 * @param blocks.vocabulary - Their vocabulary
 * @param blocks.rules - Their rules
 * @param more - What differs
 * @returns The set
 */
export function editionOf({ vocabulary, rules = [] }: Blocks, more: Partial<EditionSet> = {}): EditionSet {
  const { id, ...tables } = vocabulary;
  const isGeneral = (entry: string): boolean => generalEvents.some(event => event.id === entry);
  const added = (block: Change['block'], table: string, entries: readonly { id: string }[]): Change[] =>
    entries.flatMap(({ id: entry, ...value }) =>
      isGeneral(entry) ? [] : [{ block, table, id: entry, do: 'add', value }],
    );
  const changes = [
    ...Object.entries(tables).flatMap(([table, entries]) => added('vocabulary', table, entries)),
    ...added('rules', 'rules', rules),
  ];
  const words = { label: id, hint: '', system: 'three-actions', source: 'test' };
  return { id, ...words, kind: 'system', version: 1, changes, ...more };
}

/** Its turn. */
export const threeActionTurn: MachineDefinition = {
  id: 'three-action-turn',
  label: 'Turn',
  kind: 'lifecycle',
  ruleset: 'three-actions',
  roles: ['self', 'target'],
  provenance: { origin: 'rules', ref: 'made up' },
  nodes: [
    { id: 'initial', type: 'initial', label: '' },
    { id: 'waiting', type: 'state', label: 'Waiting' },
    { id: 'acting', type: 'state', label: 'Acting' },
    { id: 'done', type: 'state', label: 'Done' },
  ],
  transitions: [
    { id: 'begin', from: 'initial', to: 'waiting' },
    {
      id: 'start',
      from: 'waiting',
      to: 'acting',
      trigger: { event: 'turn.start', role: 'self' },
      operations: [set('turn.efforts', 3), set('turn.strikes', 0)],
    },
    {
      id: 'strike',
      from: 'acting',
      to: 'acting',
      trigger: { event: 'strike', role: 'self' },
      guard: {
        op: 'all',
        of: [efforts('>'), { op: 'compare', left: { event: 'landed' }, is: '!=', right: { value: 'never' } }],
      },
      operations: [
        { do: 'spend', role: 'self', resource: 'turn.efforts', amount: { value: 1 } },
        // Each strike makes the next one harder.
        { do: 'change', role: 'self', path: 'turn.strikes', mode: 'add', value: { value: 1 } },
        { do: 'roll', role: 'self', roll: 'clash', ability: 'arms' },
      ],
    },
    { id: 'tired', from: 'acting', to: 'done', guard: efforts('=') },
    { id: 'end', from: 'acting', to: 'waiting', trigger: { event: 'turn.end', role: 'self' } },
    { id: 'rest', from: 'done', to: 'waiting', trigger: { event: 'turn.end', role: 'self' } },
  ],
};

/** Follows its turn: every use is a strike, and there is only one chart. */
const threeActionTurns: TurnReader = {
  sections: [{ id: 'whole-turn', label: threeActionTurn.label }],
  charts: [threeActionTurn],
  read: ({ uses, current }) => {
    const surroundings = { definitions: [threeActionTurn] };
    const see = (before: ReturnType<typeof startRun>, event: string): typeof before =>
      advance(
        before,
        { event, subject: 'self', targets: [], certainty: 'inferred', provenance, data: { landed: true } },
        surroundings,
      );
    let run = see(startRun(threeActionTurn.id, { self: ['self'], target: ['target'] }, surroundings), 'turn.start');
    uses.forEach(() => {
      run = see(run, 'strike');
    });
    if (!current) run = see(run, 'turn.end');
    const [instance] = run.instances;
    const last = uses.at(-1);
    return {
      charts: [
        {
          id: 'whole-turn',
          machine: threeActionTurn,
          whole: threeActionTurn,
          active: instance ? activeNodes(instance) : new Map(),
          ownTurn: true,
        },
      ],
      budgets: [
        { id: 'effort', label: 'Efforts', min: uses.length, max: uses.length, of: 3, useless: false, barred: false },
      ],
      missing: [],
      notes: [`The next strike is at −${5 * uses.length}`],
      lists: [],
      ways: new Map(uses.map(({ id }, position) => [id, `strike ${position + 1}`])),
      ...(last && { latest: { use: last, chart: 'whole-turn', hosts: ['acting'], certainty: 'certain' } }),
      inform: () => [{ label: 'Guard', value: '4' }],
    };
  },
};

/**
 * Describe the game as its module would.
 * @param more - What differs
 * @returns The description
 */
export const describeThreeActions = (more: Partial<GameSystem> = {}): GameSystem => ({
  system: 'three-actions',
  editions: [editionOf({ vocabulary: threeActions, rules: threeActionRules })],
  sets: [],
  events: [],
  sources: [],
  documents: {
    asItem: () => undefined,
    itemOf: () => undefined,
    identifierOf: () => '',
    chartsOf: () => Promise.resolve([]),
    machinesOf: () => Promise.resolve([]),
  },
  turns: threeActionTurns,
  uses: {
    concerns: () => true,
    progressOf: () => undefined,
    isReady: () => false,
    standingOf: () => ({ active: new Map() }),
  },
  ...more,
});

/**
 * Create a comparison that finds the same each time.
 * @param findings - What it finds
 * @returns The comparison
 */
export function createComparison(findings: Finding[]): Comparison {
  const listeners = new Set<() => void>();
  const known: Case = { id: 'one', at: '', item: 'Strike', source: '', names: { 'Actor.ogre': 'Ogre' }, findings };
  return {
    hear: () => {
      for (const listener of listeners) listener();
    },
    of: () => findings,
    differing: () => [known],
    watch: changed => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    describe: ({ target }, { nameOf }) => ({ label: nameOf(target), value: 'the strike should have missed' }),
    actorsIn: ({ target }) => [target],
    modules: ['my-automation'],
  };
}
