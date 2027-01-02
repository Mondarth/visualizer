/**
 * The vocabulary for describing how an activity, effect or turn behaves: charts whose guards, triggers and
 * operations are data rather than code, so that they can be drawn, matched against what is observed in play, edited,
 * and eventually run. Definitions are plain JSON values and know nothing of Foundry VTT: adapters translate.
 */

/** The ID of the vocabulary that a definition is written in, such as `2024`. */
export type Ruleset = string;

/** A participant in a machine, such as `source`, `target` or `self`. Bound to a real actor in each running instance. */
export type Role = string;

/** Where part of a definition came from, so that a mapped element can be traced to what it was mapped from. */
export interface Provenance {
  origin: string;
  /** A page, UUID, flag key or macro name within the origin. For a change set, its name. */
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
  /** Worked out with the values of the vocabulary. Anything else, such as dice, can only be shown. */
  | { formula: string }
  /** The ID of a formula of the rules. */
  | { calculated: string };

export type Expression =
  | { op: 'all' | 'any'; of: Expression[] }
  | { op: 'not'; of: Expression }
  | { op: 'compare'; left: Operand; is: '=' | '!=' | '<' | '<=' | '>' | '>='; right: Operand }
  | { op: 'includes'; list: Operand; value: Operand }
  | { op: 'hasStatus'; role: Role; status: string }
  /** Whether one of the events remembered under a path meets a condition, which reads that event as `unlock`. */
  | {
      op: 'recalled';
      role: Role;
      path: string;
      where: Expression;
      /** Whether it is about an event still to come, of which nothing is known, rather than the present one. */
      later?: true;
    }
  | ({ op: 'opaque' } & Opaque);

export interface Trigger {
  /** The ID of an event in the vocabulary, named in the terms of the game. */
  event: string;
  /** The participant the event must happen to. Any, if left out. */
  role?: Role;
  /** For `machine.ended`: the definition whose instance ended. */
  machine?: string;
}

/** The ID of a roll in the vocabulary, such as `attack`. */
export type RollKind = string;

export type RollModifier =
  { kind: 'advantage' | 'disadvantage' | 'critical' | 'autoFail' | 'autoSucceed' } | { kind: 'bonus'; formula: string };

export type Operation =
  /** Use up part of a budget or resource of the vocabulary, or of a value found by its path. */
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
  /** Note some properties of the event, for a guard to look back at. */
  | { do: 'remember'; role: Role; path: string; properties: string[] }
  | { do: 'forget'; role: Role; path: string }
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
  /** What happens as the transition is taken. It cannot be, if it spends more than the machine has counted. */
  operations?: Operation[];
  /**
   * Whether taking it accounts for the event. Ways for the machine to stand in which nothing does are given up, if there are others
   * in which something does.
   */
  explains?: true;
  provenance?: Provenance;
}

export interface MachineDefinition {
  id: string;
  label: string;
  /** `activity` runs to completion; `effect` persists on a participant; `lifecycle` belongs to a combatant or turn. */
  kind: 'activity' | 'effect' | 'lifecycle';
  /** Whether a participant is only ever in one of it, so that beginning another ends it. */
  single?: true;
  ruleset: Ruleset;
  roles: Role[];
  nodes: MachineNode[];
  transitions: Transition[];
  provenance: Provenance;
}
