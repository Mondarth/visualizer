import { beforeEach, describe, expect, test, vi } from 'vitest';

import { castings, registerHoldCasting, startHoldingCasting, watchCasting } from '@dnd5e/hold-casting';
import type { Casting } from '@dnd5e/hold-casting';
import type { Dnd5eActivity } from '@dnd5e/types';
import { createActivity, identify } from '@mocks/dnd5e';
import { installFoundryMocks } from '@mocks/foundry';
import { listen } from '@mocks/game-system';

const MERRIC = 'Actor.merric';
const ITEM = `${MERRIC}.Item.identify`;

interface Effect {
  id: string;
  uuid: string;
  parent: object;
  flags: Record<string, { casting?: Casting }>;
  statuses: Set<string>;
  delete: () => Promise<void>;
  update: (changes: object) => Promise<void>;
}

/**
 * Set up a caster in its own turn, with Identify.
 * @param options - What differs
 * @param options.on - Whether castings are made to wait
 * @param options.activity - What differs in the activity
 * @returns What tests need
 */
function createWorld({ on = true, activity = {} }: { on?: boolean; activity?: Partial<Dnd5eActivity> } = {}) {
  const { game, hooks, ui } = installFoundryMocks({ settings: { 'mondarth-visualizer-dnd5e.holdCasting': on } });
  registerHoldCasting();
  const effects: Effect[] = [];
  const add = (data: Partial<Effect> & { statuses?: unknown }): Effect => {
    const id = `effect${String(effects.length)}`;
    const effect: Effect = {
      flags: {},
      ...data,
      id,
      uuid: `${MERRIC}.ActiveEffect.${id}`,
      parent: actor,
      statuses: new Set((data.statuses ?? []) as string[]),
      delete: () => {
        effects.splice(effects.indexOf(effect), 1);
        return Promise.resolve();
      },
      update: () => {
        const casting = effect.flags['mondarth-visualizer-dnd5e']?.casting;
        if (casting) casting.complete = true;
        hooks.run('updateActiveEffect', effect, {
          flags: { 'mondarth-visualizer-dnd5e': { casting: { complete: true } } },
        });
        return Promise.resolve();
      },
    };
    effects.push(effect);
    return effect;
  };
  const actor = {
    uuid: MERRIC,
    effects,
    concentration: {
      get effects() {
        return new Set(effects.filter(({ statuses }) => statuses.has('concentrating')));
      },
    },
    system: { attributes: { concentration: { limit: 1 } } },
  };
  vi.stubGlobal('CONST', { ACTIVE_EFFECT_SHOW_ICON: { NEVER: 0, CONDITIONAL: 1, ALWAYS: 2 } });
  vi.stubGlobal('ActiveEffect', {
    implementation: {
      create: vi.fn((data: Partial<Effect>) => {
        hooks.run('createActiveEffect', add(data));
        return Promise.resolve();
      }),
    },
  });
  const use = vi.fn(() => Promise.resolve({}));
  const spell = { ...identify, id: 'cast', ...activity, actor, use };
  const item = { ...identify.item, uuid: ITEM, name: 'Identify', type: 'spell', img: 'identify.webp' };
  Object.assign(spell, { item: { ...item, system: { ...item.system, activities: [spell] } } });
  vi.stubGlobal('fromUuidSync', (uuid: string) => ({ [MERRIC]: actor, [ITEM]: spell.item })[uuid] ?? null);
  const confirm = vi.fn((): Promise<boolean | null> => Promise.resolve(false));
  vi.stubGlobal('foundry', { applications: { api: { DialogV2: { confirm } } }, utils: { deepClone: structuredClone } });
  const users = Object.assign([{ id: 'gm', active: true }], { activeGM: {} });
  Object.assign(game.user ?? {}, { isActiveGM: true });
  Object.assign(game, { users, combat: { started: true, combatant: { actor: { uuid: MERRIC } } } });
  startHoldingCasting(listen);
  const heard = vi.fn();
  watchCasting(heard, listen);
  const cast = async (usage: object = { consume: { spellSlot: true, resources: [] } }): Promise<unknown> => {
    let answer: unknown;
    const { calls } = hooks.on.mock;
    for (const [name, handle] of calls as unknown as [string, (...args: object[]) => unknown][]) {
      if (name === 'dnd5e.preActivityConsumption') answer = handle(spell, usage, {});
    }
    await new Promise(resolve => setTimeout(resolve, 5));
    return answer;
  };
  const flagged = (): Casting[] => effects.flatMap(({ flags }) => flags['mondarth-visualizer-dnd5e']?.casting ?? []);
  return { confirm, game, hooks, ui, effects, add, cast, spell, use, users, heard, flagged };
}

