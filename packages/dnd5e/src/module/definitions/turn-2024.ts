import { remembering } from '@dnd5e/lib';
import { rulesOf } from '@dnd5e/visualizer';
import type {
  Abilities,
  Expression,
  Localize,
  MachineDefinition,
  MachineNode,
  Operand,
  Operation,
  Provenance,
  Rule,
  Scope,
  Transition,
} from '@mondarth/visualizer-api';
import { expressionProperties, isWithin } from '@mondarth/visualizer-api';
import type { AttackGrant, Casting, GrantOption } from '@dnd5e/grants';
import { grantOptions, grantsIn } from '@dnd5e/grants';
import type { MultiattackPlan } from '@dnd5e/multiattack';
import { followedMultiattack, NO_ROUTINE, ROUTINE } from '@dnd5e/definitions/followed-multiattack';
import { canAct } from '@dnd5e/definitions/conditions';
import { beginMultiattack, isMultiattack, multiattackMachine } from '@dnd5e/definitions/multiattack';
import type { Budget } from '@dnd5e/definitions/vocabulary-5e';
import { activationsFor, amountsInForce, dnd5e2024, eachBudget } from '@dnd5e/definitions/vocabulary-5e';

type Region = Pick<MachineDefinition, 'nodes' | 'transitions'>;

const rules = (ref: string): Provenance => ({ origin: 'rules', ref });

// The localization key of a label.
const text = (name: string): string => `MONDARTH-VISUALIZER-DND5E.Turn.${name}`;

/**
 * One budget of the turn: a region that goes from available to spent, and stays there until the turn ends.
 * @param id - The region's id, which prefixes those of its nodes and transitions
 * @param label - The budget's name
 * @param spentBy - What spends it
 * @param takesTime - Whether what spends it is something that has to be carried out
 * @returns The region's nodes and transitions
 */
function budget(
  id: string,
  label: string,
  spentBy: Omit<Transition, 'id' | 'from' | 'to'>,
  takesTime = false,
): { nodes: MachineNode[]; transitions: Transition[] } {
  return {
    nodes: [
      { id, type: 'region', label, parent: 'acting' },
      { id: `${id}.initial`, type: 'initial', label: '', parent: id },
      { id: `${id}.available`, type: 'state', label: text('Available'), parent: id },
      ...(takesTime
        ? [{ id: `${id}.underway`, type: 'state', label: text('Underway'), parent: id } satisfies MachineNode]
        : []),
      { id: `${id}.spent`, type: 'state', label: text('Spent'), parent: id },
    ],
    transitions: [
      { id: `${id}.begin`, from: `${id}.initial`, to: `${id}.available` },
      { id: `${id}.spend`, from: `${id}.available`, to: takesTime ? `${id}.underway` : `${id}.spent`, ...spentBy },
      // Without a trigger: taken as soon as whatever runs in the state is done.
      ...(takesTime ? [{ id: `${id}.finish`, from: `${id}.underway`, to: `${id}.spent` }] : []),
    ],
  };
}

const eventIs = (property: string, value: string | boolean): Expression => ({
  op: 'compare',
  left: { event: property },
  is: '=',
  right: { value },
});
/**
 * Tell whether something takes one of a budget by its activation.
 * @param id - The ID of the budget
 * @returns The condition
 */
function usedWith(id: Budget): Expression {
  const conditions = activationsFor(id).map(activation => eventIs('activation', activation));
  const [only] = conditions;
  return only && conditions.length === 1 ? only : { op: 'any', of: conditions };
}

const own = (path: string): Operand => ({ role: 'self', path });
const spend = (resource: string): Operation => ({ do: 'spend', role: 'self', resource, amount: { value: 1 } });
const set = (path: string, value: number): Operation => ({
  do: 'change',
  role: 'self',
  path,
  mode: 'override',
  value: { value },
});
const none = (path: string): Expression => ({ op: 'compare', left: own(path), is: '=', right: { value: 0 } });
const not = (of: Expression): Expression => ({ op: 'not', of });
const all = (...of: Expression[]): Expression => ({ op: 'all', of });
const any = (...of: Expression[]): Expression => ({ op: 'any', of });

/** Where a budget is counted. */
const counters = eachBudget(kind => dnd5e2024.budgets.find(({ id }) => id === kind)?.counter ?? kind);

