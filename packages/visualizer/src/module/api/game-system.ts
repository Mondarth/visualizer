import type { Care, Remnant } from '@module/compare/concentration';
import type { Judgement } from '@module/compare/compare';
import type { Notes } from '@module/compare/evidence';
import type { PlaySource } from '@module/events/catalogue';
import type { Castings, Source } from '@module/live/ports';
import type { Blocks } from '@module/model/blocks';
import type { RuleSet } from '@module/model/rule-sets';
import type { DocumentReaders } from './documents';
import type { Listen } from './listeners';
import type { TurnReader } from './turns';
import type { UseReader } from './uses';

/** Reads what the comparison needs to know of the game at the moment. */
export interface ComparisonReaders extends Notes {
  /** What a module that automates play decided about a card, if there is one. */
  judge?: (card: string) => Judgement | undefined;
  /** What is seen to about Concentration without anybody having to do it. */
  careOf: () => Care;
  /** Finds what effects that are gone left behind. */
  remnantsOf: (effects: readonly string[]) => Remnant[];
  /** Names a type of damage. */
  damageTypeName: (type: string) => string;
}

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
  comparison: ComparisonReaders;
  /** Acts on what is made to wait for its last turn. */
  castings?: Castings;
  /** Starts whatever else it does. Called once the game is ready, and each time the module is loaded again. */
  start?: (listen: Listen) => void;
}
