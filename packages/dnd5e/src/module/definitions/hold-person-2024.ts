import type { Expression, MachineDefinition, Operand } from '@mondarth/visualizer-api';
import { CONCENTRATION_DC } from '@dnd5e/definitions/formulas-5e';

const saveFailed: Expression = { op: 'compare', left: { event: 'success' }, is: '=', right: { value: false } };
const saveSucceeded: Expression = { op: 'compare', left: { event: 'success' }, is: '=', right: { value: true } };
const spellSaveDc: Operand = { role: 'source', path: 'system.attributes.spell.dc' };

/** Casting the spell: the source's side. It ends once each target has saved; what lasts is in the machines it starts. */
export const holdPerson2024: MachineDefinition = {
  id: 'hold-person-2024',
  label: 'Hold Person',
  kind: 'activity',
  ruleset: '2024',
  roles: ['source', 'target'],
  provenance: { origin: 'dnd5e', ref: 'Compendium.dnd5e.spells24.Item.phbsplHoldPerson' },
  nodes: [
    { id: 'initial', type: 'initial', label: '' },
    {
      id: 'cast',
      type: 'action',
      label: 'Cast',
      entry: [
        { do: 'spend', role: 'source', resource: 'spellSlots', amount: { value: 1 } },
        { do: 'start', machine: 'concentration-2024', bind: { source: 'source' } },
      ],
    },
    {
      id: 'resolve',
      type: 'action',
      label: 'Each target resists',
      entry: [
        {
          do: 'start',
          machine: 'hold-person-2024.target',
          bind: { source: 'source', target: 'target' },
          forEach: 'target',
        },
      ],
    },
    { id: 'done', type: 'final', label: 'Cast' },
  ],
  transitions: [
    { id: 'begin', from: 'initial', to: 'cast' },
    { id: 'choose', from: 'cast', to: 'resolve' },
    { id: 'finish', from: 'resolve', to: 'done' },
  ],
};

/** The spell on one target: its first save, and the effect it is under until something ends it. */
export const holdPersonTarget2024: MachineDefinition = {
  id: 'hold-person-2024.target',
  label: 'Hold Person: target',
  kind: 'effect',
  ruleset: '2024',
  roles: ['source', 'target'],
  provenance: { origin: 'rules', ref: 'XPHB, Hold Person' },
  nodes: [
    { id: 'initial', type: 'initial', label: '' },
    {
      id: 'resisting',
      type: 'state',
      label: 'Resisting',
      waitsFor: { role: 'target', for: 'roll' },
      entry: [{ do: 'roll', role: 'target', roll: 'save', ability: 'wis', dc: spellSaveDc }],
    },
    {
      id: 'held',
      type: 'state',
      label: 'Held',
      // The Paralyzed condition, and the Incapacitated condition it includes.
      while: [
        { do: 'change', role: 'target', path: 'statuses', mode: 'add', value: { value: 'paralyzed' } },
        { do: 'change', role: 'target', path: 'statuses', mode: 'add', value: { value: 'incapacitated' } },
        {
          do: 'change',
          role: 'target',
          path: 'system.attributes.movement.walk',
          mode: 'override',
          value: { value: 0 },
        },
        ...(['str', 'dex'] as const).map(ability => ({
          do: 'modifyRoll' as const,
          role: 'target',
          as: 'roller' as const,
          roll: 'save' as const,
          when: { op: 'compare', left: { event: 'ability' }, is: '=', right: { value: ability } } satisfies Expression,
          modifier: { kind: 'autoFail' as const },
        })),
        { do: 'modifyRoll', role: 'target', as: 'target', roll: 'attack', modifier: { kind: 'advantage' } },
        {
          do: 'modifyRoll',
          role: 'target',
          as: 'target',
          roll: 'attack',
          when: {
            op: 'all',
            of: [
              { op: 'compare', left: { event: 'hit' }, is: '=', right: { value: true } },
              { op: 'compare', left: { event: 'distance' }, is: '<=', right: { value: 5 } },
            ],
          },
          modifier: { kind: 'critical' },
        },
      ],
    },
    {
      id: 'struggling',
      type: 'state',
      label: 'Repeating the save',
      parent: 'held',
      waitsFor: { role: 'target', for: 'roll' },
      entry: [{ do: 'roll', role: 'target', roll: 'save', ability: 'wis', dc: spellSaveDc }],
    },
    { id: 'held.initial', type: 'initial', label: '', parent: 'held' },
    { id: 'paralyzed', type: 'state', label: 'Paralyzed', parent: 'held' },
    { id: 'free', type: 'final', label: 'Free' },
  ],
  transitions: [
    { id: 'begin', from: 'initial', to: 'resisting' },
    {
      id: 'resist',
      from: 'resisting',
      to: 'free',
      trigger: { event: 'roll.save', role: 'target' },
      guard: saveSucceeded,
    },
    {
      id: 'succumb',
      from: 'resisting',
      to: 'held',
      trigger: { event: 'roll.save', role: 'target' },
      guard: saveFailed,
    },
    { id: 'held.begin', from: 'held.initial', to: 'paralyzed' },
    { id: 'struggle', from: 'paralyzed', to: 'struggling', trigger: { event: 'turn.end', role: 'target' } },
    {
      id: 'still-held',
      from: 'struggling',
      to: 'paralyzed',
      trigger: { event: 'roll.save', role: 'target' },
      guard: saveFailed,
    },
    {
      id: 'break-free',
      from: 'struggling',
      to: 'free',
      trigger: { event: 'roll.save', role: 'target' },
      guard: saveSucceeded,
    },
    // From the source's side: whatever ends concentration, including its duration, frees the target.
    {
      id: 'released',
      from: 'held',
      to: 'free',
      trigger: { event: 'machine.ended', role: 'source', machine: 'concentration-2024' },
      provenance: { origin: 'dnd5e', ref: 'flags.dnd5e.dependentOn' },
    },
  ],
};