/*
 * What only following a turn takes, and is not drawn: which transitions account for what was seen, counting every budget, and
 * looking back at the attack that allowed another one.
 */

/**
 * Mark the transitions that account for an event.
 * @param region - The nodes and transitions
 * @param ids - The IDs of the transitions
 * @returns The same with marks
 */
const explaining = (region: Region, ...ids: string[]): Region => ({
  nodes: region.nodes,
  transitions: region.transitions.map(transition =>
    ids.includes(transition.id) ? { ...transition, explains: true } : transition,
  ),
});

/**
 * Have a budget's region follow its count, whatever it was paid for.
 * @param region - The nodes and transitions of the budget
 * @param prefix - What the IDs of its nodes begin with
 * @param kind - The budget
 * @returns Those with a way to run out
 */
const counted = (region: Region, prefix: string, kind: Budget): Region => ({
  nodes: region.nodes,
  transitions: [
    // First, as what is spent stays so for somebody who cannot act.
    { id: `${prefix}gone`, from: `${prefix}available`, to: `${prefix}spent`, guard: none(counters[kind]) },
    ...region.transitions,
  ],
});

// What an attack was made with, as worked out by `attributeAttacks`. Adapters report `null` for whatever is not an attack.
const attackWith = (grant: string): Expression => eventIs('grant', grant);

/**
 * Add what happens to a budget once it cannot be used.
 * @param region - The nodes and transitions of the budget
 * @param prefix - What the IDs of its nodes begin with
 * @param parent - The region they are in, if any
 * @param barred - When it cannot be used. While whoever has it cannot act, if left out
 * @returns Those with a state for that
 */
function whileBarred(region: Region, prefix: string, parent?: string, barred: Expression = canAct.of): Region {
  const [able, unable] = [`${prefix}available`, `${prefix}unavailable`];
  return {
    nodes: [
      ...region.nodes,
      { id: unable, type: 'state', label: text('Unavailable'), ...(parent !== undefined && { parent }) },
    ],
    transitions: [
      ...region.transitions,
      { id: `${prefix}bar`, from: able, to: unable, guard: barred },
      { id: `${prefix}recover`, from: unable, to: able, guard: { op: 'not', of: barred } },
    ],
  };
}

/**
 * The Action: spent at once by most things, but opened by the Attack action, which stays open until its attacks are
 * made. Action Surge adds to `turn.actions`, which makes the Action available again.
 * @param attacks - How many attacks the Attack action allows
 * @param multiattack - What goes on in it during a Multiattack, for whoever has that
 * @returns The region's nodes and transitions
 */
function actionRegion(attacks: number, multiattack?: Region): Region {
  const { nodes, transitions } = budget(
    'action',
    text('Action'),
    {
      trigger: { event: 'activity.use', role: 'self' },
      guard: {
        op: 'all',
        of: [
          canAct,
          usedWith('action'),
          { op: 'not', of: attackWith('attack-action') },
          ...(multiattack ? [{ op: 'not', of: isMultiattack } as const] : []),
        ],
      },
      operations: [spend('turn.actions')],
      provenance: rules('XPHB p15, Actions'),
    },
    true,
  );
  return {
    nodes: [
      ...nodes,
      { id: 'action.attacking', type: 'state', label: text('Attacking'), parent: 'action' },
      ...(multiattack?.nodes ?? []),
    ],
    transitions: [
      ...transitions,
      ...(multiattack
        ? [
            { id: 'action.multiattack-begin', ...beginMultiattack('action.available', 'action.attacking') },
            ...multiattack.transitions,
          ]
        : []),
      {
        id: 'action.attack',
        from: 'action.available',
        to: 'action.attacking',
        trigger: { event: 'roll.attack', role: 'self' },
        guard: { op: 'all', of: [canAct, attackWith('attack-action')] },
        operations: [
          spend('turn.actions'),
          { do: 'change', role: 'self', path: 'turn.attacks', mode: 'override', value: { value: attacks } },
          spend('turn.attacks'),
        ],
        provenance: rules('XPHB, Attack [Action]'),
      },
      {
        id: 'action.attack-again',
        from: 'action.attacking',
        to: 'action.attacking',
        trigger: { event: 'roll.attack', role: 'self' },
        guard: {
          op: 'all',
          of: [attackWith('attack-action'), { op: 'compare', left: own('turn.attacks'), is: '>', right: { value: 0 } }],
        },
        operations: [spend('turn.attacks')],
      },
      {
        id: 'action.attacked',
        from: 'action.attacking',
        to: 'action.spent',
        guard: { op: 'compare', left: own('turn.attacks'), is: '=', right: { value: 0 } },
      },
      {
        id: 'action.again',
        from: 'action.spent',
        to: 'action.available',
        guard: { op: 'compare', left: own('turn.actions'), is: '>', right: { value: 0 } },
      },
    ],
  };
}

