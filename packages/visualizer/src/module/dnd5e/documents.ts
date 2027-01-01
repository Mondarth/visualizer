import type { DocumentReaders } from '@module/api/documents';
import { capabilitiesOf } from './capabilities';
import { castingOf } from './casting';
import { findMachines } from './find-machines';
import { incapacityOf } from './incapacity';
import { chartsOf } from './item-charts';
import { readFact } from './read-fact';
import { multiattackOf } from './read-multiattack';
import type { Dnd5eActor, Dnd5eItem, Dnd5eMessage } from './types';
import { asDnd5eItem, featuresOf } from './types';

// Foundry's types know nothing of what dnd5e adds to its documents, so this is where they are taken for dnd5e's.
const own = (actor: Actor.Implementation): Dnd5eActor => actor as unknown as Dnd5eActor;
const ownItem = (item: Item.Implementation): Dnd5eItem => item as unknown as Dnd5eItem;

/** Reads dnd5e's items and actors. */
export const documents5e: DocumentReaders = {
  asItem: document => asDnd5eItem(document) as unknown as Item.Implementation | undefined,
  itemOf: message => (message as Partial<Dnd5eMessage>).getAssociatedItem?.(),
  identifierOf: item => ownItem(item).system.identifier ?? '',
  chartsOf: item => chartsOf(ownItem(item)),
  machinesOf: findMachines,
  readActor: actor => ({
    features: featuresOf(actor),
    capabilities: capabilitiesOf(own(actor)),
    multiattack: multiattackOf(own(actor)),
    incapacitated: incapacityOf(own(actor)) !== undefined,
    casting: castingOf(own(actor)),
  }),
  readFact: (fact, { actor, targets, ...context }) =>
    readFact(fact, {
      ...context,
      actor: own(actor),
      targets: targets.map(target => ({ name: target.name, actor: own(target.actor) })),
    }),
};
