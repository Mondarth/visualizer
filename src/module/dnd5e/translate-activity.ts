import type { Localize } from '@module/lib/localize';
import { LANG } from '@module/lib/localize';
import type {
  Expression,
  MachineDefinition,
  MachineNode,
  Operand,
  Operation,
  Provenance,
  Ruleset,
  Transition,
} from '@module/model/definition';
import { concentration2024 } from '@module/model/definitions/hold-person-2024';
import type { LongAction } from '@module/model/definitions/long-action';
import { LONG_ACTION, LONG_RITUAL, longAction, longActionConcentration } from '@module/model/definitions/long-action';
import type { LongActions } from './long-action';
import { ritualCasting } from './ritual';
import type { Dnd5eActivity, Dnd5eEffect } from './types';

/** Activities whose effect on each target is described by their data. What the others do exists only as dnd5e's code. */
export const DESCRIBED = new Set(['attack', 'damage', 'heal', 'save', 'utility']);

const CHANGE_MODES = ['add', 'multiply', 'override', 'upgrade', 'downgrade'] as const;

const from = (ref: string): Provenance => ({ origin: 'dnd5e', ref });

const succeeded = (property: string, value: boolean): Expression => ({
  op: 'compare',
  left: { event: property },
  is: '=',
  right: { value },
});

/**
 * Read an amount, which dnd5e stores as text.
 * @param text - A number or formula
 * @returns The operand
 */
function amount(text: string): Operand {
  const value = Number(text);
  return text.trim() === '' || Number.isNaN(value) ? { formula: text } : { value };
}

/**
 * Describe an ongoing effect on one target.
 * @param effect - The active effect, as it is on the item
 * @param options - Where it comes from
 * @param options.ruleset - The rules it belongs to
 * @param options.concentration - Whether it lasts only as long as the source concentrates
 * @param options.text - Provides localized text
 * @returns The effect's machine
 */
export function translateEffect(
  effect: Dnd5eEffect,
  { ruleset, concentration, text }: { ruleset: Ruleset; concentration: boolean; text: Localize },
): MachineDefinition {
  const changes = (effect.system.changes ?? []).map(({ key, type, value }): Operation => {
    const mode = CHANGE_MODES.find(known => known === type);
    const shown = typeof value === 'string' ? value : JSON.stringify(value);
    if (mode) return { do: 'change', role: 'target', path: key, mode, value: amount(shown) };
    return { do: 'opaque', summary: `${key}: ${type} ${shown}`, provenance: from(effect.uuid) };
  });
  const statuses = [...effect.statuses].map((status): Operation => ({
    do: 'change',
    role: 'target',
    path: 'statuses',
    mode: 'add',
    value: { value: status },
  }));

  return {
    id: effect.uuid,
    label: text(`${LANG}.Machine.Effect`, { name: effect.name }),
    kind: 'effect',
    ruleset,
    roles: ['source', 'target'],
    provenance: from(effect.uuid),
    nodes: [
      { id: 'initial', type: 'initial', label: '' },
      { id: 'active', type: 'state', label: effect.name, while: [...statuses, ...changes] },
      { id: 'ended', type: 'final', label: '' },
    ],
    transitions: [
      { id: 'begin', from: 'initial', to: 'active' },
      ...(concentration
        ? [
            {
              id: 'released',
              from: 'active',
              to: 'ended',
              trigger: { event: 'machine.ended', role: 'source', machine: concentration2024.id } as const,
              provenance: from('flags.dnd5e.dependentOn'),
            },
          ]
        : []),
      ...(effect.duration.value === null
        ? []
        : [
            {
              id: 'expired',
              from: 'active',
              to: 'ended',
              trigger: { event: 'duration.expired', role: 'target' } as const,
            },
          ]),
      { id: 'removed', from: 'active', to: 'ended', trigger: { event: 'effect.removed', role: 'target' } },
    ],
  };
}

/** An effect that an activity applies to its targets. */
interface AppliedEffect {
  effect: Dnd5eEffect;
  /** Whether a successful save does not prevent it. */
  onSave: boolean;
}

/**
 * Describe what an activity does to one target.
 * @param activity - The activity
 * @param applied - The effects it applies
 * @param options - How to describe it
 * @param options.ruleset - The rules it belongs to
 * @param options.text - Provides localized text
 * @returns The target's machine
 */
