import { LANG } from '@dnd5e/lib';
import type {
  LatestUse,
  MachineDefinition,
  RecordedSpending,
  TurnBudget,
  TurnEvent,
  TurnInQuestion,
  TurnReader,
  TurnReading,
} from '@mondarth/visualizer-api';
import { chartUnder, localize } from '@mondarth/visualizer-api';
import { conditionalRegions, reaction2024, reactionChart, turn2024 } from '@dnd5e/definitions/turn-2024';
import type { Budget, DomainEvent } from '@dnd5e/definitions/vocabulary-5e';
import { amountsInForce, dnd5e2024, eachBudget, termsInForce } from '@dnd5e/definitions/vocabulary-5e';
import { rulesOf } from '@dnd5e/visualizer';
import { capabilitiesOf } from './capabilities';
import { castingOf } from './casting';
import { followTurn } from './follow-turn';
import { incapacityOf } from './incapacity';
import { readFact } from './read-fact';
import { multiattackOf } from './read-multiattack';
import type { AttackWay, TurnInput, TurnState } from './turn-state';
import type { Dnd5eActor } from './types';
import { featuresOf } from './types';

const ATTACKING = 'action.attacking';
const BUDGET_LABELS: Record<Budget, string> = {
  action: `${LANG}.Turn.Action`,
  bonusAction: `${LANG}.Turn.BonusAction`,
  reaction: `${LANG}.Turn.Reaction`,
};

// Foundry's types know nothing of what dnd5e adds to its actors.
const own = (actor: Actor.Implementation): Dnd5eActor => actor as unknown as Dnd5eActor;

/**
 * Add up what several sources know to be spent. They count the same things, so the highest applies.
 * @param spending - What each knows
 * @returns The most of each budget
 */
const highest = (spending: readonly RecordedSpending[]): Record<Budget, number> =>
  eachBudget(budget => Math.max(0, ...spending.map(({ budgets }) => budgets[budget] ?? 0)));

/**
 * Find what a way to attack is called.
 * @param id - The ID of its rule, or of what stands for the parts of a Multiattack
 * @returns The localization key
 */
const labelOf = (id: string): string => rulesOf('2024').find(rule => rule.id === id)?.label ?? `${LANG}.Grant.${id}`;

/**
 * Name every way an attack could have been made.
 * @param ways - The ways
 * @returns The description
 */
function describeWays(ways: readonly AttackWay[]): string {
  if (ways.length === 0) return localize(`${LANG}.Live.Unexplained`);
  return ways
    .map(({ grant, modifier, verified }) => {
      const way = [grant, ...(modifier === undefined ? [] : [modifier])].map(id => localize(labelOf(id))).join(' + ');
      return verified ? way : localize(`${LANG}.Live.Unverified`, { way });
    })
    .join(` ${localize(`${LANG}.Live.Or`)} `);
}

/**
 * Say how the budgets of a turn stand.
 * @param state - The state of the turn
 * @returns The budgets
 */
const budgetsOf = (state: TurnState): TurnBudget[] =>
  dnd5e2024.budgets.map(({ id }) => ({
    id,
    label: localize(BUDGET_LABELS[id]),
    ...state.budgets[id],
    useless: id === 'bonusAction' && !state.accessible.has('bonus'),
    barred: state.incapacitated,
  }));

/**
 * Find the parts of a turn that a combatant cannot use.
 * @param accessible - Those that it can
 * @returns The others, with what it lacks for them
 */
const missingFrom = (accessible: ReadonlySet<string>): TurnReading['missing'] =>
  conditionalRegions()
    .filter(({ id }) => !accessible.has(id))
    .map(({ id, label: name, feature, needs }) => {
      const label = localize(name);
      const reason =
        feature === undefined
          ? localize(`${LANG}.Lacks.${needs ?? ''}`)
          : localize(`${LANG}.Lacks.Feature`, { feature: label });
      return { id, label, reason };
    });

/**
 * Say how many attacks are left.
 * @param state - The state of the turn
 * @param state.attacksLeft - The least and most
 * @returns The note, if that is known
 */
function notesOn({ attacksLeft }: TurnState): string[] {
  if (!attacksLeft) return [];
  const { min, max } = attacksLeft;
  return [localize(`${LANG}.Live.AttacksLeft`, { count: min === max ? `${min}` : `${min}–${max}` })];
}

/**
 * List the extra attacks that could be made now, or have been.
 * @param state - The state of the turn
 * @param state.extras - The attacks
 * @returns The list, if there are any
 */
const extrasIn = ({ extras }: TurnState): TurnReading['lists'] =>
  extras.length === 0
    ? []
    : [
        {
          title: localize(`${LANG}.Live.Extras`),
          lines: extras.map(({ grant, state, certainty }) => ({
            label: localize(labelOf(grant)),
            value: localize(`${LANG}.Live.Extra.${state}.${certainty}`),
          })),
        },
      ];

