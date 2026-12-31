import { beforeEach, describe, expect, test, vi } from 'vitest';

import { runStanding } from '@module/dnd5e/activity-standing';
import { findMachines } from '@module/dnd5e/find-machines';
import { emptyRecord } from '@module/live/record';
import type { CombatRecord, RecordedRun } from '@module/live/record';
import { Watcher } from '@module/live/watcher';
import type { DomainEvent } from '@module/model/definitions/vocabulary-5e';
import type { Observation } from '@module/model/runtime';
import { bless, createActivity, createItem, petrifyingGaze } from '../../mocks/dnd5e';
import { installFoundryMocks } from '../../mocks/foundry';

const [MERRIC, BEAR, WOLF] = ['Actor.merric', 'Actor.bear', 'Actor.wolf'] as const;
const damages = [{ formula: '1d10', damageType: 'slashing' }];
const ITEMS: Record<string, unknown> = {
  sword: createItem([createActivity({ id: 'use', uuid: 'sword.use', type: 'attack', labels: { damages } })]),
  bless: createItem([{ ...bless, id: 'use' }]),
  gaze: createItem([{ ...petrifyingGaze, id: 'use', uuid: 'gaze.use' }]),
  potion: createItem([createActivity({ id: 'use', uuid: 'potion.use', type: 'heal', labels: { damages } })]),
};

const happens = (
  event: DomainEvent,
  subject: string,
  data: Record<string, unknown> = {},
  rest: Partial<Observation> = {},
): Observation => ({
  event,
  subject,
  targets: [],
  certainty: 'recorded',
  provenance: { origin: 'dnd5e', ref: 'test' },
  moment: { combat: 'combat', round: 1, combatant: 'merric' },
  data,
  ...rest,
});
const uses = (item: string, targets: string[] = [BEAR], rest: Partial<Observation> = {}): Observation =>
  happens('activity.use', MERRIC, { item, activity: 'use' }, { card: item, targets, ...rest });

/**
 * Set up the GM's client.
 * @param record - What was recorded before
 * @returns What tests need
 */
function watch(record?: CombatRecord) {
  const { game } = installFoundryMocks();
  Object.assign(game.user ?? {}, { isActiveGM: true });
  const combatants = [MERRIC, BEAR].map(uuid => ({ actor: { uuid } }));
  Object.assign(game, { combat: { id: 'combat', combatants } });
  vi.stubGlobal('fromUuidSync', (uuid: string) => ITEMS[uuid] ?? null);
  const runs = new Map<string, RecordedRun>();
  const report = vi.fn((_place: string, run: RecordedRun) => void runs.set(run.actor, structuredClone(run)));
  const watcher = new Watcher(
    { read: place => (place === 'combat' ? record : undefined), write: () => Promise.resolve() },
    report,
  );
  const after = async (...observations: Observation[]): Promise<string[]> => {
    for (const observation of observations) watcher.hear(observation);
    await new Promise(resolve => setTimeout(resolve, 5));
    const run = runs.get(MERRIC);
    if (!run) return [];
    const { active } = runStanding(await findMachines(run.activity), run.run) ?? { active: new Map<string, string>() };
    return [...active].flatMap(([id, activity]) => {
      const [, machine, node] = id.split('/');
      // Where nothing goes on any more says little.
      return node === 'done' && machine?.endsWith('.use')
        ? []
        : [`${machine?.split('.').at(-1) ?? ''} ${node ?? ''}${activity === 'certain' ? '' : '?'}`];
    });
  };
  return { game, after, runs, report, watcher };
}

let world: ReturnType<typeof watch>;

beforeEach(() => {
  world = watch();
});

