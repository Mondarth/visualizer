import type { Listen } from '@module/api/listeners';
import type { Announce } from '@module/events/catalogue';
import type { DomainEvent } from '@module/model/definitions/vocabulary-5e';
import { incapacityOf } from './incapacity';
import type { Dnd5eActor } from './types';

/** A point that Foundry's grid can measure from. */
interface Point {
  x: number;
  y: number;
  elevation: number;
}

/** Where a token is on its way, and how large it is there. */
export interface Step extends Point {
  width: number;
  height: number;
  /** How it got there, such as `walk` or `blink`. */
  action?: string;
}

/** What is read of a scene's grid. */
interface Grid {
  size: number;
  units: string;
  isGridless: boolean;
  measurePath: (points: Point[]) => { distance: number };
}

/** What is read of a token. */
interface Token extends Step {
  id: string;
  hidden: boolean;
  disposition: number;
  actor: Dnd5eActor | null;
  getSize: (data: Partial<Step>) => { width: number; height: number };
  parent: { grid: Grid; tokens: Iterable<Token> } | null;
}

interface Movement {
  id: string;
  /** The movements that this one goes on with, such as after a pause. */
  chain: string[];
  method: string;
  origin: Step;
  passed: { waypoints: Step[] };
}

interface ReachConfig {
  DND5E?: { movementUnits?: Partial<Record<string, { conversion: number }>> };
  Token?: { movement?: { actions?: Partial<Record<string, { teleport?: boolean }>> } };
}

const config = (): ReachConfig => CONFIG as unknown as ReachConfig;

/** How far anybody can reach with an Unarmed Strike, in feet. */
const UNARMED = 5;

/**
 * Find how far an actor can reach with a melee attack.
 * @param actor - The actor
 * @param units - The unit to give it in. Feet are taken to be meant, if dnd5e does not know it
 * @returns The distance
 */
export function reachOf(actor: Dnd5eActor, units: string): number {
  const feetIn = (unit: string | null | undefined): number =>
    config().DND5E?.movementUnits?.[unit ?? '']?.conversion ?? 1;
  const reaches = [...actor.items].flatMap(({ type, system }) => {
    const { attackType, equipped, range } = system;
    if (type !== 'weapon' || attackType !== 'melee' || equipped === false || !range?.reach) return [];
    return range.reach * feetIn(range.units);
  });
  return Math.max(UNARMED, ...reaches) / feetIn(units);
}

/**
 * Measure how far two tokens are apart: between the closest spaces that they take up, or without a grid between their edges.
 * @param one - A token
 * @param other - Another
 * @param grid - The grid of their scene
 * @returns The distance
 */
function distanceBetween(one: Point & Size, other: Point & Size, grid: Grid): number {
  const inset = grid.isGridless ? 0 : grid.size / 2;
  // Along one axis, from the middle of the first space to that of the last.
  const spaces = (start: number, size: number): [number, number] =>
    size < 2 * inset ? [start + size / 2, start + size / 2] : [start + inset, start + size - inset];
  const closest = (here: [number, number], there: [number, number]): [number, number] => {
    const from = Math.min(Math.max(here[0], there[0]), here[1]);
    return [from, Math.min(Math.max(from, there[0]), there[1])];
  };
  const [x, toX] = closest(spaces(one.x, one.across), spaces(other.x, other.across));
  const [y, toY] = closest(spaces(one.y, one.down), spaces(other.y, other.down));
  return grid.measurePath([
    { x, y, elevation: one.elevation },
    { x: toX, y: toY, elevation: other.elevation },
  ]).distance;
}

/** A size in pixels. */
interface Size {
  across: number;
  down: number;
}

const placeOf = (token: Token, step: Step): Point & Size => {
  const { x, y, elevation } = step;
  const { width: across, height: down } = token.getSize(step);
  return { x, y, elevation, across, down };
};

/**
 * Tell whether a token left the reach of an enemy on its way. Hidden enemies are left out: what this is shown by is there for
 * players to see, and would give them away.
 * @param token - The token
 * @param path - Where it was, from the start to the end
 * @returns Whether it did
 */
export function leavesReach(token: Token, path: readonly Step[]): boolean {
  const { grid, tokens } = token.parent ?? {};
  if (!grid || !tokens) return false;
  const places = path.map(step => placeOf(token, step));
  return [...tokens].some(foe => {
    const { actor, hidden, disposition, id } = foe;
    // Friends and foes have 1 and -1. Nobody is an enemy of whoever is neutral, and whether somebody is can be a secret.
    if (id === token.id || hidden || !actor || disposition * token.disposition !== -1) return false;
    if (incapacityOf(actor)) return false;
    const reach = reachOf(actor, grid.units);
    const there = placeOf(foe, foe);
    const within = places.map(place => distanceBetween(place, there, grid) <= reach);
    return path.some((step, position) => {
      const teleported = config().Token?.movement?.actions?.[step.action ?? '']?.teleport === true;
      return position > 0 && !teleported && within[position - 1] === true && within[position] === false;
    });
  });
}

/**
 * Announce that somebody leaves the reach of an enemy in its own turn. In another's turn, it is somebody else who moves it.
 * @param announce - Passes on what happened
 * @param listen - Listens to Foundry's hooks
 */
export function watchReach(announce: Announce<DomainEvent>, listen: Listen): void {
  listen('moveToken', (document, operation) => {
    const token = document as unknown as Token;
    const { id, chain, method, origin: from, passed } = operation as unknown as Movement;
    const { actor } = token;
    const { combat } = game;
    if (!actor || !combat?.started || combat.combatant?.actor?.uuid !== actor.uuid) return;
    if (method === 'undo' || !leavesReach(token, [from, ...passed.waypoints])) return;
    announce({
      event: 'reach.left',
      subject: actor.uuid,
      targets: [],
      certainty: 'inferred',
      // All of it is one move, however often it was paused.
      ref: chain[0] ?? id,
      data: {},
    });
  });
}