function translateTarget(
  activity: Dnd5eActivity,
  applied: AppliedEffect[],
  { ruleset, text }: { ruleset: Ruleset; text: Localize },
): MachineDefinition {
  const definition: MachineDefinition = {
    id: `${activity.uuid}.target`,
    label: text(`${LANG}.Machine.Target`),
    kind: 'activity',
    ruleset,
    roles: ['source', 'target'],
    provenance: from(activity.uuid),
    nodes: [{ id: 'initial', type: 'initial', label: '' }],
    transitions: [],
  };
  const { nodes, transitions } = definition;

  /**
   * Add the steps for one outcome: damage and effects, which somebody has to apply from the chat card.
   * @param id - Identifies the outcome
   * @param damageShare - How the damage is reduced: a formula around `@damage`, or `undefined` for no damage
   * @param effects - The effects this outcome brings
   * @returns The node the outcome leads to
   */
  const outcome = (id: string, damageShare: string | undefined, effects: Dnd5eEffect[]): string => {
    const damages = damageShare === undefined ? [] : (activity.labels.damages ?? []);
    const damage = damages.map(({ formula = '', damageType }): Operation => ({
      do: 'damage',
      role: 'target',
      amount: amount(damageShare?.replace('@damage', formula) ?? ''),
      type: damageType ?? '',
    }));
    if (damage.length === 0 && effects.length === 0) return 'done';

    nodes.push({
      id,
      type: 'state',
      label: `${LANG}.Node.Applying`,
      // dnd5e lets whoever owns the target, or a GM, apply the card's results to it.
      waitsFor: { role: 'target', for: 'application' },
    });
    if (damage.length > 0) {
      transitions.push({
        id: `${id}.damage`,
        from: id,
        to: effects.length > 0 ? id : 'done',
        trigger: { event: activity.type === 'heal' ? 'healing.received' : 'damage.taken', role: 'target' },
        operations: damage,
      });
    }
    if (effects.length > 0) {
      transitions.push({
        id: `${id}.effects`,
        from: id,
        to: 'done',
        trigger: { event: 'effect.applied', role: 'target' },
        operations: effects.map(({ uuid }) => ({
          do: 'start',
          machine: uuid,
          bind: { source: 'source', target: 'target' },
        })),
      });
    }
    return id;
  };

  const every = applied.map(({ effect }) => effect);
  const full = '@damage';

  if (activity.type === 'attack') {
    nodes.push({
      id: 'attacking',
      type: 'state',
      label: `${LANG}.Node.AttackRoll`,
      waitsFor: { role: 'source', for: 'roll' },
      entry: [{ do: 'roll', role: 'source', roll: 'attack' }],
    });
    transitions.push(
      { id: 'begin', from: 'initial', to: 'attacking' },
      {
        id: 'hit',
        from: 'attacking',
        to: outcome('hit.apply', full, every),
        trigger: { event: 'roll.attack', role: 'source' },
        guard: succeeded('hit', true),
      },
      {
        id: 'miss',
        from: 'attacking',
        to: 'done',
        trigger: { event: 'roll.attack', role: 'source' },
        guard: succeeded('hit', false),
      },
    );
  } else if (activity.save) {
    const { ability, dc } = activity.save;
    const reduced = { half: 'floor((@damage) / 2)', full }[activity.damage?.onSave ?? ''];
    nodes.push({
      id: 'resisting',
      type: 'state',
      label: `${LANG}.Node.SavingThrow`,
      waitsFor: { role: 'target', for: 'roll' },
      entry: [
        {
          do: 'roll',
          role: 'target',
          roll: 'save',
          ability: [...ability].join(' / '),
          ...(dc.value !== null && { dc: { value: dc.value } }),
        },
      ],
    });
    transitions.push(
      { id: 'begin', from: 'initial', to: 'resisting' },
      {
        id: 'failed',
        from: 'resisting',
        to: outcome('failed.apply', full, every),
        trigger: { event: 'roll.save', role: 'target' },
        guard: succeeded('success', false),
      },
      {
        id: 'saved',
        from: 'resisting',
        to: outcome(
          'saved.apply',
          reduced,
          applied.filter(({ onSave }) => onSave).map(({ effect }) => effect),
        ),
        trigger: { event: 'roll.save', role: 'target' },
        guard: succeeded('success', true),
      },
    );
  } else {
    transitions.push({ id: 'begin', from: 'initial', to: outcome('apply', full, every) });
  }

  nodes.push({ id: 'done', type: 'final', label: '' });
  return definition;
}

/**
 * Start a machine for whoever uses the activity.
 * @param machine - The ID of its definition
 * @returns The operation
 */
const begin = (machine: string): Operation => ({ do: 'start', machine, bind: { source: 'source' } });

/** Where the caster chooses between spending a slot, and casting the spell as a ritual. */
const ritualOffer: MachineNode = {
  id: 'offer',
  type: 'state',
  label: `${LANG}.Node.OfferRitual`,
  waitsFor: { role: 'source', for: 'choice' },
};

/** What the caster can answer. dnd5e does not ask, so what was used tells which it was. */
const ritualChoice = [true, false].map((chosen): Transition => ({
  id: chosen ? 'offer.accepted' : 'offer.declined',
  from: ritualOffer.id,
  to: chosen ? 'ritual' : 'use',
  trigger: { event: 'activity.use', role: 'source' },
  guard: succeeded('ritual', chosen),
}));

/**
 * Describe a dnd5e activity: what its source does, what happens to each target, the effects that leaves behind, and the
 * concentration that sustains them.
 * @param activity - The activity
 * @param options - How to describe it
 * @param options.ruleset - The rules it belongs to
 * @param options.text - Provides localized text
 * @param options.long - What it takes, for each way of using it that takes several turns
 * @returns The machines, the source's own first
 */