describe('an attack', () => {
  const rolls = (hit: boolean, rest: Partial<Observation> = {}): Observation =>
    happens(
      'roll.attack',
      MERRIC,
      { item: 'sword', activity: 'use', hit },
      { card: 'sword', targets: [BEAR], ...rest },
    );

  test('is followed from its card to its damage', async () => {
    expect(await world.after(uses('sword'))).toEqual(['target attacking']);
    expect(await world.after(rolls(true))).toEqual(['target hit.apply']);
    expect(await world.after(happens('damage.taken', WOLF))).toEqual(['target hit.apply']);
    expect(await world.after(happens('damage.taken', BEAR))).toEqual(['target done']);
  });

  test('begins anew each time it is rolled from the same card', async () => {
    await world.after(uses('sword'), rolls(false));
    expect(await world.after(rolls(true))).toEqual(['target hit.apply']);
  });

  test('takes its targets from the roll, if there were none, and from nothing else', async () => {
    const chosen = happens('targets.chosen', MERRIC, {}, { card: 'sword', targets: [WOLF] });
    await world.after(uses('sword', []), chosen, rolls(true));
    expect(await world.after(happens('damage.taken', WOLF))).toEqual(['target hit.apply']);
    expect(await world.after(happens('damage.taken', BEAR))).toEqual(['target done']);
  });

  test('is followed without a card, too', async () => {
    expect(await world.after(rolls(true, { card: 'roll' }))).toEqual(['target hit.apply']);
    expect(world.runs.get(MERRIC)?.card).toBe('roll');
  });

  test('says nothing of a roll that not everybody may see, but that it was made', async () => {
    expect(await world.after(uses('sword'), rolls(true, { hidden: true }))).toEqual([
      'target hit.apply?',
      'target done?',
    ]);
    const told = JSON.stringify([...world.runs]);
    world = watch();
    await world.after(uses('sword'), rolls(false, { hidden: true }));
    expect(JSON.stringify([...world.runs])).toBe(told);
  });

  test('is not touched by the roll of another card', async () => {
    const other = happens('roll.save', BEAR, { success: true }, { card: 'other' });
    expect(await world.after(uses('sword'), other)).toEqual(['target attacking']);
    expect(world.report).toHaveBeenCalledOnce();
  });
});

describe('a save', () => {
  const saves = (actor: string, success: boolean, card = 'gaze'): Observation =>
    happens('roll.save', actor, { success, kind: 'ability' }, { card });
  const area = happens('area.placed', MERRIC, { item: 'gaze' });

  test('is followed for each target, once the area is placed', async () => {
    expect(await world.after(uses('gaze', [BEAR, WOLF]))).toEqual(['use placing']);
    await world.after(happens('area.placed', MERRIC, { item: 'other' }));
    expect(await world.after()).toEqual(['use placing']);
    expect(await world.after(area, saves(BEAR, false))).toEqual(['target failed.apply', 'target resisting']);
    expect(await world.after(saves(WOLF, true))).toEqual(['target failed.apply', 'target done']);
  });

  const chooses = (...targets: string[]): Observation =>
    happens('targets.chosen', MERRIC, {}, { card: 'gaze', targets });
  const skipped = happens('area.skipped', MERRIC, {}, { card: 'gaze' });

  test('goes on to choosing targets if no area is placed', async () => {
    expect(await world.after(uses('gaze', []), skipped)).toEqual(['use targeting']);
    expect(await world.after(chooses(BEAR))).toEqual(['target resisting']);
  });

  test.each([
    ['placed', area],
    ['not placed', skipped],
  ])('goes on by itself if there are targets already, with an area that is %s', async (_name, placing) => {
    expect(await world.after(uses('gaze'), placing)).toEqual(['target resisting']);
  });

  test('takes in targets chosen while the area is being placed', async () => {
    expect(await world.after(uses('gaze', []), chooses(BEAR, WOLF))).toEqual(['use placing']);
    expect(await world.after(area)).toEqual(['target resisting']);
    expect(world.runs.get(MERRIC)?.run.instances).toHaveLength(3);
  });

  test('lets the targets be changed until somebody rolls', async () => {
    const targets = (): unknown =>
      world.runs
        .get(MERRIC)
        ?.run.instances.slice(1)
        .map(({ participants }) => participants['target']);
    await world.after(uses('gaze', []), area, chooses(BEAR), chooses(WOLF, BEAR));
    expect(targets()).toEqual([[BEAR], [WOLF]]);
    await world.after(chooses(WOLF));
    expect(targets()).toEqual([[WOLF]]);
    await world.after(saves(WOLF, true), chooses(BEAR));
    expect(targets()).toEqual([[WOLF]]);
  });

  test('stays as it is when the same targets are chosen again', async () => {
    await world.after(uses('gaze', []), area, chooses(BEAR, WOLF));
    const before = world.runs.get(MERRIC)?.run;
    await world.after(chooses(WOLF, BEAR));
    expect(world.runs.get(MERRIC)?.run).toEqual(before);
  });

  test('does not wait for an area that nobody placed', async () => {
    expect(await world.after(uses('gaze'), saves(BEAR, true))).toEqual(['target done']);
  });

  test('is followed for whoever turns out to be in the area', async () => {
    expect(await world.after(uses('gaze', []), area)).toEqual(['use targeting']);
    expect(await world.after(saves(BEAR, false), saves(WOLF, true))).toEqual(['target failed.apply', 'target done']);
    expect(world.runs.get(MERRIC)?.run.instances.map(({ participants }) => participants['target'])).toEqual([
      [BEAR, WOLF],
      [BEAR],
      [WOLF],
    ]);
  });
});

