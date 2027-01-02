import type { Announcement } from '@mondarth/visualizer-api';
import { beforeEach, describe, expect, test } from 'vitest';

import { leavesReach, reachOf, watchReach } from '@module/dnd5e/reach';
import type { Step } from '@module/dnd5e/reach';
import { installFoundryMocks } from '../../mocks/foundry';
import { listen } from '../../mocks/game-system';
import { createActor } from '../../mocks/live';

type Token = Parameters<typeof leavesReach>[0];
interface Point {
  x: number;
  y: number;
  elevation: number;
}

const SQUARE = 100;
const weapon = (range: object, system: object = {}): never =>
  ({ type: 'weapon', system: { attackType: 'melee', equipped: true, range, ...system } }) as never;

// Of 5 feet, where a diagonal counts as one space. Without spaces, distances are straight.
const gridOf = (units = 'ft', isGridless = false): NonNullable<Token['parent']>['grid'] => ({
  size: SQUARE,
  units,
  isGridless,
  measurePath: ([from, to]: Point[]) => {
    if (!from || !to) throw new Error('Two points are needed');
    const across = Math.abs(from.x - to.x) / SQUARE;
    const down = Math.abs(from.y - to.y) / SQUARE;
    const up = Math.abs(from.elevation - to.elevation);
    const spaces = isGridless ? Math.hypot(across, down) : Math.max(Math.round(across), Math.round(down));
    return { distance: Math.max(spaces * (units === 'm' ? 1.5 : 5), up) };
  },
});

const at = (column: number, row = 0, more: Partial<Step> = {}): Step => ({
  x: column * SQUARE,
  y: row * SQUARE,
  elevation: 0,
  width: 1,
  height: 1,
  ...more,
});

/**
 * Put a hero and its foe next to each other.
 * @param foe - What differs about the foe, which stands at the fourth column
 * @param grid - The grid
 * @returns The hero's token
 */
function scene(foe: object = {}, grid = gridOf()): Token {
  const token = (id: string, step: Step, more: object): Token =>
    ({
      ...step,
      id,
      hidden: false,
      actor: createActor({ uuid: `Actor.${id}` }),
      getSize: ({ width = 1, height = 1 }: Partial<Step>) => ({ width: width * SQUARE, height: height * SQUARE }),
      ...more,
    }) as unknown as Token;
  const hero = token('hero', at(3), { disposition: 1 });
  hero.parent = { grid, tokens: [hero, token('foe', at(4), { disposition: -1, ...foe })] };
  return hero;
}

beforeEach(() => {
  const { config } = installFoundryMocks();
  Object.assign(config, {
    DND5E: { movementUnits: { ft: { conversion: 1 }, m: { conversion: 10 / 3 } } },
    Token: { movement: { actions: { walk: {}, blink: { teleport: true } } } },
  });
});

describe('how far somebody can reach', () => {
  test.each([
    ['5 feet without a weapon', [], 'ft', 5],
    ['that of the weapon that reaches the furthest', [weapon({ reach: 10 }), weapon({ reach: 5 })], 'ft', 10],
    ['in the units of the scene', [weapon({ reach: 10, units: 'ft' })], 'm', 3],
    ['not with a weapon that is not in hand', [weapon({ reach: 10 }, { equipped: false })], 'ft', 5],
    ['not with a bow', [weapon({ reach: 80 }, { attackType: 'ranged' })], 'ft', 5],
    ['not with other items', [{ type: 'feat', system: {} } as never], 'ft', 5],
    ['in feet, where the unit is not known', [weapon({ reach: 10, units: null })], 'paces', 10],
  ])('%s', (_name, items, units, distance) => {
    expect(reachOf(createActor({ items }), units)).toBeCloseTo(distance);
  });
});

describe('a move', () => {
  test.each([
    ['away from an enemy', [at(3), at(2)], {}, true],
    ['around an enemy', [at(3), at(3, 1), at(4, 1)], {}, false],
    ['past an enemy, from and to where it cannot reach', [at(1), at(2), at(3), at(2), at(1)], {}, true],
    ['towards an enemy', [at(1), at(2), at(3)], {}, false],
    ['within a longer reach', [at(3), at(2)], { actor: createActor({ items: [weapon({ reach: 10 })] }) }, false],
    ['upwards', [at(3), at(3, 0, { elevation: 10 })], {}, true],
    ['away by teleporting', [at(3), at(1, 0, { action: 'blink' })], {}, false],
    ['away from a friend', [at(3), at(2)], { disposition: 1 }, false],
    ['away from somebody neutral', [at(3), at(2)], { disposition: 0 }, false],
    ['away from whoever is an enemy in secret', [at(3), at(2)], { disposition: -2 }, false],
    ['away from a hidden enemy, whom it would give away', [at(3), at(2)], { hidden: true }, false],
    ['away from a token without an actor', [at(3), at(2)], { actor: null }, false],
    ['away from the dead', [at(3), at(2)], { actor: createActor({ statuses: new Set(['dead']) }) }, false],
    ['along a large enemy', [at(3), at(3, 1), at(3, 2)], { height: 2 }, false],
    ['away from a large enemy', [at(3), at(3, 1), at(3, 2), at(3, 3)], { height: 2 }, true],
    ['of something tiny', [at(3, 0, { width: 0.5 }), at(2, 0, { width: 0.5 })], {}, true],
  ])('%s', (_name, path, foe, leaves) => {
    expect(leavesReach(scene(foe), path)).toBe(leaves);
  });

  test('without a grid goes by the edges', () => {
    const hero = scene({}, gridOf('ft', true));
    expect(leavesReach(hero, [at(3), at(2)])).toBe(false);
    expect(leavesReach(hero, [at(3), at(1.9)])).toBe(true);
  });

  test('of a token that is on no scene leaves nothing', () => {
    expect(leavesReach({ ...scene(), parent: null }, [at(3), at(2)])).toBe(false);
  });
});

describe('leaving a reach', () => {
  const move = (more: object = {}): object => ({
    id: 'second',
    chain: [],
    method: 'dragging',
    origin: at(3),
    passed: { waypoints: [at(2)] },
    ...more,
  });
  const play = (operation: object, combat: object | null = {}, token: object = scene()): Announcement[] => {
    const { game, hooks } = installFoundryMocks();
    const turn = { started: true, combatant: { actor: { uuid: 'Actor.hero' } }, ...combat };
    Object.assign(game, { combat: combat && turn });
    const heard: Announcement[] = [];
    watchReach(announcement => heard.push(announcement), listen);
    hooks.run('moveToken', token, operation);
    return heard;
  };

  test('is told, by the first part of a move that was paused', () => {
    expect(play(move())).toMatchObject([{ event: 'reach.left', subject: 'Actor.hero', ref: 'second' }]);
    expect(play(move({ chain: ['first'] }))).toMatchObject([{ ref: 'first' }]);
  });

  test.each([
    ['as a move is undone', move({ method: 'undo' }), {}],
    ['outside combat', move(), null],
    ['before the combat starts', move(), { started: false }],
    ["in somebody else's turn", move(), { combatant: { actor: { uuid: 'Actor.foe' } } }],
    ['if nobody is near', move({ origin: at(1), passed: { waypoints: [at(0)] } }), {}],
  ])('is not told %s', (_name, operation, combat) => {
    expect(play(operation, combat)).toEqual([]);
  });

  test('takes an actor', () => {
    expect(play(move(), {}, { ...scene(), actor: null })).toEqual([]);
  });
});