/**
 * An extra attack, as a region of its own: unavailable until an earlier attack unlocks it, then spent in one of the ways the
 * actor has. A new feature adds a region, and leaves the rest of the turn as it was.
 * @param grant - The grant, unaltered
 * @param options - Each way of using it
 * @returns The region's nodes and transitions
 */
function grantRegion(grant: AttackGrant, options: GrantOption[]): Region {
  const id = `grant.${grant.id}`;
  return {
    nodes: [
      { id, type: 'region', label: grant.label, parent: 'acting', provenance: grant.provenance },
      { id: `${id}.initial`, type: 'initial', label: '', parent: id },
      { id: `${id}.unavailable`, type: 'state', label: text('Unavailable'), parent: id },
      { id: `${id}.available`, type: 'state', label: text('Available'), parent: id },
      { id: `${id}.spent`, type: 'state', label: text('Spent'), parent: id },
    ],
    transitions: [
      { id: `${id}.begin`, from: `${id}.initial`, to: `${id}.unavailable` },
      {
        id: `${id}.unlock`,
        from: `${id}.unavailable`,
        to: `${id}.available`,
        trigger: { event: 'roll.attack', role: 'self' },
        ...(grant.unlockedBy && { guard: grant.unlockedBy.when }),
      },
      ...options.map(({ grant: { cost, allows, provenance }, modifier }): Transition => ({
        id: [id, 'use', ...(modifier ? [modifier.id] : [])].join('.'),
        from: `${id}.available`,
        to: `${id}.spent`,
        trigger: { event: 'roll.attack', role: 'self' },
        guard: {
          op: 'all',
          of: [
            attackWith(grant.id),
            ...[allows, modifier?.when].filter((condition): condition is Expression => condition !== undefined),
          ],
        },
        operations: cost === 'none' ? [] : [spend(cost)],
        provenance: modifier?.provenance ?? provenance,
      })),
    ],
  };
}

/**
 * What following a turn adds to the Action.
 * @param region - The nodes and transitions of the Action
 * @param surge - Whether there can be a second one
 * @param multiattack - What its Multiattack allows, for whoever has that
 * @returns Those with what is added
 */
function followedAction(region: Region, surge: boolean, multiattack: MultiattackPlan | undefined): Region {
  const { nodes, transitions: usual } = counted(region, 'action.', 'action');
  // The attacks of a Multiattack are not those of an ordinary Attack action.
  const ordinary: Expression = { op: 'compare', left: own(ROUTINE), is: '=', right: { value: NO_ROUTINE } };
  const transitions = multiattack
    ? usual.map((transition): Transition => {
        const { id, guard, operations = [] } = transition;
        if (id === 'action.attack') return { ...transition, operations: [...operations, set(ROUTINE, NO_ROUTINE)] };
        return id === 'action.attack-again' && guard ? { ...transition, guard: all(guard, ordinary) } : transition;
      })
    : usual;
  const spending = transitions.find(({ id }) => id === 'action.spend');
  return explaining(
    {
      nodes,
      transitions: [
        ...transitions,
        ...(multiattack ? followedMultiattack(multiattack) : []),
        // Another action between the attacks of the first one, which stays open.
        ...(surge && spending
          ? [{ ...spending, id: 'action.meanwhile', from: 'action.attacking', to: 'action.attacking' }]
          : []),
        { id: 'action.cut-short', from: 'action.attacking', to: 'action.spent', guard: canAct.of },
      ],
    },
    ...['action.spend', 'action.attack', 'action.attack-again', 'action.meanwhile'],
  );
}

