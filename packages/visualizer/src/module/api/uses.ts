import type { RecordedRun } from '@module/live/record';
import type { Activity } from '@module/model/compose';
import type { MachineDefinition, Wait } from '@module/model/definition';
import type { Observation, Run } from '@module/model/runtime';

/** The charts of something that an actor used, and where they stand. */
export interface FollowedUse extends RecordedRun {
  definitions: readonly MachineDefinition[];
}

/** How far an action that takes several turns has got. */
export interface Progress {
  /** The number of turns whose Action it took. */
  taken: number;
  of: number;
  /** Whether it still goes on, as far as is known. */
  underway: boolean;
  /** Whether it is complete, as far as is known. */
  complete: boolean;
  /** Whether the Action of its last turn may have gone to something else. */
  abandoned: boolean;
}

/** Where charts stand: the active nodes by the IDs they have when nested, and the one that shows best what is going on. */
export interface Standing {
  active: Map<string, Activity>;
  focus?: string;
}

/** Knows the charts that a game system makes for what is used, where that takes more than the charts themselves say. */
export interface UseReader {
  /**
   * Tells whether an event is about a chart, where the actor alone does not say so: it can be under several effects, and roll for
   * several things.
   * @param use - The charts that it is one of
   * @param definition - The chart
   * @param observation - The event
   * @returns Whether it is
   */
  concerns: (use: FollowedUse, definition: MachineDefinition, observation: Observation) => boolean;
  /** Reads how far an action that takes several turns has got. Nothing, if there is none in the run. */
  progressOf: (run: Run) => Progress | undefined;
  /** Tells whether what was made to wait for its last turn is only waiting to be used now. */
  isReady: (run: Run) => boolean;
  /** Works out where charts stand without a run of them, going by what the use waits for. Nothing, once it is done. */
  standingOf: (machines: readonly MachineDefinition[], waitsFor: Wait | undefined) => Standing;
}