test('healing is applied as Hit Points are regained', async () => {
  expect(await world.after(uses('potion'), happens('damage.taken', BEAR))).toEqual(['target apply']);
  expect(await world.after(happens('healing.received', BEAR))).toEqual(['target done']);
});

describe('Concentration', () => {
  const concentrating = { statuses: ['concentrating'], sources: ['bless'] };
  const blessed = { statuses: [], sources: ['Item.bless.ActiveEffect.blessed'] };
  const CONCENTRATING = ['concentration-2024 active', 'concentration-2024 concentrating'];
  const cast = [uses('bless'), happens('concentration.start', MERRIC, concentrating)];

  test('is not ended by the spell that it is for, and lasts beyond it', async () => {
    expect(await world.after(...cast)).toEqual(expect.arrayContaining([...CONCENTRATING, 'target apply']));
    // Some other effect.
    await world.after(happens('effect.applied', BEAR, { statuses: ['prone'], sources: [] }));
    expect(await world.after()).toContain('target apply');
    expect(await world.after(happens('effect.applied', BEAR, blessed))).toEqual(
      expect.arrayContaining([...CONCENTRATING, 'target done', 'blessed active']),
    );
  });

  test.each([
    ['another spell', happens('concentration.start', MERRIC, { ...concentrating, sources: ['fly'] })],
    ['its removal', happens('effect.removed', MERRIC, concentrating)],
  ])('is ended by %s, and its effects with it', async (_name, end) => {
    const standing = await world.after(...cast, happens('effect.applied', BEAR, blessed), end);
    expect(standing).toEqual(expect.arrayContaining(['concentration-2024 ended', 'blessed ended']));
  });

  test('is not ended by the removal of something else, nor by another save', async () => {
    const standing = await world.after(
      ...cast,
      happens('effect.removed', MERRIC, { statuses: ['prone'], sources: [] }),
      happens('damage.taken', MERRIC),
      happens('roll.save', MERRIC, { success: false, kind: 'ability' }),
    );
    expect(standing).toContain('concentration-2024 tested');
    expect(await world.after(happens('roll.save', MERRIC, { success: false, kind: 'concentration' }))).toContain(
      'concentration-2024 ended',
    );
  });

  test('is ended as whoever concentrates is Incapacitated', async () => {
    const statuses = new Set<string>();
    vi.stubGlobal('fromUuidSync', (uuid: string) => ITEMS[uuid] ?? (uuid === MERRIC ? { statuses } : null));
    const prone = happens('status.gained', MERRIC, { status: 'prone' });
    expect(await world.after(...cast, prone)).toContain('concentration-2024 concentrating');
    statuses.add('incapacitated');
    expect(await world.after(prone)).toContain('concentration-2024 ended');
  });

  test('leaves an effect alone as another of its target is removed', async () => {
    const run = [...cast, happens('effect.applied', BEAR, blessed)];
    const other = happens('effect.removed', BEAR, { statuses: [], sources: ['other'] });
    expect(await world.after(...run, other)).toContain('blessed active');
    expect(await world.after(happens('effect.removed', BEAR, blessed))).toContain('blessed ended');
  });
});

