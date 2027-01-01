import { dnd5eEvents } from '@module/dnd5e/events';
import { midiEvents } from '@module/midi-qol/events';
import type { PlaySource } from './catalogue';
import { foundryEvents } from './foundry-events';

/**
 * Find the sources of events that work with what is installed. The only place that knows of them all.
 * @returns The sources
 */
export function availablePlaySources(): PlaySource[] {
  return [foundryEvents, dnd5eEvents, ...(game.modules.get(midiEvents.id)?.active ? [midiEvents] : [])];
}