/**
 * An extra attack, as following it takes: it looks back at the attacks that allow it, and is gone once it cannot be paid for.
 * @param grant - The grant, unaltered
 * @param options - Each way of using it
 * @param surge - Whether there can be a second Attack action, which allows it once more
 * @returns The region's nodes and transitions
 */
function followedGrant(grant: AttackGrant, options: GrantOption[], surge: boolean): Region {
  const { nodes, transitions } = grantRegion(grant, options);
  const id = `grant.${grant.id}`;
  const path = `turn.${grant.id}`;
  const [locked, available, spent] = [`${id}.unavailable`, `${id}.available`, `${id}.spent`];
  const recalled = (where: Expression, later?: true): Expression => ({
    op: 'recalled',
    role: 'self',
    path,
    where,
    ...(later && { later }),
  });
  const conditions = options.flatMap(({ grant: { allows }, modifier }) =>
    [allows, modifier?.when].filter(condition => condition !== undefined),
  );
  const properties = [...new Set(conditions.flatMap(condition => expressionProperties(condition, 'unlock')))];
  const remember: Operation = { do: 'remember', role: 'self', path, properties };
  const unlocks = all(
    ...(grant.unlockedBy ? [grant.unlockedBy.when] : []),
    ...(grant.unlockedBy?.during === 'attackAction' ? [eventIs('inAttackAction', true)] : []),
  );
  const attack = { event: 'roll.attack', role: 'self' };

  const uses = options.map(({ grant: { cost, allows }, modifier }): Transition => {
    const use = [id, 'use', ...(modifier ? [modifier.id] : [])].join('.');
    const limit = surge && modifier?.optional?.limit ? [spend(`turn.${modifier.id}`)] : [];
    const met = [allows, modifier?.when].filter(condition => condition !== undefined);
    return {
      id: use,
      from: available,
      to: spent,
      trigger: attack,
      guard: all(attackWith(grant.id), eventIs('modifier', modifier?.id ?? 'none'), recalled(all(...met))),
      operations: [...(cost === 'none' ? [] : [spend(cost)]), ...limit],
      explains: true,
    };
  });
  // It costs nothing in one of its ways, for as long as an attack that it could be made after allows that.
  const free = options.map(({ grant: { cost }, modifier }): Expression | undefined => {
    if (cost !== 'none') return undefined;
    const possible = recalled(all(...(modifier?.when ? [modifier.when] : [])), true);
    return surge && modifier?.optional?.limit ? all(not(none(`turn.${modifier.id}`)), possible) : possible;
  });
  const paid = options.flatMap(({ grant: { cost } }) => (cost === 'none' ? [] : [none(counters[cost])]));
  const lost = all(...paid, ...free.flatMap(way => (way ? [not(way)] : [])));

  const anew = all(attackWith('attack-action'), none('turn.attacks'));
  const again: Transition[] =
    surge && grant.limit === 'attackAction'
      ? [
          {
            id: `${id}.renew-unlocked`,
            from: spent,
            to: available,
            trigger: attack,
            guard: all(anew, unlocks),
            operations: [remember],
          },
          { id: `${id}.renew`, from: spent, to: available, trigger: attack, guard: anew },
          {
            id: `${id}.remember-spent`,
            from: spent,
            to: spent,
            trigger: attack,
            guard: unlocks,
            operations: [remember],
          },
        ]
      : [];
  return {
    nodes,
    transitions: [
      ...transitions.flatMap((transition): Transition[] => {
        if (transition.id === `${id}.begin`) {
          return [{ ...transition, operations: [{ do: 'forget', role: 'self', path }] }];
        }
        if (transition.id === `${id}.unlock`) return [{ ...transition, guard: unlocks, operations: [remember] }];
        return [];
      }),
      // What uses it comes first: an attack made with it does not only allow another one.
      ...uses,
      {
        id: `${id}.remember`,
        from: available,
        to: available,
        trigger: attack,
        guard: unlocks,
        operations: [remember],
      },
      { id: `${id}.lost`, from: available, to: locked, guard: any(canAct.of, lost) },
      ...again,
    ],
  };
}

/** Action Surge: once per turn, one more action, which cannot be the Magic action. */
const actionSurge = budget('surge', text('ActionSurge'), {
  trigger: { event: 'activity.use', role: 'self' },
  guard: eventIs('identifier', 'action-surge'),
  operations: [{ do: 'change', role: 'self', path: 'turn.actions', mode: 'add', value: { value: 1 } }],
  provenance: rules('XPHB, Action Surge'),
});

