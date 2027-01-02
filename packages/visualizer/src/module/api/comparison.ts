import type { Localize } from '@module/lib/localize';
import type { Observation } from '@module/model/runtime';

/**
 * What was found of one thing that was expected. Plain data, as cases can be kept. Whatever else the game system needs to put it into
 * words goes with it.
 */
export interface Finding {
  /** The UUID of the actor that it is about. */
  target: string;
  /** The states that it belongs to. The first that the chart has counts. */
  nodes: string[];
  /**
   * Set if the chart is one that an actor is only ever in one of, such as that of Concentration. It is that of the target otherwise. Its
   * value is up to the game system.
   */
  chart?: string;
  /** `explained`, if it is not what the chart says, for a known reason. `unknown`, if that cannot be told. */
  result: 'expected' | 'explained' | 'differs' | 'unknown';
}

/** What was used, or happened, and what was found about it. Plain data. Whatever else goes with it is kept, too. */
export interface Case {
  /** The same for as long as it is about the same. */
  id: string;
  /** When it was first noticed, in ISO 8601. */
  at: string;
  /** The name of what was used, or nothing if that is not known. */
  item: string;
  /** The name of whoever used it, or nothing if that is not known. */
  source: string;
  /** The names of all actors that the findings are about, by UUID. */
  names: Record<string, string>;
  findings: Finding[];
}

/** Finds the words for what was found. */
export interface Words {
  text: Localize;
  /** Names an actor, by its UUID. A report names nobody, so a description has to take every name from here. */
  nameOf: (actor: string) => string;
}

/** Whom a finding is about, and both sides of it with the reasons. */
export interface DescribedFinding {
  label: string;
  value: string;
}

/**
 * Compares what comes of play with what the game system leads one to expect. Only ever asked on a GM's client, and nothing of it leaves
 * that.
 */
export interface Comparison {
  /** Takes in something that happened. */
  hear: (observation: Observation) => void;
  /** Finds what came of a use, by the ID of its chat card. */
  of: (card: string) => Finding[];
  /** Finds all cases in which something differs, the most recent first. */
  differing: () => Case[];
  /** Calls a function each time that either can have changed. Returns what stops that. */
  watch: (changed: () => void) => () => void;
  /** Puts a finding into words, also one that was kept earlier. */
  describe: (finding: Finding, words: Words) => DescribedFinding;
  /** Finds the UUIDs of all actors that a finding names. */
  actorsIn: (finding: Finding) => string[];
  /** The IDs of the modules that have a part in what is compared. A report gives their versions. */
  modules: readonly string[];
}
