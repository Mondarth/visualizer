import type { Blocks } from './blocks';
import type { Comparison } from './comparison';
import type { DocumentReaders } from './documents';
import type { RuleSet } from './rule-sets';
import type { Castings, Listen, PlaySource, Source } from './sources';
import type { TurnReader } from './turns';
import type { UseReader } from './uses';

/** All that a module describes of a game system. */
export interface GameSystem {
  /** The ID of Foundry's package for it, such as `dnd5e`. */
  system: string;
  /** The vocabulary, formulas and rules, for each edition of the game. */
  blocks: readonly Blocks[];
  /** The change sets that come with it. All of them are off until a GM turns them on. */
  sets: readonly RuleSet[];
  /** Name what happens in play, for charts to follow. */
  events: readonly PlaySource[];
  /** Observe what is used and spent. */
  sources: readonly Source[];
  /** Read its items. */
  documents: DocumentReaders;
  /** Follows the turns of a combat. */
  turns: TurnReader;
  /** Knows the charts of what is used. */
  uses: UseReader;
  /** Compares what comes of play with what is expected. Without it, a GM is not offered that. */
  comparison?: Comparison;
  /** Acts on what is made to wait for its last turn. */
  castings?: Castings;
  /** Starts whatever else it does. Called once the game is ready, and each time the module is loaded again. */
  start?: (listen: Listen) => void;
}