/**
 * Say where the latest use is carried out.
 * @param latest - The use
 * @returns The same. What is held after the turn can outlast the Multiattack it was part of, but not the Attack action around that
 */
const placeOf = (latest: NonNullable<TurnState['latest']>): LatestUse => ({
  use: latest.use,
  chart: latest.machine,
  hosts: latest.host.startsWith('action.multiattack.') ? [latest.host, ATTACKING] : [latest.host],
  certainty: latest.certainty,
});

/**
 * Create what follows the turns of 5e.
 * @returns The reader
 */
export function createTurnReader(): TurnReader {
  /** Where each combatant's turn stands, by its ID, with what that was worked out from. */
  const states = new Map<string, { from: string; state: TurnState }>();
  const machines = new Map<string, MachineDefinition>();

  /**
   * Find where a combatant's turn stands. Most of what happens concerns one of them, so the others are not worked out again.
   * @param id - The ID of the combatant
   * @param input - What is known of its turn
   * @returns The state of its turn
   */
  const follow = (id: string, input: TurnInput): TurnState => {
    const from = JSON.stringify(input, (_key, value: unknown) =>
      value instanceof Set ? [...(value as Set<unknown>)] : value,
    );
    const known = states.get(id);
    if (known?.from === from) return known.state;
    const state = followTurn(input);
    states.set(id, { from, state });
    return state;
  };

  /**
   * Find the machine made before that is the same as another, so that a diagram is not drawn anew for nothing.
   * @param machine - The machine
   * @returns The one made first
   */
  const remember = (machine: MachineDefinition): MachineDefinition => {
    const key = JSON.stringify(machine);
    const known = machines.get(key) ?? machine;
    machines.set(key, known);
    return known;
  };

  let basis: { rules: unknown; terms: unknown; whole: MachineDefinition } | undefined;
  /**
   * Forget what was worked out with other rules than those in force now.
   * @returns The chart of a turn by these, for whoever has nothing special
   */
  const forgetOutdated = (): MachineDefinition => {
    const [rules, terms] = [rulesOf('2024'), termsInForce()];
    if (basis?.rules !== rules || basis.terms !== terms) {
      states.clear();
      basis = { rules, terms, whole: turn2024() };
    }
    return basis.whole;
  };

  const read = (turn: TurnInQuestion): TurnReading => {
    const { id, uses, events, spending, continued, current, now, sets } = turn;
    const actor = own(turn.actor);
    const amounts = amountsInForce();
    forgetOutdated();
    const abilities = { features: featuresOf(turn.actor), capabilities: capabilitiesOf(actor) };
    const plan = multiattackOf(actor);
    const incapacitated = incapacityOf(actor) !== undefined;
    const state = follow(id, {
      ...abilities,
      uses,
      events,
      sets,
      continued: continued ? 'action' : undefined,
      amounts,
      recorded: highest(spending),
      multiattack: plan,
      incapacitated,
      casting: castingOf(actor),
      current,
      now,
    });

    const { accessible, slot, latest } = state;
    const cannotCast = slot === 'unavailable' || slot === 'possible';
    const multiattack = plan && { plan, engaged: state.multiattackEngaged, text: localize };
    const turnWith = (showInaccessible: boolean): MachineDefinition => {
      const shown = { accessible, showInaccessible, incapacitated, cannotCast, multiattack };
      return remember(chartUnder(turn2024(abilities, shown), sets));
    };
    const reaction = remember(reactionChart(amounts.reaction, incapacitated));
    return {
      charts: [
        {
          id: 'turn',
          machine: turnWith(false),
          whole: turnWith(true),
          active: state.active,
          ownTurn: true,
          // Between the attacks of one Attack action, that goes on.
          ...(state.active.get(ATTACKING) === 'certain' && { ongoing: ATTACKING }),
        },
        { id: 'reaction', machine: reaction, whole: reaction, active: state.reaction, ownTurn: false },
      ],
      budgets: budgetsOf(state),
      missing: missingFrom(accessible),
      notes: current ? notesOn(state) : [],
      lists: extrasIn(state),
      ways: new Map(state.uses.flatMap(use => (use.ways ? [[use.id, describeWays(use.ways)]] : []))),
      ...(latest && { latest: placeOf(latest) }),
      inform: (fact, targets) =>
        readFact(fact, {
          actor,
          state,
          targets: targets.map(target => ({ name: target.name, actor: own(target.actor) })),
          sets,
          text: localize,
        }),
    };
  };
  const sections = [
    { id: 'turn', label: `${LANG}.Turn.Turn` },
    { id: 'reaction', label: reaction2024.label },
  ];
  const recorded = [
    { event: 'disengage' },
    { event: 'reach.left', ofMove: true },
  ] as const satisfies readonly (TurnEvent & {
    event: DomainEvent;
  })[];
  return {
    sections,
    // Nothing is in force yet as this is made.
    get charts() {
      return [forgetOutdated()];
    },
    events: recorded,
    read,
  };
}
