import type { Role } from './definition';

/** Something about a participant that decides, or is changed by, how a machine goes on. */
export type Fact =
  /** A property of its data, or a budget of its turn such as `turn.actions`. */
  | { about: 'value'; role: Role; path: string }
  | { about: 'status'; role: Role; status: string }
  /** That a change set has a part in it. `label` is its name. */
  | { about: 'set'; role: Role; label: string }
  /** Which of its weapons have a mastery or property. */
  | { about: 'weapons'; role: Role; having: 'mastery' | 'property'; value: string };