const bonusAction = budget(
  'bonus',
  text('BonusAction'),
  {
    trigger: { event: 'activity.use', role: 'self' },
    guard: {
      op: 'all',
      of: [canAct, { op: 'any', of: [usedWith('bonusAction'), eventIs('cost', 'bonusAction')] }],
    },
    operations: [spend('bonusAction')],
    provenance: rules('XPHB p15, Bonus Actions'),
  },
  true,
);

const spellSlot = budget('slot', text('SpellSlot'), {
  trigger: { event: 'activity.use', role: 'self' },
  guard: {
    op: 'all',
    of: [canAct, { op: 'compare', left: { event: 'spellSlotUsed' }, is: '=', right: { value: true } }],
  },
  // Casting takes an Action, a Bonus Action or a Reaction as well, whichever the spell says.
  operations: [spend('castingTime'), spend('spellSlots')],
  provenance: rules('XPHB p236, One Spell with a Spell Slot per Turn'),
});

/** When no spell can be cast with a slot. */
const cannotCast: Expression = { op: 'any', of: [canAct.of, none('castingTime'), none('spellSlots')] };

const interaction = budget('interaction', text('Interaction'), {
  trigger: { event: 'object.interact', role: 'self' },
  provenance: rules('XPHB p24, Interacting with Things'),
});

const extraGrantsIn = remembering((known: readonly Rule[]) => grantsIn(known).filter(({ unlockedBy }) => unlockedBy));
/**
 * Find the ways to attack that another attack allows.
 * @returns Those of the rules in force
 */
const extraGrants = (): AttackGrant[] => extraGrantsIn(rulesOf('2024'));

/** A region of the turn that not everybody can use. */
export interface ConditionalRegion extends Scope {
  id: string;
  /** Its name. */
  label: string;
}

const regionsIn = remembering((known: readonly Rule[]): readonly ConditionalRegion[] =>
  known.flatMap(({ label, scope, gives }) => {
    const part = gives['turn.part'];
    return part && 'value' in part ? [{ id: String(part.value), label, ...scope }] : [];
  }),
);

/**
 * Find the regions of the turn that not everybody can use, and what they take.
 * @returns Those of the rules in force, in the order that they are drawn in
 */
export const conditionalRegions = (): readonly ConditionalRegion[] => regionsIn(rulesOf('2024'));

/**
 * Find which of the conditional regions an actor can use.
 * @param abilities - What the actor has
 * @returns The IDs of the regions
 */
export function accessibleRegions(abilities: Abilities): Set<string> {
  const usable = conditionalRegions()
    .filter(region => isWithin(region, abilities))
    .map(({ id }) => id);
  // An extra attack that costs a Bonus Action is a use for one.
  const paid = extraGrants().some(({ id, cost }) => cost === 'bonusAction' && usable.includes(`grant.${id}`));
  return new Set(paid ? ['bonus', ...usable] : usable);
}

/**
 * A region that the actor cannot use.
 * @param id - The region's ID
 * @param label - Its name
 * @returns Its nodes and transitions
 */
function unavailable(id: string, label: string): Region {
  return {
    nodes: [
      { id, type: 'region', label, parent: 'acting' },
      { id: `${id}.initial`, type: 'initial', label: '', parent: id },
      { id: `${id}.unavailable`, type: 'state', label: text('Unavailable'), parent: id },
    ],
    transitions: [{ id: `${id}.begin`, from: `${id}.initial`, to: `${id}.unavailable` }],
  };
}

/**
 * When no spell can be cast with a slot, going by what the turn counts.
 * @param costs - What the spells cost that a slot can be spent on
 * @returns The condition
 */
const cannotCastWith = (costs: ReadonlySet<Budget>): Expression =>
  any(
    canAct.of,
    none('spellSlots'),
    // Reactions are counted elsewhere.
    all(...[...costs].map(cost => none(cost === 'reaction' ? cost : counters[cost]))),
  );

/**
 * The one spell with a slot, as following it takes: one that was seen to be cast could be, whatever is known of the caster.
 * @param barred - When no spell can be cast with a slot
 * @returns The region's nodes and transitions
 */