let world: ReturnType<typeof createWorld>;
beforeEach(() => {
  vi.useRealTimers();
  world = createWorld();
});

describe('what takes several turns', () => {
  test('is stopped before it costs anything, and an effect keeps what was chosen', async () => {
    const usage = { consume: { spellSlot: true, resources: [] }, spell: { slot: 'spell2' } };
    expect(await world.cast(usage)).toBe(false);
    expect(world.flagged()).toEqual([
      { item: ITEM, activity: 'cast', ritual: false, cost: 'action', user: 'gm', usage, complete: false },
    ]);
    expect([...(world.effects[0]?.statuses ?? [])]).toEqual(['concentrating']);
    expect(world.heard).toHaveBeenCalledExactlyOnceWith({
      event: 'action.begun',
      subject: MERRIC,
      targets: [],
      card: 'effect0',
      certainty: 'recorded',
      ref: `${MERRIC}.ActiveEffect.effect0`,
      data: { item: ITEM, activity: 'cast', ritual: false, cost: 'action' },
    });
    expect(world.ui.notifications.info).toHaveBeenCalledOnce();
  });

  test.each([
    [{ consume: { spellSlot: false, resources: [] } }, true],
    [{ consume: false }, true],
    [{ consume: true }, false],
    [{ consume: { spellSlot: false, resources: [0] } }, false],
    [{}, true],
  ])('is a ritual, if its caster spends nothing: %j', async (usage, ritual) => {
    await world.cast(usage);
    expect(world.flagged()).toMatchObject([{ ritual }]);
  });

  test('waits if another item casts it too, and is paid for by that item in the end', async () => {
    Object.assign(world.spell.item ?? {}, { flags: { dnd5e: { cachedFor: '.Item.feature.Activity.cast' } } });
    const cause = { activity: '.Item.feature.Activity.cast', resources: true };
    const usage = { consume: { spellSlot: false, resources: [] }, cause };
    expect(await world.cast(usage)).toBe(false);
    expect(world.flagged()).toMatchObject([{ ritual: false, usage }]);
    castings.complete(MERRIC, 'effect0');
    expect(world.use).toHaveBeenCalledExactlyOnceWith(usage, { configure: false }, {});
  });

  test('needs no Concentration, unless it is a spell', async () => {
    world = createWorld({ activity: { isSpell: false, requiresSpellSlot: false } });
    world.add({ statuses: ['concentrating'] as never });
    expect(await world.cast()).toBe(false);
    expect(world.effects.map(({ statuses }) => [...statuses])).toEqual([['concentrating'], []]);
  });

  test('ends other Concentration, and is not begun twice', async () => {
    world.add({ statuses: ['concentrating'] as never });
    await world.cast();
    expect(world.effects).toHaveLength(1);
    expect(await world.cast()).toBe(false);
    expect(world.effects).toHaveLength(1);
    expect(world.confirm).toHaveBeenCalledOnce();
  });

  test('can be stopped by using it again', async () => {
    await world.cast();
    world.confirm.mockResolvedValueOnce(null);
    await world.cast();
    expect(world.effects).toHaveLength(1);
    world.confirm.mockResolvedValueOnce(true);
    expect(await world.cast()).toBe(false);
    expect(world.effects).toEqual([]);
    expect(world.use).not.toHaveBeenCalled();
  });

  test('can be seen on the token, and among the temporary effects', async () => {
    await world.cast();
    expect(world.effects).toMatchObject([{ showIcon: 2, flags: { dnd5e: { isTemporary: true } } }]);
  });

  test('takes the place of something else like it', async () => {
    const casting = { item: 'other', activity: 'cast', complete: false } as Casting;
    world.add({ flags: { 'mondarth-visualizer-dnd5e': { casting } } });
    await world.cast();
    expect(world.flagged()).toMatchObject([{ item: ITEM }]);
  });
});