export async function translateActivity(
  activity: Dnd5eActivity,
  { ruleset, text, long = {} }: { ruleset: Ruleset; text: Localize; long?: LongActions },
): Promise<MachineDefinition[]> {
  const concentration = activity.requiresConcentration;
  const described = DESCRIBED.has(activity.type);
  // What the other types of activity do with their effects, such as enchanting an item, is not applying them to a target.
  const applied: AppliedEffect[] = [];
  for (const { getEffect, onSave } of described ? activity.effects : []) {
    const effect = await getEffect();
    if (effect) applied.push({ effect, onSave: onSave === true });
  }
  const target = translateTarget(activity, applied, { ruleset, text });
  const hasTarget = target.nodes.length > 2; // More than where it begins and ends.
  const placed = activity.target.prompt && Boolean(activity.target.template.type);

  const costs = activity.consumption.targets.map((cost): Operation => ({
    do: 'spend',
    role: 'source',
    resource: cost.type === 'attribute' ? cost.target : cost.type,
    amount: amount(cost.value),
  }));
  const slot: Operation[] = activity.requiresSpellSlot
    ? [{ do: 'spend', role: 'source', resource: 'spellSlots', amount: { value: 1 } }]
    : [];
  const ritual = ritualCasting(activity);
  const actions: Record<string, LongAction> = {
    ...(ritual !== 'only' && long.usual && { [LONG_ACTION]: long.usual }),
    ...(long.ritual && { [LONG_RITUAL]: long.ritual }),
  };
  // Those that nothing but casting for so long needs Concentration for.
  const casting = Object.keys(actions).filter(id => actions[id]?.concentrates);
  // Whatever way it is used in begins its Concentration, and takes its time.
  const using = (id: string, label: string, action: string, paid: Operation[]): MachineNode => ({
    id,
    type: 'action',
    label,
    entry: [
      ...paid,
      ...costs,
      ...(concentration ? [begin(concentration2024.id)] : []),
      ...(action in actions ? [begin(action)] : []),
    ],
  });
  const ways = [
    ...(ritual === 'only' ? [] : [using('use', `${LANG}.Node.Use`, LONG_ACTION, slot)]),
    ...(ritual ? [using('ritual', `${LANG}.Node.CastRitual`, LONG_RITUAL, [])] : []),
  ];

  const resolve: Operation[] = hasTarget
    ? [{ do: 'start', machine: target.id, bind: { source: 'source', target: 'target' }, forEach: 'target' }]
    : [];
  if (!described) {
    resolve.push({
      do: 'opaque',
      summary: text(`${LANG}.Opaque.Activity`, { type: activity.type }),
      provenance: from(activity.uuid),
    });
  }

  const source: MachineDefinition = {
    id: activity.uuid,
    label: text(`${LANG}.Machine.Source`),
    kind: 'activity',
    ruleset,
    roles: ['source', 'target'],
    provenance: from(activity.uuid),
    nodes: [
      { id: 'initial', type: 'initial', label: '' },
      ...(ritual === 'offered' ? [ritualOffer] : []),
      ...ways,
      ...(placed
        ? [
            {
              id: 'placing',
              type: 'state',
              label: `${LANG}.Node.Placing`,
              waitsFor: { role: 'source', for: 'placement' },
            } as const,
            {
              id: 'targeting',
              type: 'state',
              label: `${LANG}.Node.Targeting`,
              waitsFor: { role: 'source', for: 'targets' },
            } as const,
          ]
        : []),
      ...(resolve.length > 0
        ? [{ id: 'resolve', type: 'action', label: `${LANG}.Node.Resolve`, entry: resolve } as const]
        : []),
      { id: 'done', type: 'final', label: '' },
    ],
    transitions: [
      { id: 'begin', from: 'initial', to: ritual === 'offered' ? ritualOffer.id : (ways[0]?.id ?? 'done') },
      ...(ritual === 'offered' ? ritualChoice : []),
    ],
  };

  const next = resolve.length > 0 ? 'resolve' : 'done';
  for (const { id } of ways) {
    source.transitions.push({ id: `${id}.done`, from: id, to: placed ? 'placing' : next });
  }
  if (placed) {
    source.transitions.push(
      // Whoever is in the area may be chosen automatically, and can still be changed.
      { id: 'placed', from: 'placing', to: 'targeting', trigger: { event: 'area.placed', role: 'source' } },
      { id: 'skipped', from: 'placing', to: 'targeting', trigger: { event: 'area.skipped', role: 'source' } },
      { id: 'chosen', from: 'targeting', to: next, trigger: { event: 'targets.chosen', role: 'source' } },
    );
  }
  if (resolve.length > 0) source.transitions.push({ id: 'finish', from: 'resolve', to: 'done' });

  return [
    source,
    ...(hasTarget ? [target] : []),
    ...applied.map(({ effect }) => translateEffect(effect, { ruleset, concentration, text })),
    ...Object.entries(actions).map(([id, action]) => longAction(action, ruleset, id)),
    ...(concentration ? [concentration2024] : casting.length > 0 ? [longActionConcentration(casting)] : []),
  ];
}