/** Concentration on any spell. It belongs to the source, and what it sustains waits for it to end. */
export const concentration2024: MachineDefinition = {
  id: 'concentration-2024',
  label: 'MONDARTH-VISUALIZER-DND5E.Machine.Concentration',
  kind: 'effect',
  single: true,
  ruleset: '2024',
  roles: ['source'],
  provenance: { origin: 'rules', ref: 'XPHB, Concentration' },
  nodes: [
    { id: 'initial', type: 'initial', label: '' },
    // Encloses the save, so that what ends concentration outright does so even while a save is pending.
    { id: 'active', type: 'state', label: 'MONDARTH-VISUALIZER-DND5E.Node.Active' },
    { id: 'active.initial', type: 'initial', label: '', parent: 'active' },
    { id: 'concentrating', type: 'state', label: 'MONDARTH-VISUALIZER-DND5E.Node.Concentrating', parent: 'active' },
    {
      id: 'tested',
      type: 'state',
      label: 'MONDARTH-VISUALIZER-DND5E.Node.KeepingConcentration',
      parent: 'active',
      waitsFor: { role: 'source', for: 'roll' },
      entry: [
        {
          do: 'roll',
          role: 'source',
          roll: 'save',
          ability: 'con',
          dc: { calculated: CONCENTRATION_DC },
        },
      ],
    },
    { id: 'ended', type: 'final', label: 'MONDARTH-VISUALIZER-DND5E.Node.Ended' },
  ],
  transitions: [
    { id: 'begin', from: 'initial', to: 'active' },
    { id: 'active.begin', from: 'active.initial', to: 'concentrating' },
    { id: 'damaged', from: 'concentrating', to: 'tested', trigger: { event: 'damage.taken', role: 'source' } },
    {
      id: 'kept',
      from: 'tested',
      to: 'concentrating',
      trigger: { event: 'roll.save', role: 'source' },
      guard: saveSucceeded,
    },
    { id: 'broken', from: 'tested', to: 'ended', trigger: { event: 'roll.save', role: 'source' }, guard: saveFailed },
    {
      id: 'incapacitated',
      from: 'active',
      to: 'ended',
      trigger: { event: 'status.gained', role: 'source' },
      guard: { op: 'hasStatus', role: 'source', status: 'incapacitated' },
    },
    { id: 'replaced', from: 'active', to: 'ended', trigger: { event: 'concentration.start', role: 'source' } },
    { id: 'expired', from: 'active', to: 'ended', trigger: { event: 'duration.expired', role: 'source' } },
    // Whoever concentrates can stop at any time.
    { id: 'stopped', from: 'active', to: 'ended', trigger: { event: 'effect.removed', role: 'source' } },
  ],
};
