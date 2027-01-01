import type { MachineDefinition } from '@module/model/definition';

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

/** Reads the items of a game system. Only it knows how their data is arranged. */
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
}
