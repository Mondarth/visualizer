import type { DomainEvent, Provenance, Role, Wait } from './definition';

/**
 * How far an observation can be trusted: `recorded` was read from stored state, `inferred` was deduced from something
 * else that happened.
 */
export type Certainty = 'recorded' | 'inferred';

/** The turn something happened in, whoever's that was. */
export interface CombatMoment {
  combat: string;
  round: number;
  /** The ID of the combatant whose turn it was. */
  combatant: string;
}

/** What an adapter reports: something happened in play, in the terms of the game. */
export interface Observation {
  event: DomainEvent;
  /** The UUID of the actor that did it, or that it happened to. */
  subject: string;
  /** The UUIDs of the actors it was aimed at. */
  targets: string[];
  /** The ID of the chat card of the activity that it is part of. */
  card?: string;
  certainty: Certainty;
  provenance: Provenance;
  moment?: CombatMoment;
  /** What a guard or operand can read as `{ event: … }`. What is not known is left out. */
  data: Record<string, unknown>;
}

/** A value altered while a machine ran. */
export interface RecordedChange {
  /** The UUID of the document or roll changed. */
  target: string;
  path: string;
  before: unknown;
  after: unknown;
  /** Why, such as the effect that granted advantage. */
  reason?: string;
}

/** One step a machine took. A guard that could not be evaluated is `unknown`, never assumed. */
export interface TraceEntry {
  transition: string;
  guard: 'passed' | 'unknown' | 'none';
  observation?: Observation;
  changes: RecordedChange[];
}

/**
 * A person who has yet to act. Kept apart from the active nodes, because another module can stop an activity to ask
 * something that its definition knows nothing of.
 */
export interface PendingWait extends Wait {
  /** What is being asked, where it can be read: "Use Savage Attacker?". */
  prompt?: string;
  certainty: Certainty;
  provenance: Provenance;
}

/** A definition at work, with its roles bound to real participants. */
export interface MachineInstance {
  id: string;
  definition: string;
  participants: Record<Role, string[]>;
  /** The active nodes: several, when in parallel regions. */
  active: string[];
  /** Everybody being waited for. */
  waiting: PendingWait[];
  /** The instance that started this one. */
  startedBy?: string;
  trace: TraceEntry[];
}
