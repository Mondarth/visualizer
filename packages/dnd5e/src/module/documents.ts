import type { DocumentReaders } from '@mondarth/visualizer-api';
import { findMachines } from './find-machines';
import { chartsOf } from './item-charts';
import type { Dnd5eItem, Dnd5eMessage } from './types';
import { asDnd5eItem } from './types';

// Foundry's types know nothing of what dnd5e adds to its items.
const ownItem = (item: Item.Implementation): Dnd5eItem => item as unknown as Dnd5eItem;

/** Reads dnd5e's items. */
export const documents5e: DocumentReaders = {
  asItem: document => asDnd5eItem(document) as unknown as Item.Implementation | undefined,
  itemOf: message => (message as Partial<Dnd5eMessage>).getAssociatedItem?.(),
  identifierOf: item => ownItem(item).system.identifier ?? '',
  chartsOf: item => chartsOf(ownItem(item)),
  machinesOf: findMachines,
};