function followedSlot(barred: Expression): Region {
  const { nodes, transitions } = whileBarred(spellSlot, 'slot.', 'slot', barred);
  const anyway = transitions
    .filter(({ id }) => id === 'slot.spend')
    .map(spending => ({ ...spending, id: 'slot.spend-anyway', from: 'slot.unavailable' }));
  return { nodes, transitions: [...transitions, ...anyway] };
}

/** Whether moving away from enemies lets them make Opportunity Attacks. */
const leaving: Region = {
  nodes: [
    { id: 'leaving', type: 'region', label: text('Leaving'), parent: 'acting' },
    { id: 'leaving.initial', type: 'initial', label: '', parent: 'leaving' },
    { id: 'leaving.provoking', type: 'state', label: text('Provoking'), parent: 'leaving' },
    { id: 'leaving.disengaged', type: 'state', label: text('Disengaged'), parent: 'leaving' },
  ],
  // It lasts for the rest of the turn, so nothing leads back.
  transitions: [
    { id: 'leaving.begin', from: 'leaving.initial', to: 'leaving.provoking' },
    {
      id: 'leaving.disengage',
      from: 'leaving.provoking',
      to: 'leaving.disengaged',
      trigger: { event: 'disengage', role: 'self' },
      provenance: rules('XPHB p366, Disengage'),
    },
  ],
};

/** What to show of a turn. */
export interface TurnOptions {
  /** The conditional regions the actor can use. */
  accessible: ReadonlySet<string>;
  /** Whether to show those it cannot use, as unavailable. */
  showInaccessible?: boolean;
  /** Whether the actor cannot act, which its budgets show only then. */
  incapacitated?: boolean;
  /** Whether it has no slot, or nothing left to cast a spell with, which is shown only then. */
  cannotCast?: boolean;
  /** For following it with the engine, rather than drawing it: what the actor can cast spells with. */
  followed?: { casting: Pick<Casting, 'costs'>; multiattack?: MultiattackPlan | undefined };
  /** The actor's Multiattack, if it has one. */
  multiattack?:
    | {
        /** What it allows. */
        plan: MultiattackPlan;
        /** Whether it is being carried out. What goes on in it is not shown before. */
        engaged: boolean;
        text: Localize;
      }
    | undefined;
}

/**
 * A combatant's turn. Its budgets are independent of each other, so they are parallel regions, not a sequence.
 * @param abilities - What the combatant has, which decides its attacks
 * @param shown - Which regions to show. Those it can use, if left out
 * @returns The turn's machine
 */