describe('what lasts', () => {
  const concentrating = { statuses: ['concentrating'], sources: ['bless'] };
  const blessed = { statuses: [], sources: ['Item.bless.ActiveEffect.blessed'] };
  const cast = [uses('bless'), happens('concentration.start', MERRIC, concentrating)];
  const reported = (card: string): RecordedRun | undefined =>
    world.report.mock.calls.findLast(([, run]) => run.card === card)?.[1];

  test('is followed on as its actor uses something else, until it ends', async () => {
    await world.after(...cast, happens('effect.applied', BEAR, blessed));
    expect(reported('bless')?.lasting).toBe('ongoing');
    await world.after(uses('sword'));
    expect(reported('sword')).not.toHaveProperty('lasting');
    await world.after(happens('damage.taken', MERRIC));
    expect(JSON.stringify(reported('bless'))).toContain('tested');
    await world.after(happens('roll.save', MERRIC, { success: false, kind: 'concentration' }));
    expect(reported('bless')?.lasting).toBe('over');
  });

  test('of a spell cast before ends as it is cast again, and that of the new one does not', async () => {
    await world.after(...cast);
    const again = happens('concentration.start', MERRIC, concentrating);
    await world.after(
      uses('bless', [BEAR], { card: 'again' }),
      again,
      happens('effect.removed', MERRIC, concentrating),
    );
    expect(reported('bless')?.lasting).toBe('over');
    expect(reported('again')?.lasting).toBe('ongoing');
    await world.after(happens('effect.removed', MERRIC, concentrating));
    expect(reported('again')?.lasting).toBe('over');
  });

  test('goes on outside combat after the combat, and nothing else does', async () => {
    await world.after(...cast, uses('sword'));
    const { runs } = { runs: [reported('bless'), reported('sword')] as RecordedRun[] };
    world.report.mockClear();
    world.watcher.leave('combat', []);
    await world.after();
    expect(world.report.mock.calls).toEqual([['outside', expect.objectContaining({ card: 'bless', round: 0 })]]);

    // After a reload, all that is known of it is its record.
    world = watch();
    world.watcher.leave('combat', runs);
    await world.after();
    expect(world.report.mock.calls).toEqual([['outside', expect.objectContaining({ card: 'bless', round: 0 })]]);

    world = watch();
    Object.assign(world.game.user ?? {}, { isActiveGM: false });
    world.watcher.leave('combat', runs);
    await world.after();
    expect(world.report).not.toHaveBeenCalled();
  });

  test('is logged, if it cannot be kept', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await world.after(...cast);
    const runs = [reported('bless') as RecordedRun];
    world = watch();
    vi.stubGlobal('fromUuidSync', () => {
      throw new Error('Broken');
    });
    world.watcher.leave('combat', runs);
    await world.after();
    expect(error).toHaveBeenCalledOnce();
  });
});

describe('the charts', () => {
  test('are begun neither for what is hidden, nor for what cannot be found', async () => {
    await world.after(uses('sword', [BEAR], { hidden: true }), uses('missing'));
    await world.after(happens('activity.use', MERRIC));
    expect(world.report).not.toHaveBeenCalled();
  });

  const outside = (observation: Observation): Observation => {
    const rest = { ...observation };
    delete rest.moment;
    return rest;
  };

  test('run outside combat too, and go on as one starts', async () => {
    expect(await world.after(outside(uses('sword')))).toEqual(['target attacking']);
    expect(world.report).toHaveBeenLastCalledWith('outside', expect.objectContaining({ round: 0 }));
    expect(await world.after(happens('roll.attack', MERRIC, { hit: false }, { card: 'sword' }))).toEqual([
      'target done',
    ]);
    await world.after(uses('potion'));
    expect(world.report).toHaveBeenLastCalledWith('combat', expect.objectContaining({ round: 1 }));
    await world.after(outside(happens('healing.received', BEAR)));
    expect(world.report).toHaveBeenCalledTimes(3);
  });

  test('of somebody who takes no part in the combat are kept outside it', async () => {
    await world.after({ ...uses('sword'), subject: WOLF });
    expect(world.report).toHaveBeenLastCalledWith('outside', expect.objectContaining({ actor: WOLF, round: 0 }));
  });

  test('go on after a reload', async () => {
    await world.after(uses('sword'));
    const runs = [...world.runs.values()];
    const gone = { ...(runs[0] as RecordedRun), actor: WOLF, activity: { item: 'missing', id: 'use' } };
    world = watch({ ...emptyRecord(), runs: [...runs, gone] });
    expect(await world.after(happens('roll.attack', MERRIC, { hit: false }, { card: 'sword' }))).toEqual([
      'target done',
    ]);
  });

  test('are left to the GM in charge', async () => {
    Object.assign(world.game.user ?? {}, { isActiveGM: false });
    await world.after(uses('sword'));
    expect(world.report).not.toHaveBeenCalled();
  });

  test('that cannot be made are logged, and do not stop the next', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fromUuidSync', (uuid: string) => {
      if (uuid === 'broken') throw new Error('Broken');
      return ITEMS[uuid] ?? null;
    });
    expect(await world.after(uses('broken'), uses('sword'))).toEqual(['target attacking']);
    expect(error).toHaveBeenCalledOnce();
  });
});

test('a run of other machines does not say where these stand', () => {
  expect(runStanding([], { instances: [] })).toBeUndefined();
});
