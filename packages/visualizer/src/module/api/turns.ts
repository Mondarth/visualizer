import type { Turn, RecordedSpending, RecordedUse } from '@module/live/record';
import type { Activity, ActiveNodes } from '@module/model/compose';
import type { MachineDefinition } from '@module/model/definition';
import type { Fact } from '@module/model/facts';
import type { RuleSet } from '@module/model/rule-sets';

/** A line of information. */
export interface Info {
  label: string;
  value: string;
}

/** What is known of a combatant's turn. */
export interface TurnInQuestion {
  /** The ID of the combatant. */
  id: string;
  actor: Actor.Implementation;
  /** What the combatant did since its latest turn began, in order. */
  uses: readonly RecordedUse[];
  /** What happened to it in that turn besides, in order. */
  events: readonly string[];
  /** What sources know it to have spent, each by itself. */
  spending: readonly RecordedSpending[];
  /** Whether its latest turn went on with an action that was begun in an earlier one. */
  continued: boolean;
  /** Whether it is its turn now. */
  current: boolean;
  /** The turn being taken now, whoever's that is. */
  now?: Turn | undefined;
  /** The change sets that are on. */
  sets: readonly RuleSet[];
}

/** A chart that a combatant's turn goes on in. */
export interface TurnChart {
  /** Identifies it among those of the combatant. */
  id: string;
  /** With only what the combatant can use. The same object for as long as that stays the same, so that it is not drawn anew. */
  machine: MachineDefinition;
  /** With what it cannot use, too. */
  whole: MachineDefinition;
  /** Where it stands. */
  active: ActiveNodes;
  /** Whether it is about the combatant's own turn, and so matters most during it. */
  ownTurn: boolean;
  /** A state that goes on between uses, if it is in one. */
  ongoing?: string;
}

/** How much of something there is to spend, and was spent. */
export interface TurnBudget {
  id: string;
  /** Its name, in the user's language. */
  label: string;
  /** The least and most that can have been spent. */
  min: number;
  max: number;
  /** How much there is to spend. */
  of: number;
  /** Whether the combatant has no use for it. */
  useless: boolean;
  /** Whether something keeps the combatant from spending what is left. */
  barred: boolean;
}

/** What a combatant used last in the turn being taken now, and where that is carried out. */
export interface LatestUse {
  use: RecordedUse;
  /** The ID of the chart. */
  chart: string;
  /** The state of the chart, and those to show it in instead if that is gone by then. */
  hosts: readonly [string, ...string[]];
  certainty: Activity;
}

/** How a combatant's turn stands, all of it in the user's language. */
export interface TurnReading {
  /** The charts, in the order to show them in. */
  charts: readonly TurnChart[];
  budgets: readonly TurnBudget[];
  /** The parts of the charts that the combatant cannot use, and why. */
  missing: readonly { id: string; label: string; reason: string }[];
  /** What else to say of it. */
  notes: readonly string[];
  /** The same, in lists. */
  lists: readonly { title: string; lines: readonly Info[] }[];
  /** What uses were made with, by their IDs. */
  ways: ReadonlyMap<string, string>;
  latest?: LatestUse;
  /**
   * Says how something that matters to a state stands now.
   * @param fact - What matters
   * @param targets - What the latest use is aimed at. Empty for whoever may not know about them
   * @returns The lines. None, if it is not known, or not for this user
   */
  inform: (fact: Fact, targets: readonly { name: string; actor: Actor.Implementation }[]) => Info[];
}

/** Something that happens to a combatant in its own turn, and that how the turn stands depends on. */
export interface TurnEvent {
  /** The ID of the event. */
  event: string;
  /** Whether it comes of a move, and did not happen if that is undone. It has to be announced with the ID of the move as its `ref`. */
  ofMove?: true;
}

/** Follows the turns of a game system. */
export interface TurnReader {
  /**
   * The charts that a reading has, by their IDs there, with their names as localization keys. The turns window offers to leave out each.
   * The first is that of the turn itself, and stands for what is used outside combat.
   */
  sections: readonly { id: string; label: string }[];
  /** The charts that change sets can add to, as they are for whoever has nothing special. */
  charts: readonly MachineDefinition[];
  /** What to record of a turn besides what is used in it. */
  events?: readonly TurnEvent[];
  /** Works out how a turn stands from what was recorded of it. */
  read: (turn: TurnInQuestion) => TurnReading;
}
