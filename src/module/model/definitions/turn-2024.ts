import type {
  Expression,
  MachineDefinition,
  MachineNode,
  Operand,
  Operation,
  Provenance,
  Transition,
} from '../definition';
import type { AttackGrant, GrantOption } from '../grants';
import { grantOptions } from '../grants';
import { attackGrants2024, grantModifiers2024 } from './attack-grants-2024';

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
const own = (path: string): Operand => ({ role: 'self', path });
const spend = (resource: string): Operation => ({ do: 'spend', role: 'self', resource, amount: { value: 1 } });

// What an attack was made with, as worked out by `attributeAttacks`. Adapters report `null` for whatever is not an attack.
const attackWith = (grant: string): Expression => eventIs('grant', grant);

/**
 * The Action: spent at once by most things, but opened by the Attack action, which stays open until its attacks are
 * made. Action Surge adds to `turn.actions`, which makes the Action available again.
 * @param attacks - How many attacks the Attack action allows
 * @returns The region's nodes and transitions
 */
function actionRegion(attacks: number): Pick<MachineDefinition, 'nodes' | 'transitions'> {
  const { nodes, transitions } = budget(
    'action',
    text('Action'),
    {
      trigger: { event: 'activity.use', role: 'self' },
      guard: {
        op: 'all',
        of: [canAct, eventIs('activation', 'action'), { op: 'not', of: attackWith('attack-action') }],
      },
      operations: [spend('turn.actions')],
      provenance: rules('XPHB p15, Actions'),
    },
    true,
  );
  return {
    nodes: [...nodes, { id: 'action.attacking', type: 'state', label: text('Attacking'), parent: 'action' }],
    transitions: [
      ...transitions,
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
 * An extra attack, as a region of its own: locked until an earlier attack unlocks it, then used in one of the ways the
 * actor has. A new feature adds a region, and leaves the rest of the turn as it was.
 * @param grant - The grant, unaltered
 * @param options - Each way of using it
 * @returns The region's nodes and transitions
 */
function grantRegion(grant: AttackGrant, options: GrantOption[]): Pick<MachineDefinition, 'nodes' | 'transitions'> {
  const id = `grant.${grant.id}`;
  return {
    nodes: [
      { id, type: 'region', label: grant.label, parent: 'acting', provenance: grant.provenance },
      { id: `${id}.initial`, type: 'initial', label: '', parent: id },
      { id: `${id}.locked`, type: 'state', label: text('Locked'), parent: id },
      { id: `${id}.unlocked`, type: 'state', label: text('Unlocked'), parent: id },
      { id: `${id}.used`, type: 'state', label: text('Used'), parent: id },
    ],
    transitions: [
      { id: `${id}.begin`, from: `${id}.initial`, to: `${id}.locked` },
      {
        id: `${id}.unlock`,
        from: `${id}.locked`,
        to: `${id}.unlocked`,
        trigger: { event: 'roll.attack', role: 'self' },
        ...(grant.unlockedBy && { guard: grant.unlockedBy.when }),
      },
      ...options.map(({ grant: { cost, allows, provenance }, modifier }): Transition => ({
        id: [id, 'use', ...(modifier ? [modifier.id] : [])].join('.'),
        from: `${id}.unlocked`,
        to: `${id}.used`,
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
      of: [canAct, { op: 'any', of: [eventIs('activation', 'bonus'), eventIs('cost', 'bonusAction')] }],
    },
    provenance: rules('XPHB p15, Bonus Actions'),
  },
  true,
);

const spellSlot = budget('slot', text('SpellSlot'), {
  trigger: { event: 'activity.use', role: 'self' },
  guard: { op: 'compare', left: { event: 'spellSlotUsed' }, is: '=', right: { value: true } },
  provenance: rules('XPHB p236, One Spell with a Spell Slot per Turn'),
});

const interaction = budget('interaction', text('Interaction'), {
  trigger: { event: 'object.interact', role: 'self' },
  provenance: rules('XPHB p24, Interacting with Things'),
});

/**
 * A combatant's turn. Its budgets are independent of each other, so they are parallel regions, not a sequence.
 * @param features - The identifiers of the combatant's features, which decide its attacks
 * @returns The turn's machine
 */
export function turn2024(features: ReadonlySet<string> = new Set()): MachineDefinition {
  const options = grantOptions(attackGrants2024, grantModifiers2024, features);
  const attacks = options.find(({ grant }) => grant.id === 'attack-action')?.grant.attacks ?? 1;
  const extra = attackGrants2024.flatMap(grant => {
    const uses = options.filter(option => option.grant.id === grant.id);
    return grant.unlockedBy && uses.length > 0 ? [grantRegion(grant, uses)] : [];
  });
  const regions = [
    actionRegion(attacks),
    bonusAction,
    ...extra,
    ...(features.has('action-surge') ? [actionSurge] : []),
    spellSlot,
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
        operations: [{ do: 'change', role: 'self', path: 'turn.actions', mode: 'override', value: { value: 1 } }],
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
        of: [canAct, { op: 'any', of: [eventIs('activation', 'reaction'), eventIs('cost', 'reaction')] }],
      },
    },
    { id: 'finish', from: 'underway', to: 'spent' },
    { id: 'regain', from: 'spent', to: 'available', trigger: { event: 'turn.start', role: 'self' } },
  ],
};
