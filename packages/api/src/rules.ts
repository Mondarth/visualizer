import type { Expression, Operand, Provenance } from './definition';

/*
 * Rules answer the questions of a vocabulary, such as what an attack costs. A rule never says when it is asked: that is up to
 * charts, and to whatever works out what was seen.
 */

/** What decides which rules an actor has. */
export interface Abilities {
  /** The identifiers of its features. */
  features: ReadonlySet<string>;
  /** What it can do besides, in the terms of the vocabulary. Nothing is ruled out, if left out. */
  capabilities?: ReadonlySet<string> | undefined;
}

/** Who has a rule. Everybody, if it is empty. */
export interface Scope {
  /** The identifier of the feature that brings it. */
  feature?: string;
  /** The capability that it is of no use without. */
  needs?: string;
}

export interface Rule {
  id: string;
  label: string;
  /** What it is about, such as one way to attack. */
  about: readonly string[];
  scope?: Scope;
  /** What it applies to. */
  when?: Expression;
  /** An earlier event that it depends on: `when` reads that one, and `answering` says how questions about it were answered. */
  unlockedBy?: { when: Expression; answering?: Readonly<Record<string, string | number | boolean>> };
  /** Present if whoever has it chooses each time whether to use it. */
  optional?: { limit?: 'turn' };
  /** Its answers, by the ID of the question. They come together: nobody can have one without the others. */
  gives: Readonly<Record<string, Operand>>;
  provenance: Provenance;
}

/** An answer, and how it was reached. */
export interface Answer {
  /** Nothing, if it is not known. */
  value: unknown;
  /** The rules that gave it. None, if it is what holds without any. */
  from: Rule[];
}

/**
 * Work out whether an actor can use a rule.
 * @param scope - Who has it
 * @param abilities - What the actor has
 * @returns Whether it can
 */
export function isWithin(scope: Scope | undefined, abilities: Abilities): boolean {
  const { feature, needs } = scope ?? {};
  const { features, capabilities } = abilities;
  if (feature !== undefined && !features.has(feature)) return false;
  return needs === undefined || capabilities === undefined || capabilities.has(needs);
}