export function turn2024(
  abilities: Abilities = { features: new Set() },
  shown: TurnOptions = { accessible: accessibleRegions(abilities) },
): MachineDefinition {
  const {
    accessible,
    showInaccessible = false,
    incapacitated = false,
    cannotCast: slotBarred = false,
    multiattack,
    followed,
  } = shown;
  const surge = accessible.has('surge');
  const amounts = amountsInForce();
  const options = grantOptions(rulesOf('2024'), abilities.features).filter(
    ({ modifier }) => !modifier || isWithin(modifier.scope, abilities),
  );
  const attacks = options.find(({ grant }) => grant.id === 'attack-action')?.grant.attacks ?? 1;
  const region = (id: string, label: string, build: () => Region): Region[] => {
    if (accessible.has(id)) return [build()];
    return showInaccessible ? [unavailable(id, label)] : [];
  };
  const inMultiattack = multiattack?.engaged
    ? multiattackMachine(multiattack.plan, multiattack.text)
    : multiattack && { nodes: [], transitions: [] };
  const unlessAble = (id: string, usual: Region): Region => (incapacitated ? whileBarred(usual, `${id}.`, id) : usual);
  const regions = [
    unlessAble(
      'action',
      followed
        ? followedAction(actionRegion(attacks), surge, followed.multiattack)
        : actionRegion(attacks, inMultiattack),
    ),
    ...region('bonus', text('BonusAction'), () =>
      unlessAble(
        'bonus',
        followed ? explaining(counted(bonusAction, 'bonus.', 'bonusAction'), 'bonus.spend') : bonusAction,
      ),
    ),
    ...extraGrants().flatMap(grant => {
      const uses = options.filter(option => option.grant.id === grant.id);
      const ways = uses.length > 0 ? uses : [{ grant }];
      return region(`grant.${grant.id}`, grant.label, () =>
        followed ? followedGrant(grant, ways, surge) : grantRegion(grant, ways),
      );
    }),
    ...region('surge', text('ActionSurge'), () => actionSurge),
    ...region('slot', text('SpellSlot'), () => {
      if (followed) return followedSlot(cannotCastWith(followed.casting.costs));
      return slotBarred ? whileBarred(spellSlot, 'slot.', 'slot', cannotCast) : spellSlot;
    }),
    interaction,
  ];

  return {
    id: 'turn-2024',
    label: text('Turn'),
    kind: 'lifecycle',
    ruleset: '2024',
    roles: ['self'],
    provenance: rules('XPHB p23, Your Turn'),
    nodes: [
      { id: 'initial', type: 'initial', label: '' },
      { id: 'waiting', type: 'state', label: text('Waiting') },
      { id: 'acting', type: 'parallel', label: text('Acting') },
      ...regions.flatMap(({ nodes }) => nodes),
      // Movement is an amount rather than a yes or no, and may be split around everything else.
      { id: 'movement', type: 'region', label: text('Movement'), parent: 'acting' },
      { id: 'movement.initial', type: 'initial', label: '', parent: 'movement' },
      { id: 'movement.remaining', type: 'state', label: text('MovementRemaining'), parent: 'movement' },
      ...leaving.nodes,
    ],
    transitions: [
      { id: 'begin', from: 'initial', to: 'waiting' },
      {
        id: 'turn-start',
        from: 'waiting',
        to: 'acting',
        trigger: { event: 'turn.start', role: 'self' },
        operations: [
          set(counters.action, amounts.action),
          ...(followed ? [set(counters.bonusAction, amounts.bonusAction), set('turn.attacks', 0)] : []),
          ...(followed?.multiattack ? [set(ROUTINE, NO_ROUTINE)] : []),
          ...(followed && surge
            ? options.flatMap(({ modifier }) => (modifier?.optional?.limit ? [set(`turn.${modifier.id}`, 1)] : []))
            : []),
        ],
      },
      { id: 'turn-end', from: 'acting', to: 'waiting', trigger: { event: 'turn.end', role: 'self' } },
      ...regions.flatMap(({ transitions }) => transitions),
      { id: 'movement.begin', from: 'movement.initial', to: 'movement.remaining' },
      {
        id: 'movement.move',
        from: 'movement.remaining',
        to: 'movement.remaining',
        trigger: { event: 'movement', role: 'self' },
        operations: [{ do: 'spend', role: 'self', resource: 'movement', amount: { event: 'cost' } }],
        provenance: rules('XPHB p23, Your Turn'),
      },
      ...leaving.transitions,
    ],
  };
}

/** A combatant's reaction. Separate from the turn, because it is spent and regained across other combatants' turns. */
export const reaction2024: MachineDefinition = {
  id: 'reaction-2024',
  label: text('Reaction'),
  kind: 'lifecycle',
  ruleset: '2024',
  roles: ['self'],
  provenance: rules('XPHB p15, Reactions'),
  nodes: [
    { id: 'initial', type: 'initial', label: '' },
    { id: 'available', type: 'state', label: text('Available') },
    { id: 'underway', type: 'state', label: text('Underway') },
    { id: 'spent', type: 'state', label: text('Spent') },
  ],
  transitions: [
    { id: 'begin', from: 'initial', to: 'available' },
    {
      id: 'react',
      from: 'available',
      to: 'underway',
      trigger: { event: 'activity.use', role: 'self' },
      guard: {
        op: 'all',
        of: [canAct, { op: 'any', of: [usedWith('reaction'), eventIs('cost', 'reaction')] }],
      },
      operations: [spend('reaction')],
    },
    { id: 'finish', from: 'underway', to: 'spent' },
    { id: 'regain', from: 'spent', to: 'available', trigger: { event: 'turn.start', role: 'self' } },
  ],
};

/** The reaction of a combatant that cannot act. */
export const reactionIncapacitated2024: MachineDefinition = {
  ...reaction2024,
  ...whileBarred(reaction2024, ''),
};

/**
 * The Reaction of a combatant that may have several each round.
 * @param amount - How many it has
 * @param incapacitated - Whether it cannot act
 * @returns The machine
 */
