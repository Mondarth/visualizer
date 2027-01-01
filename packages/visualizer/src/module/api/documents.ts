import type { Localize } from '@module/lib/localize';
import type { TurnState } from '@module/live/turn-state';
import type { MachineDefinition } from '@module/model/definition';
import type { Budget, Capability } from '@module/model/definitions/vocabulary-5e';
import type { Fact } from '@module/model/facts';
import type { Casting } from '@module/model/grants';
import type { MultiattackPlan } from '@module/model/multiattack';
import type { ChangedAmount } from '@module/model/rule-sets';

/** One thing that can be done with an item, as its window shows it. */
export interface ItemCharts {
  /** Identifies it among those of the item. */
  id: string;
  name: string;
  /** Its machines, the source's own first. */
  machines: readonly MachineDefinition[];
  /** What a person should know of it, such as that a change set applies. */
  note?: string;
}

/** What an actor can do in its turn. */
export interface ActorReading {
  /** The identifiers of its features and other items. */
  features: ReadonlySet<string>;
  /** What its equipment, spells and activities make possible. */
  capabilities: ReadonlySet<Capability>;
  /** What its Multiattack allows, if it has one. */
  multiattack?: MultiattackPlan | undefined;
  /** Whether something keeps it from acting. */
  incapacitated: boolean;
  /** What it can cast spells with. */
  casting: Casting;
}

/** A line of information. */
export interface Info {
  label: string;
  value: string;
}

/** Who and what facts are read from. */
export interface FactContext {
  actor: Actor.Implementation;
  state: TurnState;
  /** What the actor's latest use is aimed at. Empty for whoever may not know about them. */
  targets: readonly { name: string; actor: Actor.Implementation }[];
  /** What change sets change, by the ID of the budget. */
  changed?: Partial<Record<Budget, ChangedAmount>>;
  text: Localize;
}

/** Where to find an activity: the UUID of its item, and its own ID. */
export interface ActivityAddress {
  item: string;
  id: string;
}

/** How an activity is used. */
export interface Circumstances {
  /** Whether that is in combat. Without turns nothing counts those that it takes. True, if left out. */
  inTurns?: boolean;
  /** Whether it is made to wait for the last of them. False, if left out. */
  held?: boolean;
}

/** Reads the items and actors of a game system. Only it knows how their data is arranged. */
export interface DocumentReaders {
  /** Views a document as an item that there are charts of. Nothing, if it is none. */
  asItem: (document: unknown) => Item.Implementation | undefined;
  /** Finds the item that a chat message is about. */
  itemOf: (message: unknown) => unknown;
  /** Says what the game system calls an item, whatever its name. Empty, if it has no word for it. */
  identifierOf: (item: Item.Implementation) => string;
  /** Makes the charts of all that can be done with an item. */
  chartsOf: (item: Item.Implementation) => Promise<readonly ItemCharts[]>;
  /** Makes the charts of an activity that is used, the source's own first. None, if it is no longer there. */
  machinesOf: (activity: ActivityAddress, circumstances?: Circumstances) => Promise<readonly MachineDefinition[]>;
  readActor: (actor: Actor.Implementation) => ActorReading;
  /** Says how something that matters to a state stands now. No lines, if it is not known or not for this user. */
  readFact: (fact: Fact, context: FactContext) => Info[];
}
