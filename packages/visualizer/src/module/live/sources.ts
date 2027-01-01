import { catCardRefiner } from '@module/cat/card-refiner';
import { createCardSource } from '@module/dnd5e/card-source';
import { midiCardRefiner } from '@module/midi-qol/card-refiner';
import { midiSpendingSource } from '@module/midi-qol/spending-source';
import type { Source } from './ports';

/**
 * Find the ways of observing play that work with what is installed. This is the only place that knows of them all:
 * dnd5e is always there, every module is optional, and something of our own can take the place of any of them.
 * @returns The sources
 */
export function availableSources(): Source[] {
  const refiners = [midiCardRefiner, catCardRefiner].filter(({ id }) => game.modules.get(id)?.active);
  return [createCardSource(refiners), midiSpendingSource].filter(source => source.isAvailable());
}
