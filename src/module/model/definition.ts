/**
 * The vocabulary for describing how an activity, effect or turn behaves: statecharts whose guards, triggers and
 * operations are data rather than code, so that they can be drawn, matched against what is observed in play, edited,
 * and eventually run. Definitions are plain JSON values and know nothing of Foundry VTT: adapters translate.
 */

export type Ruleset = '2014' | '2024';

/** A participant in a machine, such as `source`, `target` or `self`. Bound to a real actor in each running instance. */
export type Role = string;

/** Where part of a definition came from, so that a mapped element can be traced to what it was mapped from. */
export interface Provenance {
  origin: 'rules' | 'foundry' | 'dnd5e' | 'midi-qol' | 'dae' | 'cat' | 'chris-premades' | 'user';
  /** A page, UUID, flag key or macro name within the origin. */
  ref: string;
}

/**
 * Behaviour that exists only as code, such as a macro. It can be shown and observed around, but not evaluated or edited
 * structurally: the honest answer for what an adapter cannot translate.
 */
export interface Opaque {
  summary: string;
  provenance: Provenance;
}

export type Operand =
  | { value: string | number | boolean }
  /** A property of a participant's data. */
  | { role: Role; path: string }
  /** A property of the event that triggered the transition, or of the roll being modified. */
  | { event: string }
  /** A property of the earlier attack that unlocked this one. Only means something for attack grants. */
  | { unlock: string }
  | { formula: string };

export type Expression =
  | { op: 'all' | 'any'; of: Expression[] }
  | { op: 'not'; of: Expression }
  | { op: 'compare'; left: Operand; is: '=' | '!=' | '<' | '<=' | '>' | '>='; right: Operand }
  | { op: 'includes'; list: Operand; value: Operand }
  | { op: 'hasStatus'; role: Role; status: string }
  | ({ op: 'opaque' } & Opaque);

/** Something that happens in play, named in the terms of the game. Adapters map hooks and document changes to these. */
export type DomainEvent =
  | 'turn.start'
  | 'turn.end'
  | 'activity.use'
  | 'movement'
  | 'object.interact'
  | 'area.placed'
  /** Nobody is going to place it, whether that was decided beforehand or while placing it. */
  | 'area.skipped'
  | 'targets.chosen'
  | 'roll.attack'
  | 'roll.save'
  | 'roll.damage'
  /** From a chat message that is known. `damage.taken` tells of any loss of Hit Points. */
  | 'damage.applied'
  | 'damage.taken'
  | 'healing.received'
  | 'status.gained'
  | 'concentration.start'
  /** Whoever concentrates lost Hit Points. */
  | 'concentration.damaged'
  /** Somebody is asked for a save to keep Concentration. */
  | 'save.requested'
  | 'effect.applied'
  | 'effect.removed'
  | 'machine.ended'
  | 'duration.expired';

export interface Trigger {
  event: DomainEvent;
  /** The participant the event must happen to. Any, if left out. */
  role?: Role;
  /** For `machine.ended`: the definition whose instance ended. */
  machine?: string;
}

export type RollKind = 'attack' | 'save' | 'check' | 'damage' | 'initiative';

export type RollModifier =
  { kind: 'advantage' | 'disadvantage' | 'critical' | 'autoFail' | 'autoSucceed' } | { kind: 'bonus'; formula: string };

export type Operation =
  /** Use up part of a budget or resource. */
  | { do: 'spend'; role: Role; resource: string; amount: Operand }
  /** Ask a participant for a roll. Its result arrives as an event. */
  | { do: 'roll'; role: Role; roll: RollKind; ability?: string; dc?: Operand }
  /** Alter rolls made by, or against, a participant. */
  | { do: 'modifyRoll'; role: Role; as: 'roller' | 'target'; roll: RollKind; when?: Expression; modifier: RollModifier }
  | {
      do: 'change';
      role: Role;
      path: string;
      mode: 'add' | 'multiply' | 'override' | 'upgrade' | 'downgrade';
      value: Operand;
    }
  | { do: 'damage'; role: Role; amount: Operand; type: string }
  /** Start another machine. `forEach` starts one for each participant bound to that role. */
  | { do: 'start'; machine: string; bind: Record<Role, Role>; forEach?: Role }
  | ({ do: 'opaque' } & Opaque);

/**
 * Something the game cannot do by itself, so that everything stops until a person has done it. Distinct from waiting for
 * an event, such as the end of a turn, which comes without anybody having to act.
 */
export interface Wait {
  /** Who has to act: whoever controls this participant. */
  role: Role;
  /**
   * - `roll`: roll to attack, or to save
   * - `damage`: roll damage or healing
   * - `placement`: place an area on the scene
   * - `targets`: choose who is affected
   * - `choice`: answer a question, such as whether to use a feature
   * - `application`: apply damage or effects from a chat card
   */
  for: 'roll' | 'damage' | 'placement' | 'targets' | 'choice' | 'application';
}

export interface MachineNode {
  id: string;
  type: 'initial' | 'final' | 'state' | 'parallel' | 'region' | 'action' | 'decision';
  label: string;
  /** The enclosing `state`, `parallel` or `region` node. */
  parent?: string;
  /** On a `state`: what is needed from whom to leave it. */
  waitsFor?: Wait;
  entry?: Operation[];
  /** In force for as long as the node is active, and undone when it is left: what an active effect's changes are. */
  while?: Operation[];
  exit?: Operation[];
  provenance?: Provenance;
}

export interface Transition {
  id: string;
  from: string;
  to: string;
  /** Taken as soon as `from` completes, if left out. */
  trigger?: Trigger;
  guard?: Expression;
  /** What happens as the transition is taken. */
  operations?: Operation[];
  provenance?: Provenance;
}

export interface MachineDefinition {
  id: string;
  label: string;
  /** `activity` runs to completion; `effect` persists on a participant; `lifecycle` belongs to a combatant or turn. */
  kind: 'activity' | 'effect' | 'lifecycle';
  ruleset: Ruleset;
  roles: Role[];
  nodes: MachineNode[];
  transitions: Transition[];
  provenance: Provenance;
}
