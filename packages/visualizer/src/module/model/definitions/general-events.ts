import type { EventEntry } from '../vocabulary';

const label = (id: string): string => `MONDARTH-VISUALIZER.Event.${id}`;

/** What can happen in any game: turns, movement, areas, targets, effects, time, and what machines tell each other. */
export const generalEvents = [
  { id: 'turn.start', label: label('turn-start') },
  { id: 'turn.end', label: label('turn-end') },
  { id: 'movement', label: label('movement') },
  { id: 'object.interact', label: label('object-interact') },
  { id: 'activity.use', label: label('activity-use') },
  { id: 'area.placed', label: label('area-placed') },
  // Nobody is going to place it, whether that was decided beforehand or while placing it.
  { id: 'area.skipped', label: label('area-skipped') },
  { id: 'targets.chosen', label: label('targets-chosen') },
  { id: 'status.gained', label: label('status-gained') },
  { id: 'effect.applied', label: label('effect-applied') },
  { id: 'effect.removed', label: label('effect-removed') },
  { id: 'duration.expired', label: label('duration-expired') },
  { id: 'machine.ended', label: label('machine-ended'), synthetic: true },
] as const satisfies readonly EventEntry[];

/** The ID of something that can happen in any game. */
export type GeneralEvent = (typeof generalEvents)[number]['id'];
