import type { RecordedUse, TurnReport } from './record';
import type { OUTSIDE } from './record';
import type { Observation } from './runtime';

/** What a source works with. */
export interface Sink {
  /** Report something about the current combat, or about what is done outside combat. */
  report: (report: TurnReport, place?: typeof OUTSIDE) => void;
  /** What is recorded of the current combat and outside combat, for picking up where the source left off before a reload. */
  recorded: () => RecordedUse[];
}

/**
 * Observes play in one particular way, such as through dnd5e's chat cards, and reports it in this module's terms. Each
 * thing that happens must be reported by one client only: the one that did it.
 */
export interface Source {
  /** The ID of the package it reads. */
  id: string;
  /** Begin. Whatever it listens to has to go through `listen`, so that it can be stopped. */
  start: (sink: Sink, listen: Listen) => void;
}

/** Acts on what somebody takes several turns for, if the module makes that wait for the last of them. */
export interface Castings {
  /** All its turns are taken, so it is to be used. `actor`: the UUID of whoever does it. `id`: that of its effect. */
  complete: (actor: string, id: string) => void;
  /** It failed, or was given up. */
  end: (actor: string, id: string) => void;
}

/**
 * What a source announces. The catalogue adds when it happened, unless the source knows better. A source can name the events that it
 * knows of, for the compiler to check them.
 */
export type Announcement<Event extends string = string> = Omit<Observation, 'provenance' | 'event'> & {
  event: Event;
  ref: string;
};

/** Passes on that something happened. */
export type Announce<Event extends string = string> = (announcement: Announcement<Event>) => void;

/**
 * Recognizes what happens in play from the signals of one package. Only signals that reach every client are used, so that
 * whichever client watches learns the same, whoever did it. An event must be announced by one source alone.
 */
export interface PlaySource<Event extends string = string> {
  /** The package whose signals it reads. */
  id: string;
  /** Begin. Whatever it listens to has to go through `listen`, so that it can be stopped. */
  start: (announce: Announce<Event>, listen: Listen) => void;
}

/** Listens to one of Foundry's hooks, until the game system is loaded again. Takes what `Hooks.on` takes. */
export type Listen = <K extends Hooks.HookName>(hook: K, heard: Hooks.Function<K>) => void;