export function reactionChart(amount: number = amountsInForce().reaction, incapacitated = false): MachineDefinition {
  const usual = incapacitated ? reactionIncapacitated2024 : reaction2024;
  if (amount <= 1) return usual;
  const refill = { operations: [set(counters.reaction, amount)] };
  return {
    ...usual,
    transitions: [
      ...usual.transitions.map((transition): Transition => {
        if (transition.id === 'finish') return { ...transition, guard: none(counters.reaction) };
        return ['begin', 'regain'].includes(transition.id) ? { ...transition, ...refill } : transition;
      }),
      {
        id: 'another',
        from: 'underway',
        to: 'available',
        guard: { op: 'compare', left: own(counters.reaction), is: '>', right: { value: 0 } },
      },
      // Those that are left do not add to the new ones.
      {
        id: 'regain-rest',
        from: 'available',
        to: 'available',
        trigger: { event: 'turn.start', role: 'self' },
        ...refill,
      },
    ],
  };
}

/**
 * Forget the attacks that allow an extra one.
 * @param grant - What gives the extra attack
 * @returns The operation
 */
const forgetting = (grant: AttackGrant): Operation => ({ do: 'forget', role: 'self', path: `turn.${grant.id}` });

/**
 * An extra attack that costs nothing, as following a Reaction takes: an attack made with it in somebody else's turn allows that one
 * too, for as long as that turn lasts. The turn's own chart only waits then.
 * @param option - The way to make it
 * @param state - The state that the Reaction is in by then
 * @returns The transitions
 */
function afterReaction(option: GrantOption, state: 'available' | 'spent'): Transition[] {
  const { grant, modifier } = option;
  const { id, unlockedBy, allows } = grant;
  const name = [id, ...(modifier ? [modifier.id] : []), ...(state === 'spent' ? [] : [state])].join('.');
  const path = `turn.${id}`;
  const conditions = [allows, modifier?.when].filter(condition => condition !== undefined);
  const properties = [...new Set(conditions.flatMap(condition => expressionProperties(condition, 'unlock')))];
  const staying = { from: state, to: state };
  const attack = { event: 'roll.attack', role: 'self' };
  const forget = forgetting(grant);
  return [
    {
      ...staying,
      id: `${name}.use`,
      trigger: attack,
      guard: all(attackWith(id), eventIs('modifier', modifier?.id ?? 'none'), {
        op: 'recalled',
        role: 'self',
        path,
        where: all(...conditions),
      }),
      operations: [forget],
      explains: true,
    },
    {
      ...staying,
      id: `${name}.remember`,
      trigger: attack,
      guard: all(attackWith('reaction'), ...(unlockedBy ? [unlockedBy.when] : [])),
      operations: [{ do: 'remember', role: 'self', path, properties }],
    },
    // Whoever's turn it is.
    { ...staying, id: `${name}.over`, trigger: { event: 'turn.end' }, operations: [forget] },
  ];
}

/**
 * The Reaction, as following it takes: counted, so that what else is known of it can correct that.
 * @param incapacitated - Whether the combatant cannot act
 * @param features - The identifiers of its features
 * @param amount - How many Reactions it has each round
 * @returns The machine
 */
export function followedReaction2024(
  incapacitated: boolean,
  features: ReadonlySet<string>,
  amount: number = amountsInForce().reaction,
): MachineDefinition {
  const usual = reactionChart(amount, incapacitated);
  const refill = set(counters.reaction, amount);
  const region = explaining(counted(usual, '', 'reaction'), 'react');
  const free = grantOptions(rulesOf('2024'), features).filter(
    ({ grant: { cost, unlockedBy } }) => cost === 'none' && unlockedBy?.during === 'any',
  );
  return {
    ...usual,
    nodes: region.nodes,
    transitions: [
      ...region.transitions.map(transition =>
        ['begin', 'regain', 'regain-rest'].includes(transition.id)
          ? { ...transition, operations: [refill, ...free.map(({ grant }) => forgetting(grant))] }
          : transition,
      ),
      ...free.flatMap(option => afterReaction(option, 'spent')),
      // With another one left, it is available again by then.
      ...(amount > 1 ? free.flatMap(option => afterReaction(option, 'available')) : []),
    ],
  };
}