describe('nothing waits', () => {
  test('if the GM did not switch it on', async () => {
    world = createWorld({ on: false });
    expect(await world.cast()).toBe(true);
  });

  test('that takes one turn', async () => {
    world = createWorld({ activity: { activation: { type: 'action' } } });
    expect(await world.cast()).toBe(true);
  });

  test.each([
    ['outside combat', { combat: null }],
    ["in another's turn", { combat: { started: true, combatant: { actor: { uuid: 'Actor.bear' } } } }],
    ['without a GM', { users: Object.assign([], { activeGM: null }) }],
  ])('%s', async (_, changes) => {
    Object.assign(world.game, changes);
    expect(await world.cast()).toBe(true);
    expect(world.effects).toEqual([]);
  });

  test('that another activity brings about, or that nobody owns', async () => {
    expect(await world.cast({ cause: { activity: '.Item.identify.Activity.forward' } })).toBe(true);
    Object.assign(world.spell, { actor: null });
    expect(await world.cast()).toBe(true);
  });
});

describe('once all turns are taken', () => {
  test('it is used as was chosen, by whoever began it, and its effect goes', async () => {
    const usage = { consume: { spellSlot: true, resources: [] }, spell: { slot: 'spell2' } };
    await world.cast(usage);
    castings.complete(MERRIC, 'effect0');
    expect(world.use).toHaveBeenCalledExactlyOnceWith(usage, { configure: false }, {});
    expect(await world.cast(usage)).toBe(true);
    world.hooks.run('dnd5e.postUseActivity', createActivity({ id: 'other' }), {}, {});
    world.hooks.run('dnd5e.postUseActivity', { ...world.spell, id: 'other' }, {}, {});
    expect(world.effects).toHaveLength(1);
    world.hooks.run('dnd5e.postUseActivity', world.spell, {}, {});
    expect(world.effects).toEqual([]);
  });

  test('a GM uses it for somebody who is gone, and nobody else does', async () => {
    await world.cast();
    const [casting] = world.flagged();
    Object.assign(casting ?? {}, { user: 'player' });
    const player = { id: 'player', active: true };
    world.users.push(player);
    castings.complete(MERRIC, 'effect0');
    expect(world.use).not.toHaveBeenCalled();
    player.active = false;
    castings.complete(MERRIC, 'effect0');
    expect(world.use).toHaveBeenCalledOnce();
  });

  test('other changes and effects mean nothing', () => {
    const effect = world.add({});
    world.hooks.run('updateActiveEffect', effect, { disabled: true });
    world.hooks.run('updateActiveEffect', effect, {
      flags: { 'mondarth-visualizer-dnd5e': { casting: { complete: true } } },
    });
    world.hooks.run('createActiveEffect', effect);
    expect(world.use).not.toHaveBeenCalled();
    expect(world.heard).not.toHaveBeenCalled();
  });
});

test('its effect goes as it fails, if it is still there', async () => {
  await world.cast();
  vi.useFakeTimers();
  castings.end(MERRIC, 'effect0');
  // midi-qol may be about to delete it.
  expect(world.effects).toHaveLength(1);
  await vi.runAllTimersAsync();
  expect(world.effects).toEqual([]);
  castings.end(MERRIC, 'effect0');
  await vi.runAllTimersAsync();
  castings.complete('Actor.gone', 'effect0');
  expect(world.use).not.toHaveBeenCalled();
});

test('a failure is logged', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await world.cast();
  world.use.mockRejectedValueOnce(new Error('Broken'));
  castings.complete(MERRIC, 'effect0');
  await new Promise(resolve => setTimeout(resolve, 5));
  expect(error).toHaveBeenCalledOnce();
});

test('its effect can be gone already, as others end Concentration too', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await world.cast();
  const [effect] = world.effects;
  if (!effect) expect.fail();
  const remove = effect.delete;
  effect.delete = async () => {
    await remove();
    throw new Error('It does not exist!');
  };
  vi.useFakeTimers();
  castings.end(MERRIC, 'effect0');
  await vi.runAllTimersAsync();
  vi.useRealTimers();
  expect(error).not.toHaveBeenCalled();

  await world.cast();
  const [stuck] = world.effects;
  if (!stuck) expect.fail();
  stuck.delete = () => Promise.reject(new Error('Not allowed'));
  vi.useFakeTimers();
  castings.end(MERRIC, stuck.id);
  await vi.runAllTimersAsync();
  expect(error).toHaveBeenCalledOnce();
});
