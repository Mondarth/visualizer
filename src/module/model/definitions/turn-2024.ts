import type {
  Expression,
  MachineDefinition,
  MachineNode,
  Operand,
  Operation,
  Provenance,
  Transition,
} from '../definition';
import type { Abilities, AttackGrant, GrantOption } from '../grants';
import { canUse, grantOptions } from '../grants';
import type { Localize } from '@module/lib/localize';
import type { MultiattackPlan } from '../multiattack';
import { multiattackMachine } from './multiattack';
import { attackGrants2024, grantModifiers2024 } from './attack-grants-2024';
import type { Budget } from './vocabulary-5e';
import { activationsFor, eachBudget } from './vocabulary-5e';

type Region = Pick<MachineDefinition, 'nodes' | 'transitions'>;

const rules = (ref: string): Provenance => ({ origin: 'rules', ref });

// The localization key of a label.
const text = (name: string): string => `MONDARTH-VISUALIZER.Turn.${name}`;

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

const canAct = { op: 'not', of: { op: 'hasStatus', role: 'self', status: 'incapacitated' } } as const;

const eventIs = (property: string, value: string): Expression => ({
  op: 'compare',
  left: { event: property },
  is: '=',
  right: { value },
});
/** How many of each budget there are at first. */
const amounts = eachBudget((_budget, amount) => amount);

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

// What an attack was made with, as worked out by `attributeAttacks`. Adapters report `null` for whatever is not an attack.
const attackWith = (grant: string): Expression => eventIs('grant', grant);

const isMultiattack = eventIs('identifier', 'multiattack');

/**
 * Add what happens to a budget once it cannot be used.
 * @param region - The nodes and transitions of the budget
 * @param prefix - What the IDs of its nodes begin with
 * @param parent - The region they are in, if any
 * @param barred - When it cannot be used. While whoever has it cannot act, if left out
 * @returns Those with a state for that
 */
function whileBarred(region: Region, prefix: string, parent?: string, barred: Expression = canAct.of): Region {
  const [able, not] = [`${prefix}available`, `${prefix}unavailable`];
  return {
    nodes: [
      ...region.nodes,
      { id: not, type: 'state', label: text('Unavailable'), ...(parent !== undefined && { parent }) },
    ],
    transitions: [
      ...region.transitions,
      { id: `${prefix}bar`, from: able, to: not, guard: barred },
      { id: `${prefix}recover`, from: not, to: able, guard: { op: 'not', of: barred } },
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
            {
              id: 'action.multiattack-begin',
              from: 'action.available',
              to: 'action.attacking',
              trigger: { event: 'activity.use', role: 'self' },
              guard: { op: 'all', of: [canAct, isMultiattack] },
              operations: [spend('turn.actions')],
              provenance: { origin: 'rules', ref: 'XMM, Multiattack' },
            } satisfies Transition,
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
            ...[allows, modifier?.choice?.when].filter((condition): condition is Expression => condition !== undefined),
          ],
        },
        operations: cost === 'none' ? [] : [spend(cost)],
        provenance: modifier?.provenance ?? provenance,
      })),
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

const none = (path: string): Expression => ({ op: 'compare', left: own(path), is: '=', right: { value: 0 } });
/** When no spell can be cast with a slot. */
const cannotCast: Expression = { op: 'any', of: [canAct.of, none('castingTime'), none('spellSlots')] };

const interaction = budget('interaction', text('Interaction'), {
  trigger: { event: 'object.interact', role: 'self' },
  provenance: rules('XPHB p24, Interacting with Things'),
});

const extraGrants = attackGrants2024.filter(({ unlockedBy }) => unlockedBy);

/** A region of the turn that not everybody can use. */
export interface ConditionalRegion extends Pick<AttackGrant, 'feature' | 'needs'> {
  id: string;
  /** Its name. */
  label: string;
}

/** The regions of the turn that not everybody can use, and what they take, in the order they are drawn in. */
export const conditionalRegions2024: readonly ConditionalRegion[] = [
  { id: 'bonus', label: text('BonusAction'), needs: 'bonus-action' },
  ...extraGrants.map(({ id, label, feature, needs }) => ({
    id: `grant.${id}`,
    label,
    ...(feature !== undefined && { feature }),
    ...(needs && { needs }),
  })),
  { id: 'surge', label: text('ActionSurge'), feature: 'action-surge' },
  { id: 'slot', label: text('SpellSlot'), needs: 'spell-slots' },
];

/**
 * Find which of the conditional regions an actor can use.
 * @param abilities - What the actor has
 * @returns The IDs of the regions
 */
export function accessibleRegions(abilities: Abilities): Set<string> {
  const usable = conditionalRegions2024.filter(region => canUse(region, abilities)).map(({ id }) => id);
  // An extra attack that costs a Bonus Action is a use for one.
  const paid = extraGrants.some(({ id, cost }) => cost === 'bonusAction' && usable.includes(`grant.${id}`));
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
  } = shown;
  const options = grantOptions(attackGrants2024, grantModifiers2024, abilities.features).filter(
    ({ modifier }) => !modifier || canUse(modifier, abilities),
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
    unlessAble('action', actionRegion(attacks, inMultiattack)),
    ...region('bonus', text('BonusAction'), () => unlessAble('bonus', bonusAction)),
    ...extraGrants.flatMap(grant => {
      const uses = options.filter(option => option.grant.id === grant.id);
      return region(`grant.${grant.id}`, grant.label, () => grantRegion(grant, uses.length > 0 ? uses : [{ grant }]));
    }),
    ...region('surge', text('ActionSurge'), () => actionSurge),
    ...region('slot', text('SpellSlot'), () =>
      slotBarred ? whileBarred(spellSlot, 'slot.', 'slot', cannotCast) : spellSlot,
    ),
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
    ],
    transitions: [
      { id: 'begin', from: 'initial', to: 'waiting' },
      {
        id: 'turn-start',
        from: 'waiting',
        to: 'acting',
        trigger: { event: 'turn.start', role: 'self' },
        operations: [
          { do: 'change', role: 'self', path: 'turn.actions', mode: 'override', value: { value: amounts.action } },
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
