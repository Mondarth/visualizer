import type { Provenance, Role, Wait } from './definition';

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
  /** The ID of an event in the vocabulary. */
  event: string;
  /** The UUID of the actor that did it, or that it happened to. */
  subject: string;
  /** The UUIDs of the actors it was aimed at. */
  targets: string[];
  /** The ID of the chat card of the activity that it is part of. */
  card?: string;
  /** Whether not everybody may see it, such as a roll made for the GM alone. */
  hidden?: true;
  certainty: Certainty;
  provenance: Provenance;
  moment?: CombatMoment;
  /** What a guard or operand can read as `{ event: … }`. What is not known is left out. */
  data: Record<string, unknown>;
  /**
   * What may be the case besides, such as each feature that an attack can have come from. A machine tries them all, and goes by `data`
   * alone if none explains what happened.
   */
  alternatives?: Record<string, unknown>[];
}

/**
 * One way in which a machine can stand. It has several while something that decides between them is not known.
 */
export interface Configuration {
  /** The IDs of the active nodes, with all that enclose them, in the order of the definition. */
  active: string[];
  /** What the machine keeps count of by itself, such as `self/turn/attacks`. `null`, if that is not known. */
  values: Record<string, unknown>;
}

/** A transition that a machine took. */
export interface TraceEntry {
  transition: string;
  /** Whether it was surely taken. */
  certain: boolean;
  /** What triggered it, unless it followed from the one before. */
  event?: string;
  /** Where that was read, such as the UUID of a chat message. */
  ref?: string;
}

/** A definition at work, with its roles bound to real participants. */
export interface MachineInstance {
  id: string;
  definition: string;
  /** The UUIDs of the actors in each role. */
  participants: Record<Role, string[]>;
  /** Whether it was surely started. */
  certain: boolean;
  /** Every way in which it can stand. Never empty. */
  possible: Configuration[];
  /** Set once there were too many ways to keep them all. */
  incomplete?: true;
  /** The ID of the instance that started this one. */
  startedBy?: string;
  trace: TraceEntry[];
}

/** Machines that belong together: the one that was begun, and all those started by it. Plain data, so it can be stored. */
export interface Run {
  instances: MachineInstance[];
}

/** Somebody who has to act for a machine to go on. */
export interface PendingWait extends Wait {
  /** The ID of the instance. */
  instance: string;
  /** The ID of the node that waits. */
  node: string;
  /** The UUIDs of the actors in that role. */
  participants: string[];
  certain: boolean;
}
