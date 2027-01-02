import { fireEvent, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { currentSystem } from '@module/api/systems';
import { LiveTurnsApp } from '@module/apps/live-turns-app';
import type { KeptCase } from '@module/compare/differences';
import { Differences, registerKeptCases } from '@module/compare/differences';
import { nameOfDocument } from '@module/lib/names';
import { registerTurnsButton } from '@module/apps/menu-entries';
import type { Judgement } from '@module/compare/compare';
import { Comparisons } from '@module/compare/comparisons';
import { findMachines } from '@module/dnd5e/find-machines';
import type { Dnd5eMessage } from '@module/dnd5e/types';
import { advance, lastingOf, startRun } from '@module/engine/run';
import { HouseRulesApp } from '@module/apps/house-rules-app';
import { houseRulesControl, registerHouseRules } from '@module/house-rules/settings';
import { foundryStore, gmChannel, registerRecords } from '@module/live/foundry-ports';
import { LiveTurns } from '@module/live/live-turns';
import { registerPreferences } from '@module/live/preferences';
import type { CombatRecord, RecordedRun } from '@module/live/record';
import { emptyRecord } from '@module/live/record';
import type { DomainEvent } from '@module/model/definitions/vocabulary-5e';
import type { Observation } from '@module/model/runtime';
import { startLive } from '@module/live/start';
import { registerOutsideRules } from '@module/outside/settings';
import { bless, identify, createActivity, createGuarded, createItem, english } from '../../mocks/dnd5e';
import { installFoundryMocks } from '../../mocks/foundry';
import { describeSystem, loadDnd5e } from '../../mocks/game-system';
import { BEAR, createBlessCard, createMessage, createUse, FakeDamageRoll } from '../../mocks/live';

const PLAYERS = [
  { id: 'gm', name: 'Gamemaster', isGM: true },
  { id: 'player', name: 'Player', isGM: false },
  { id: 'guest', name: 'Guest', isGM: false },
];

const HALBERD = {
  name: 'Halberd',
  type: 'weapon',
  system: { attackType: 'melee', masteryOptions: [{ value: 'cleave' }], properties: new Set(['hvy', 'rch', 'two']) },
};

type Message = Dnd5eMessage & { isAuthor: boolean };

interface World {
  /** Whether the user is the GM. */
  isGM?: boolean;
  modules?: string[];
  /** Whether a GM is connected. */
  attended?: boolean;
  started?: boolean;
  record?: CombatRecord;
  messages?: Message[];
  /** By UUID. */
  items?: Record<string, unknown>;
}

/**
 * Set up a client in a combat between Merric, who belongs to the player, and a bear.
 * @param world - What differs
 * @returns What tests need to play
 */
function createWorld(world: World = {}) {
  const { isGM = true, modules = [], attended = true, started = true } = world;
  const mocks = installFoundryMocks({
    isGM,
    modules: Object.fromEntries(modules.map(id => [id, { active: true }])),
  });
  loadDnd5e();
  registerRecords();
  registerOutsideRules();
  registerHouseRules();
  registerKeptCases();
  const { set } = mocks.game.settings;
  const store = set.getMockImplementation();
  set.mockImplementation(async (...setting) => {
    await store?.(...setting);
    mocks.hooks.run('updateSetting');
  });
  mocks.game.i18n.localize.mockImplementation(english);
  mocks.game.i18n.format.mockImplementation(english);

  const combatant = (id: string, name: string, observers: string[], features: string[] = []): object => ({
    id,
    name,
    actorId: id,
    tokenId: `${id}-token`,
    actor: {
      ...createGuarded(observers),
      id,
      uuid: `Actor.${id}`,
      items: [...features.map(identifier => ({ system: { identifier } })), ...(id === 'merric' ? [HALBERD] : [])],
      effects: [],
      system: {},
      flags: {} as object,
    },
  });
  const merric = combatant('merric', 'Merric', ['player'], ['extra-attack']) as {
    id: string;
    actor: ReturnType<typeof createGuarded> & { flags: object };
  };
  const bear = combatant('bear', 'Black Bear', []) as typeof merric;
  let record = world.record;
  const combat = {
    id: 'combat',
    started,
    round: 1,
    combatant: merric,
    turns: [merric, bear],
    combatants: [merric, bear],
    getFlag: () => record,
    setFlag: vi.fn((_scope: string, _key: string, value: CombatRecord) => {
      record = structuredClone(value);
      mocks.hooks.run('updateCombat', combat);
      return Promise.resolve(combat);
    }),
  };

  const messages = world.messages ?? [];
  const gm = {
    isSelf: isGM,
    query: vi.fn((_name: string, _data: unknown) => Promise.resolve(true)),
  };
  Object.assign(mocks.game, {
    userId: 'me',
    user: { id: isGM ? 'gm' : 'player', isGM, isActiveGM: isGM && attended },
    users: Object.assign(PLAYERS.slice(), { activeGM: attended ? gm : null }),
    combat,
    combats: [combat],
    messages: {
      contents: messages,
      get: (id: string) => messages.find(message => message.id === id),
      some: messages.some.bind(messages),
    },
  });
  vi.stubGlobal(
    'fromUuidSync',
    (uuid: string) =>
      world.items?.[uuid] ??
      { [BEAR.token]: { name: 'Black Bear' }, 'Actor.merric': { ...merric.actor, name: 'Merric' } }[uuid] ??
      null,
  );

  return {
    ...mocks,
    combat,
    gm,
    merric,
    messages,
    recorded: () => record,
    say: (message: Dnd5eMessage, userId = 'me') => {
      messages.push({ ...message, isAuthor: userId === 'me' });
      mocks.hooks.run('createChatMessage', message, {}, userId);
    },
    turnTo: (next: typeof merric, round: number) => {
      const previous = { round: combat.round, combatantId: combat.combatant.id };
      Object.assign(combat, { combatant: next, round, previous });
      mocks.hooks.run('updateCombat', combat);
      // Foundry calls `combatTurnChange` later on the active GM's client, after its own handling of the turn.
      if (!isGM) mocks.hooks.run('combatTurnChange', combat, previous, { round, combatantId: next.id });
    },
    bear,
  };
}

const ATTACK = { item: 'Actor.merric.Item.halberd', id: 'attack' };
const recordOf = (use: ReturnType<typeof createUse>): CombatRecord => ({
  version: 2,
  complete: true,
  turns: [use.turn],
  uses: [use],
  spending: [],
  runs: [],
});

let comparisons = new Comparisons(() => currentSystem()?.comparison, nameOfDocument);

const start = (): void => {
  const { sources, events } = loadDnd5e();
  startLive({ channel: gmChannel, store: foundryStore, comparisons })({ sources, events });
};
const attack = (id: string): Dnd5eMessage => createMessage({ id, type: 'attack', rolls: [{ total: 15 }] });

/**
 * Open the window.
 * @returns The window
 */
async function open(): Promise<LiveTurnsApp> {
  const app = new LiveTurnsApp(
    new LiveTurns(foundryStore, comparisons),
    registerPreferences(),
    new Differences(comparisons),
  );
  document.body.append(app.element);
  await app.render({ force: true });
  return app;
}

beforeEach(() => {
  comparisons = new Comparisons(() => currentSystem()?.comparison, nameOfDocument);
  document.body.replaceChildren();
});

describe('a second Reaction by change set', () => {
  test('counts from the moment it is turned on, and says where it comes from', async () => {
    const { say, turnTo, bear } = createWorld();
    start();
    const app = await open();
    turnTo(bear, 1);
    say(attack('opportunity'));
    expect(await screen.findByText('Reaction: spent')).toBeInTheDocument();
    expect(screen.getByText('Change sets: none')).toBeInTheDocument();

    houseRulesControl().turn('two-reactions', true);
    expect(await screen.findByText('Reaction: 1 of 2 spent')).toBeInTheDocument();
    expect(screen.getByText('Change sets: Two Reactions each round')).toBeInTheDocument();
    say(attack('another'));
    expect(await screen.findByText('Reaction: 2 of 2 spent')).toBeInTheDocument();

    houseRulesControl().turn('two-reactions', false);
    expect(await screen.findByText('Reaction: spent')).toBeInTheDocument();
    await app.close();
  });

  test('is chosen by a GM, and only seen by a player', async () => {
    const render = vi.spyOn(HouseRulesApp.prototype, 'render');
    createWorld();
    const gms = await open();
    await userEvent.click(screen.getByRole('button', { name: 'Choose Change Sets' }));
    expect(render).toHaveBeenCalledExactlyOnceWith({ force: true });
    await gms.close();

    createWorld({ isGM: false });
    const players = await open();
    expect(screen.queryByText(/^Change sets:/)).toBeNull();
    houseRulesControl().turn('two-reactions', true);
    expect(await screen.findByText('Change sets: Two Reactions each round')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Choose Change Sets' })).toBeNull();
    await players.close();
  });
});

describe('Disengage', () => {
  const token = (id: string, x: number, disposition: number, actor: object): object => ({
    id,
    x,
    y: 0,
    elevation: 0,
    hidden: false,
    disposition,
    actor,
    getSize: () => ({ width: 1, height: 1 }),
    movementHistory: [] as object[],
  });
  const disengage = (id: string): Dnd5eMessage =>
    createMessage(
      { id, uuid: `ChatMessage.${id}`, getAssociatedActivity: () => createActivity({ name: 'Disengage' }) },
      {
        activity: { id: 'disengage', type: 'utility' },
        item: { id: 'cunning', name: 'Cunning Action', type: 'feat', uuid: 'Actor.merric.Item.cunning' },
      },
    );

  test('protects for the turn, or by change set for one move, which can be undone', async () => {
    const world = createWorld();
    start();
    const app = await open();
    const grid = {
      size: 1,
      units: 'ft',
      isGridless: false,
      measurePath: ([from, to]: { x: number }[]) => ({ distance: Math.abs((from?.x ?? 0) - (to?.x ?? 0)) * 5 }),
    };
    const merric = token('merric', 1, 1, world.merric.actor) as { movementHistory: object[] };
    const foe = token('bear', 0, -1, world.bear.actor);
    Object.assign(merric, { parent: { grid, tokens: [merric, foe] } });
    const move = (id: string, from: number, to: number, method = 'dragging'): void => {
      const origin = { x: from, y: 0, elevation: 0 };
      const passed = { distance: 5, waypoints: [{ x: to, y: 0, elevation: 0 }] };
      world.hooks.run('moveToken', merric, { id, chain: [], method, origin, passed });
    };
    const events = (): unknown => world.recorded()?.events?.map(({ id, event }) => `${id} ${event}`);
    const current = (): (string | null)[] =>
      [...document.querySelectorAll('[data-node^="leaving."][aria-current="step"]')].map(node =>
        node.getAttribute('data-node'),
      );

    await vi.waitFor(() => {
      expect(current()).toEqual(['leaving.provoking']);
    });

    world.say(disengage('away'));
    await vi.waitFor(() => {
      expect(events()).toEqual(['away disengage']);
    });
    move('one', 1, 2);
    await vi.waitFor(() => {
      expect(events()).toEqual(['away disengage', 'one reach.left']);
    });
    await vi.waitFor(() => {
      expect(current()).toEqual(['leaving.disengaged']);
    });
    houseRulesControl().turn('disengage-once', true);
    await vi.waitFor(() => {
      expect(current()).toEqual(['leaving.provoking']);
    });

    // Somebody else's history is of no account, and neither is a move that was not undone.
    merric.movementHistory = [{ movementId: 'one' }];
    move('undo', 3, 2, 'undo');
    world.hooks.run(
      'moveToken',
      { ...foe, movementHistory: [] },
      { id: 'x', chain: [], method: 'undo', origin: {}, passed: { waypoints: [] } },
    );
    merric.movementHistory = [];
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(events()).toHaveLength(2);
    move('undo', 2, 1, 'undo');
    await vi.waitFor(() => {
      expect(events()).toEqual(['away disengage']);
    });
    await vi.waitFor(() => {
      expect(current()).toEqual(['leaving.disengaged']);
    });
    await app.close();
  });
});

describe('on the GM’s client', () => {
  test('records what was used, and the window follows', async () => {
    const { say, recorded, turnTo, bear, hooks } = createWorld();
    start();
    const app = await open();
    expect(screen.getByText('Round 1')).toBeInTheDocument();
    expect(screen.getAllByText('Action: available')).toHaveLength(2);

    say(attack('first'));
    expect(await screen.findByText('Action: spent')).toBeInTheDocument();
    expect(screen.getByText('attacks left: 1')).toBeInTheDocument();
    expect(screen.getByText('– Attack action')).toBeInTheDocument();
    expect(screen.getByText(/against Black Bear/)).toBeInTheDocument();
    expect(recorded()?.uses).toMatchObject([{ id: 'first', source: 'dnd5e', combatant: 'merric' }]);

    turnTo(bear, 1);
    say(attack('opportunity'));
    expect(await screen.findByText('Reaction: spent')).toBeInTheDocument();

    const { element } = app;
    await app.close();
    await waitFor(() => {
      expect(element.querySelector('.turns')).toBeNull();
    });
    expect(hooks.off).toHaveBeenCalledWith('updateCombat', expect.any(Number));
  });

  test('a deleted card no longer counts, whoever wrote it', async () => {
    const { say, recorded, hooks, messages } = createWorld();
    start();
    say(attack('first'));
    await vi.waitFor(() => {
      expect(recorded()?.uses).toHaveLength(1);
    });
    const [deleted] = messages.splice(0);
    hooks.run('deleteChatMessage', deleted, {}, 'someone-else');
    expect(recorded()?.uses).toHaveLength(1);
    hooks.run('deleteChatMessage', deleted, {}, 'me');
    await vi.waitFor(() => {
      expect(recorded()?.uses).toEqual([]);
    });
  });

  test('what an optional module knows of a card is added', async () => {
    const { say, recorded } = createWorld({ modules: ['midi-qol', 'cat'] });
    start();
    say(
      createMessage({}, { midi: { attackRollCount: 1, state: { workflowOptions: { cat: { masteryCleave: true } } } } }),
    );
    await vi.waitFor(() => {
      expect(recorded()?.uses).toMatchObject([{ kind: 'attack', attack: { recorded: 'cleave' } }]);
    });
  });

  test('a card counts no longer once an attack is rolled from it', async () => {
    const { say, recorded } = createWorld();
    start();
    say(createMessage());
    await vi.waitFor(() => {
      expect(recorded()?.uses).toMatchObject([{ id: 'card', kind: 'begun' }]);
    });
    say(createMessage({ id: 'roll', type: 'attack', rolls: [{ total: 15 }] }, { origin: { id: 'card' } }));
    await vi.waitFor(() => {
      expect(recorded()?.uses).toMatchObject([{ id: 'roll', kind: 'attack' }]);
    });
  });

  test('what a player does right after a turn changes is not lost', async () => {
    const { config, recorded, turnTo, bear, hooks, combat } = createWorld();
    start();
    turnTo(bear, 1);
    const use = createUse({ id: 'quick', turn: { round: 1, combatant: 'bear' } });
    config.queries['mondarth-visualizer.report']?.({ combat: 'combat', report: { type: 'use', use } });
    hooks.run('combatTurnChange', combat);
    await vi.waitFor(() => {
      expect(recorded()?.uses.map(({ id }) => id)).toEqual(['quick']);
    });
    expect(recorded()?.turns).toHaveLength(2);
  });

  test('takes in valid reports from players, and nothing else', async () => {
    const { config, recorded, game } = createWorld();
    start();
    const query = config.queries['mondarth-visualizer.report'];
    const report = { type: 'spending', spending: { source: 'x', combatant: 'merric', budgets: { action: 1 } } };
    for (const wrong of [null, 'text', {}, { combat: 'combat', report: { type: 'other' } }]) {
      expect(query?.(wrong)).toBe(false);
    }
    expect(query?.({ combat: 'combat', report })).toBe(true);
    await vi.waitFor(() => {
      expect(recorded()?.spending).toHaveLength(1);
    });
    Object.assign(game.user ?? {}, { isActiveGM: false });
    expect(query?.({ combat: 'combat', report })).toBe(false);
  });
});

describe('on a player’s client', () => {
  test('reports its own cards to the GM, once each, and leaves the recording to them', async () => {
    const { say, gm, combat, hooks, turnTo, bear } = createWorld({ isGM: false });
    start();
    say(attack('theirs'), 'someone-else');
    say(attack('mine'));
    await vi.waitFor(() => {
      expect(gm.query).toHaveBeenCalledOnce();
    });
    expect(gm.query.mock.calls[0]).toMatchObject([
      'mondarth-visualizer.report',
      { combat: 'combat', report: { type: 'use', use: { id: 'mine' } } },
    ]);
    hooks.run('updateActor', {}, {}, {}, 'me');
    turnTo(bear, 1);
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(gm.query).toHaveBeenCalledOnce();
    expect(combat.setFlag).not.toHaveBeenCalled();
  });

  test('a report that does not arrive is logged', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { say, gm } = createWorld({ isGM: false });
    gm.query.mockRejectedValue(new Error('Gone'));
    start();
    say(attack('mine'));
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalled();
    });
  });

  test('shows only their own characters, without naming targets, and says that nobody records', async () => {
    createWorld({ isGM: false, attended: false });
    start();
    const app = await open();
    expect(screen.getByText('Merric')).toBeInTheDocument();
    expect(screen.queryByText('Black Bear')).toBeNull();
    expect(screen.getByText(/No GM is connected/)).toBeInTheDocument();
    await app.close();
  });

  test('a reload picks up the cards already reported', async () => {
    const first = createWorld();
    start();
    first.say(attack('mine'));
    await vi.waitFor(() => {
      expect(first.recorded()?.uses).toHaveLength(1);
    });
    const record = first.recorded();
    const reloaded = createWorld({ isGM: false, ...(record && { record }), messages: first.messages });
    start();
    Object.assign(reloaded.messages[0] ?? {}, { rolls: [{ total: 2 }] });
    reloaded.hooks.run('updateChatMessage', {}, {});
    await vi.waitFor(() => {
      expect(reloaded.gm.query).toHaveBeenCalledOnce();
    });
  });
});

describe('optional modules', () => {
  test('are used only where active', () => {
    createWorld();
    expect(describeSystem().sources.map(({ id }) => id)).toEqual(['dnd5e']);
    createWorld({ modules: ['midi-qol', 'cat'] });
    expect(describeSystem().sources.map(({ id }) => id)).toEqual(['dnd5e', 'midi-qol']);
  });

  test("midi-qol's own count of what is spent is recorded", async () => {
    const { hooks, merric, recorded } = createWorld({ modules: ['midi-qol'] });
    start();
    hooks.run('updateActor', merric.actor, {}, {}, 'me');
    merric.actor.flags = { 'midi-qol': { actions: { action: true, reactionsUsed: 1 } } };
    hooks.run('updateActor', merric.actor, {}, {}, 'someone-else');
    hooks.run('updateActor', merric.actor, {}, {}, 'me');
    await vi.waitFor(() => {
      expect(recorded()?.spending).toEqual([
        { source: 'midi-qol', combatant: 'merric', budgets: { action: 1, bonusAction: 0, reaction: 1 } },
      ]);
    });
    const [merricsTurn] = new LiveTurns(foundryStore, comparisons).read().combatants;
    expect(merricsTurn?.turn.budgets[0]).toMatchObject({ id: 'action', min: 1, max: 1, of: 1 });
  });
});

test('nothing that was made with what described the game system before is shown once it is loaded again', async () => {
  const strike = createActivity({ id: 'attack', type: 'attack', attack: { type: { value: 'melee' } } });
  createWorld({ items: { [ATTACK.item]: createItem([strike]) }, record: recordOf(createUse({ activity: ATTACK })) });
  const live = new LiveTurns(foundryStore, comparisons);
  const shown = (): ReturnType<typeof live.read>['combatants'][number] | undefined => live.read().combatants[0];
  const before = shown();
  expect(shown()?.latest?.machines).toBe(before?.latest?.machines);
  expect(shown()?.turn.charts[0]?.machine).toBe(before?.turn.charts[0]?.machine);

  loadDnd5e();
  const after = shown();
  expect(after?.latest?.machines).not.toBe(before?.latest?.machines);
  expect(after?.turn.charts[0]?.machine).not.toBe(before?.turn.charts[0]?.machine);
  expect(await after?.latest?.machines).toEqual(await before?.latest?.machines);
  expect(after?.turn).toEqual(before?.turn);
});

describe('the window', () => {
  test('says so if there is no combat, or nobody to show', async () => {
    createWorld({ started: false });
    const app = await open();
    expect(screen.getByText('No combat has started. What is used outside combat appears here.')).toBeInTheDocument();
    await app.close();

    const { combat } = createWorld({ isGM: false });
    combat.turns = [];
    const empty = await open();
    expect(screen.getByText('There is nobody in this combat whose turns you can see.')).toBeInTheDocument();
    await empty.close();
  });

  test('describes every standing, use and wait', async () => {
    const { say, turnTo, bear, merric } = createWorld();
    start();
    const app = await open();
    say(createMessage());
    expect(await screen.findByText('⏳ Merric to roll')).toBeInTheDocument();
    const unexplained = (id: string): Dnd5eMessage =>
      createMessage({ id, type: 'attack', whisper: ['me'] }, { mastery: 'cleave', targets: [] });
    for (const id of ['1', '2', '3', '4']) say(unexplained(id));
    await waitFor(() => {
      expect(screen.getAllByText('Private roll')).toHaveLength(4);
    });
    expect(screen.getAllByText('– not explained by any known feature').length).toBeGreaterThan(0);
    turnTo(bear, 1);
    turnTo(merric, 2);
    expect(await screen.findByText('Round 2')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText('Private roll')).toBeNull();
    });
    await app.close();
  });

  test('describes a turn with Action Surge, and effects waiting to be applied', async () => {
    const { say, merric } = createWorld();
    Object.assign(merric.actor, { items: [{ system: { identifier: 'action-surge' } }] });
    start();
    const app = await open();
    const surge = { system: { identifier: 'action-surge' } } as never;
    say(
      createMessage(
        { id: 'surge', getAssociatedItem: () => surge },
        {
          activity: { id: 'use', type: 'utility' },
          activation: { type: '' },
          item: { id: 'surge', name: 'Action Surge', type: 'feat', uuid: 'Actor.merric.Item.surge' },
        },
      ),
    );
    say(createBlessCard({ concentration: null }));
    expect(await screen.findByText('Action: 1 of 2 spent')).toBeInTheDocument();
    expect(screen.getByText("⏳ Target's owner or GM to apply")).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: 'Turn' })).toBeInTheDocument();
    await app.close();
  });

  test('says how sure it is of a Cleave', async () => {
    const { say } = createWorld();
    start();
    const app = await open();
    const cleave = { mastery: 'cleave' };
    say(createMessage({ id: '1', type: 'attack', rolls: [{ total: 15 }] }, cleave));
    expect(await screen.findByText('Cleave: available')).toBeInTheDocument();
    const wolf = { ...BEAR, token: 'Scene.scene.Token.wolf' };
    say(createMessage({ id: '2', type: 'attack', rolls: [{ total: 15 }] }, { ...cleave, targets: [wolf] }));
    expect(await screen.findByText('Cleave: maybe spent')).toBeInTheDocument();
    expect(screen.getByText('attacks left: 0–1')).toBeInTheDocument();
    expect(screen.getByText(/Attack action or Cleave|Cleave.* or Attack action/)).toBeInTheDocument();
    await app.close();
  });

  test('opens whoever’s turn it is, until the user decides otherwise', async () => {
    const { turnTo, bear } = createWorld();
    start();
    const app = await open();
    const shown = (): boolean[] =>
      [...document.querySelectorAll('.combatants > details')].map(it => it.hasAttribute('open'));
    expect(shown()).toEqual([true, false]);
    turnTo(bear, 1);
    await waitFor(() => {
      expect(shown()).toEqual([false, true]);
    });
    await userEvent.click(screen.getByText('Merric'));
    turnTo(bear, 2);
    await waitFor(() => {
      expect(shown()).toEqual([true, true]);
    });
    await app.close();
  });

  test('is opened from the combat tracker, once however often that is rendered', async () => {
    const { hooks } = createWorld();
    const render = vi.spyOn(LiveTurnsApp.prototype, 'render').mockResolvedValue(undefined as never);
    registerTurnsButton(new LiveTurns(foundryStore, comparisons), registerPreferences(), new Differences(comparisons));
    const tracker = vi.fn();
    document.body.addEventListener('click', tracker);
    const right = '<div class="control-buttons right"><div class="spacer"></div></div>';
    for (const content of [right, '']) {
      document.body.innerHTML = `<header class="combat-tracker-header">${content}</header>`;
      hooks.run('renderCombatTracker', {}, document.body);
      hooks.run('renderCombatTracker', {}, document.body);
      await userEvent.click(screen.getByRole('button', { name: 'Show Turns' }));
    }
    expect(render.mock.calls).toEqual([[{ force: true }], [{ force: true }]]);
    expect(document.querySelector('.spacer')).toBeNull();
    // Foundry's tracker would pass it on to a combat that may not exist.
    expect(tracker).not.toHaveBeenCalled();
    document.body.removeEventListener('click', tracker);
  });
});

describe('the diagram of what is being used', () => {
  const halberd = (): Record<string, unknown> => {
    // As the Extra Attack that Merric has leaves the Attack action open.
    const strike = createActivity({ id: 'attack', type: 'attack', attack: { type: { value: 'melee' } } });
    return { 'Actor.merric.Item.halberd': Object.assign(createItem([strike]), createGuarded(['player'])) };
  };
  const turnDiagram = (): Promise<HTMLElement> => screen.findByRole('img', { name: 'Turn' });
  const drawn = (diagram: HTMLElement): string => diagram.textContent;

  test('appears in the state it is carried out in, and goes some time after it is over', async () => {
    const { say } = createWorld({ items: halberd() });
    start();
    const app = await open();
    expect(drawn(await turnDiagram())).not.toContain('Attack roll');
    say(createMessage());
    await waitFor(async () => {
      const diagram = drawn(await turnDiagram());
      expect(diagram).toContain('Halberd against Black Bear');
      expect(diagram).toContain('Attack roll');
      expect(diagram).toContain('Object interaction');
    });
    say(createMessage({ id: 'roll', type: 'attack', rolls: [{ total: 15 }] }, { origin: { id: 'card' } }));
    expect(await screen.findByText('– Attack action')).toBeInTheDocument();
    expect(drawn(await turnDiagram())).toContain('Halberd');
    await waitFor(
      async () => {
        expect(drawn(await turnDiagram())).not.toContain('Halberd');
      },
      { timeout: 6000 },
    );
    await app.close();
  }, 10_000);

  test('shows the outcome as it becomes known, also after the damage is rolled', async () => {
    const labels = { damages: [{ formula: '1d10', damageType: 'slashing' }] };
    const strike = createActivity({ id: 'attack', uuid: 'strike', type: 'attack', labels });
    const items = { [ATTACK.item]: Object.assign(createItem([strike]), createGuarded(['player'])) };
    const { say, hooks } = createWorld({ items });
    start();
    const app = await open();
    const steps = (): (string | undefined)[] =>
      [...document.querySelectorAll('[aria-current="step"]')].map(({ textContent }) =>
        ['Attack roll', 'Apply the results'].find(step => textContent.trim().startsWith(step)),
      );
    say(createMessage());
    await waitFor(() => {
      expect(steps()).toContain('Attack roll');
    });
    say(createMessage({ id: 'roll', type: 'attack', rolls: [{ total: 15 }] }, { origin: { id: 'card' } }));
    await waitFor(() => {
      expect(steps()).toContain('Apply the results');
    });
    hooks.run('dnd5e.damageActor', { uuid: BEAR.actor }, { hp: -7, temp: 0, total: -7 }, {}, 'gm');
    await waitFor(() => {
      expect(steps()).not.toContain('Apply the results');
    });
    expect(drawn(await turnDiagram())).toContain('Apply the results');
    await app.close();
  });

  const holdFor = async (seconds: string): Promise<void> => {
    const field = screen.getByRole('spinbutton', { name: /Keep finished diagrams/ });
    await fireEvent.input(field, { target: { value: seconds } });
    await fireEvent.change(field);
  };
  const attackOnce = (say: ReturnType<typeof createWorld>['say']): void => {
    say(createMessage());
    say(createMessage({ id: 'roll', type: 'attack', rolls: [{ total: 15 }] }, { origin: { id: 'card' } }));
  };

  test('stays until it is dismissed with a hold time of 0, also after the turn', async () => {
    const { say, turnTo, bear, game } = createWorld({ items: halberd() });
    start();
    const app = await open();
    expect(screen.getByRole('spinbutton')).toHaveValue(3);
    await holdFor('0');
    expect(game.settings.set).toHaveBeenCalledWith('mondarth-visualizer', 'holdTime', 0);
    say(createMessage());
    await waitFor(async () => {
      expect(drawn(await turnDiagram())).toContain('Attack roll');
    });
    // Nothing to dismiss while it goes on.
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
    say(createMessage({ id: 'roll', type: 'attack', rolls: [{ total: 15 }] }, { origin: { id: 'card' } }));
    expect(await screen.findByRole('button', { name: 'Dismiss' })).toBeInTheDocument();
    turnTo(bear, 1);
    await new Promise(resolve => setTimeout(resolve, 3300));
    expect(app.element).toHaveTextContent('Attack roll');

    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
    // With nothing left to show, the diagram of a turn that is over folds up.
    await waitFor(() => {
      expect(screen.getByText('Attack roll').closest('details')).not.toHaveAttribute('open');
    });
    await app.close();
  }, 10_000);

  test('goes after the time the user chose, also if that is chosen while it is held', async () => {
    const { say } = createWorld({ items: halberd() });
    start();
    const app = await open();
    await holdFor('0');
    attackOnce(say);
    await screen.findByRole('button', { name: 'Dismiss' });
    await holdFor('1');
    await waitFor(
      async () => {
        expect(drawn(await turnDiagram())).not.toContain('Halberd');
      },
      { timeout: 2000 },
    );
    await app.close();
  });

  test('is not held for a time that makes no sense', async () => {
    const { game } = createWorld();
    const app = await open();
    for (const wrong of ['', '-1', '61']) await holdFor(wrong);
    expect(game.settings.set).not.toHaveBeenCalled();
    expect(screen.getByRole('spinbutton')).toHaveValue(3);
    await app.close();
  });

  test('takes the place of the turn’s while the user focuses on the action', async () => {
    const { say, game } = createWorld({ items: halberd() });
    start();
    const app = await open();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Scope' }), 'Only current sub-chart');
    expect(game.settings.set).toHaveBeenCalledWith('mondarth-visualizer', 'scope', 'current');
    await waitFor(() => {
      expect(screen.queryByRole('img', { name: 'Turn' })).toBeNull();
    });
    say(createMessage());
    const action = await screen.findByRole('img', { name: 'Action' });
    expect(drawn(action)).toContain('Attack roll');
    expect(drawn(action)).not.toContain('Object interaction');
    expect(screen.queryByRole('img', { name: 'Turn' })).toBeNull();
    await app.close();
  });

  test('does not show while its chart is hidden, and the rest stays as it is', async () => {
    const { say, game } = createWorld({ items: halberd() });
    start();
    const app = await open();
    await game.settings.set('mondarth-visualizer', 'hiddenCharts', { merric: ['action'] });
    say(createMessage());
    expect((await screen.findAllByText('Halberd')).length).toBeGreaterThan(0);
    await waitFor(async () => {
      const diagram = await turnDiagram();
      expect(drawn(diagram)).not.toContain('Attack action open');
      expect(drawn(diagram)).not.toContain('Attack roll');
      expect(diagram.querySelector('[data-node="acting"]')).toHaveAttribute('aria-current', 'step');
    });
    await app.close();
  });

  test('is hidden with the chart it is in, from anywhere in it', async () => {
    const { say, game } = createWorld({ items: halberd() });
    start();
    const app = await open();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Scope' }), 'Only current sub-chart');
    say(createMessage());
    await fireEvent.contextMenu(await screen.findByText('Attack roll'));
    await userEvent.click(screen.getByRole('button', { name: /HideChart$/ }));
    expect(game.settings.set).toHaveBeenLastCalledWith('mondarth-visualizer', 'hiddenCharts', { merric: ['action'] });
    await waitFor(() => {
      expect(screen.queryByText('Attack roll')).toBeNull();
    });
    await app.close();
  });

  test('is followed, unless the user prefers otherwise', async () => {
    const scrollTo = vi.spyOn(Element.prototype, 'scrollTo').mockImplementation(() => undefined);
    const { say } = createWorld({ items: halberd() });
    start();
    const app = await open();
    await turnDiagram();
    await waitFor(() => {
      expect(scrollTo).toHaveBeenCalled();
    });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Do not scroll automatically' }));
    scrollTo.mockClear();
    say(createMessage());
    await waitFor(async () => {
      expect(drawn(await turnDiagram())).toContain('Attack roll');
    });
    expect(scrollTo).not.toHaveBeenCalled();
    await app.close();
  });

  test('of a Reaction appears in the diagram of that', async () => {
    const { say, turnTo, bear } = createWorld({ items: halberd() });
    start();
    const app = await open();
    turnTo(bear, 1);
    await userEvent.click(screen.getByText('Merric'));
    say(createMessage());
    expect(drawn(await screen.findByRole('img', { name: 'Reaction' }))).toContain('Attack roll');
    await app.close();
  });

  test('is not there for what the user may not see, or cannot be translated', async () => {
    const items = { 'Actor.merric.Item.halberd': createItem([createActivity({ id: 'attack' })]) };
    const player = createWorld({ isGM: false, items, record: recordOf(createUse({ activity: ATTACK })) });
    expect(await new LiveTurns(foundryStore, comparisons).read().combatants[0]?.latest?.machines).toEqual([]);
    expect(player.gm.query).not.toHaveBeenCalled();

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const broken = createActivity({
      id: 'attack',
      effects: [{ getEffect: () => Promise.reject(new Error('Gone')) }],
    });
    createWorld({ items: { [ATTACK.item]: createItem([broken]) }, record: recordOf(createUse({ activity: ATTACK })) });
    expect(await new LiveTurns(foundryStore, comparisons).read().combatants[0]?.latest?.machines).toEqual([]);
    expect(warn).toHaveBeenCalled();

    createWorld({ items: { [ATTACK.item]: createItem([]) }, record: recordOf(createUse({ activity: ATTACK })) });
    expect(await new LiveTurns(foundryStore, comparisons).read().combatants[0]?.latest?.machines).toEqual([]);
  });
});

describe('outside combat', () => {
  const items = (): Record<string, unknown> => {
    const strike = createActivity({ id: 'attack', type: 'attack', attack: { type: { value: 'melee' } } });
    return { [ATTACK.item]: Object.assign(createItem([strike]), createGuarded(['player'])) };
  };
  const roll = createMessage({ id: 'roll', type: 'attack', rolls: [{ total: 15 }] }, { origin: { id: 'card' } });
  const outside = (): CombatRecord | undefined => foundryStore.read('outside');
  const shown = (): HTMLElement | null => screen.queryByRole('region', { name: 'Merric' });

  test('what is used is recorded, drawn alone, and goes some time after it is over', async () => {
    const { say, game } = createWorld({ started: false, items: items() });
    start();
    const app = await open();
    void game.settings.set('mondarth-visualizer', 'holdTime', 1);
    say(createMessage());
    const diagram = await screen.findByRole('img', { name: 'Halberd against Black Bear' });
    expect(diagram).toHaveTextContent('Attack roll');
    expect(screen.queryByRole('img', { name: 'Turn' })).toBeNull();
    say(roll);
    await waitFor(() => {
      expect(outside()?.uses.map(({ id }) => id)).toEqual(['roll']);
    });
    expect(shown()).toBeInTheDocument();
    await waitFor(
      () => {
        expect(shown()).toBeNull();
      },
      { timeout: 3000 },
    );
    await app.close();
  });

  test('can be dismissed at any time, and comes back as it goes on', async () => {
    const { say, game } = createWorld({ started: false, items: items() });
    start();
    const app = await open();
    void game.settings.set('mondarth-visualizer', 'holdTime', 0);
    void game.settings.set('mondarth-visualizer', 'doNotFollow', true);
    say(createMessage());
    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    expect(shown()).toBeNull();
    say(roll);
    await waitFor(() => {
      expect(shown()).toBeInTheDocument();
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    expect(shown()).toBeNull();
    await app.close();

    const reopened = await open();
    expect(shown()).toBeNull();
    await reopened.close();
  });

  test('is shown beside the turns of a combat that the actor takes no part in', async () => {
    const { say, combat, bear } = createWorld();
    Object.assign(combat, { combatants: [bear], turns: [bear], combatant: bear });
    start();
    const app = await open();
    say(createMessage());
    await waitFor(() => {
      expect(shown()).toHaveTextContent('Halberd against Black Bear');
    });
    expect(await screen.findByRole('img', { name: 'Turn' })).toBeInTheDocument();
    await app.close();
  });

  test('is private if the roll is, and gone with its card or without access to the actor', async () => {
    const { say, hooks, messages, merric } = createWorld({ isGM: true, started: false });
    start();
    const live = new LiveTurns(foundryStore, comparisons);
    say(createMessage({ whisper: ['gm'] }));
    await waitFor(() => {
      expect(live.read().outside).toHaveLength(1);
    });
    const app = await open();
    expect(shown()).toHaveTextContent('Private roll');
    await app.close();

    merric.actor.testUserPermission = () => false;
    expect(live.read().outside).toEqual([]);
    merric.actor.testUserPermission = () => true;
    expect(live.read().outside).toHaveLength(1);

    const [card] = messages.splice(0);
    expect(live.read().outside).toEqual([]);
    hooks.run('deleteChatMessage', card, {}, 'me');
    await waitFor(() => {
      expect(outside()?.uses).toEqual([]);
    });
  });

  test('a card counts no longer once another of the actor does, and an actor is needed', async () => {
    const { say, hooks } = createWorld({ started: false });
    start();
    say(createMessage({ getAssociatedActor: () => null, id: 'nobody' }));
    say(createMessage({ id: '1' }));
    await waitFor(() => {
      expect(outside()?.uses.map(({ id }) => id)).toEqual(['1']);
    });
    say(createBlessCard());
    await waitFor(() => {
      expect(outside()?.uses.map(({ id }) => id)).toEqual(['bless']);
    });
    hooks.run('updateChatMessage', {}, {});
    await new Promise(resolve => setTimeout(resolve, 80));
    expect(outside()?.uses.map(({ id }) => id)).toEqual(['bless']);
  });

  test('a player reports it to the GM', async () => {
    const { say, gm } = createWorld({ isGM: false, started: false });
    start();
    say(createMessage());
    await waitFor(() => {
      expect(gm.query).toHaveBeenCalledOnce();
    });
    expect(gm.query.mock.calls[0]?.[1]).toMatchObject({
      combat: 'outside',
      report: { type: 'use', use: { combatant: 'Actor.merric', turn: { round: 0 } } },
    });
  });
});

describe('tracking activity', () => {
  const BLESS = 'Actor.merric.Item.bless';
  const guarded = (activity: ReturnType<typeof createActivity>, name: string): unknown =>
    Object.assign(createItem([activity]), createGuarded(['player']), { name });
  const items = (): Record<string, unknown> => ({
    [ATTACK.item]: guarded(createActivity({ id: 'attack', type: 'attack' }), 'Halberd'),
    [BLESS]: guarded({ ...bless, id: 'cast' }, 'Bless'),
  });
  const happens = (event: DomainEvent, subject: string, data: Record<string, unknown>): Observation => ({
    event,
    subject,
    targets: [],
    certainty: 'recorded',
    provenance: { origin: 'dnd5e', ref: 'test' },
    data,
  });

  /**
   * Play a Bless on the bear.
   * @param events - What happens after it was applied
   * @returns Its run
   */
  const blessing = async (...events: Observation[]): Promise<RecordedRun> => {
    const definitions = await findMachines({ item: BLESS, id: 'cast' });
    const participants = { source: ['Actor.merric'], target: ['Actor.bear'] };
    let run = startRun(definitions[0]?.id ?? '', participants, { definitions });
    for (const event of [happens('effect.applied', 'Actor.bear', {}), ...events]) {
      run = advance(run, event, { definitions });
    }
    const lasting = lastingOf(run, definitions);
    const activity = { item: BLESS, id: 'cast' };
    return { actor: 'Actor.merric', card: 'bless', round: 1, activity, run, ...(lasting && { lasting }) };
  };
  const damaged = happens('damage.taken', 'Actor.merric', {});
  const failed = happens('roll.save', 'Actor.merric', { success: false });

  const track = async (holdTime = 1): Promise<void> => {
    await game.settings.set('mondarth-visualizer', 'holdTime', holdTime);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Scope' }), 'Only current sub-chart');
  };
  const panel = (name: RegExp): HTMLDetailsElement | null | undefined =>
    screen.queryByText(name, { selector: 'summary' })?.closest('details');

  const sectionBox = (name: string): HTMLElement => screen.getByRole('checkbox', { name, hidden: true });

  test('shows only what is being used, whoever uses it, and nothing of it once it is over', async () => {
    const { say } = createWorld({ items: items() });
    start();
    const app = await open();
    await track();
    await waitFor(() => {
      expect(screen.queryByRole('img', { name: 'Turn' })).toBeNull();
    });
    const turn = (name: string): HTMLDetailsElement | null | undefined =>
      screen.getByText(name, { selector: '.name' }).closest('details');
    expect(turn('Black Bear')).not.toHaveAttribute('open');

    // Out of its turn, so its panel opens by itself, and closes again after a while.
    say(createMessage({ id: 'bite', speaker: { actor: 'bear', token: 'bear-token' } }));
    await waitFor(() => {
      expect(turn('Black Bear')).toHaveAttribute('open');
    });
    say(createMessage({ id: 'roll', type: 'attack', rolls: [{ total: 1 }] }, { origin: { id: 'bite' } }));
    await waitFor(
      () => {
        expect(turn('Black Bear')).not.toHaveAttribute('open');
      },
      { timeout: 3000 },
    );
    await app.close();
  });

  test('leaves out the sections that the user does not want, for everybody', async () => {
    const { combat } = createWorld({ items: items() });
    const app = await open();
    await combat.setFlag('mondarth-visualizer', 'record', { ...emptyRecord(), runs: [await blessing()] });
    await screen.findByText(/^Bless \(Merric\)/);
    expect(await screen.findByRole('img', { name: 'Turn' })).toBeInTheDocument();
    for (const name of ['Turn', 'Reaction', 'Lasting effects']) {
      expect(sectionBox(name)).toBeChecked();
      await userEvent.click(sectionBox(name));
    }
    await waitFor(() => {
      expect(screen.queryByRole('img', { name: 'Turn' })).toBeNull();
      expect(screen.queryByText('Reaction', { selector: 'summary' })).toBeNull();
      expect(screen.queryByText(/^Bless \(Merric\)/)).toBeNull();
    });
    // What is left to say of a turn stays.
    expect(screen.getAllByText('Action: available')).not.toEqual([]);
    await userEvent.click(sectionBox('Turn'));
    expect(await screen.findByRole('img', { name: 'Turn' })).toBeInTheDocument();
    await app.close();
  });

  test('counts the turns of an action of several turns', async () => {
    const IDENTIFY = 'Actor.merric.Item.identify';
    const spell = { ...identify, id: 'cast' };
    const { combat } = createWorld({ items: { ...items(), [IDENTIFY]: guarded(spell, 'Identify') } });
    const app = await open();
    const activity = { item: IDENTIFY, id: 'cast' };
    const definitions = await findMachines(activity);
    const cast = happens('activity.use', 'Actor.merric', { ritual: false });
    const begun = advance(
      startRun(definitions[0]?.id ?? '', { source: ['Actor.merric'], target: [] }, { definitions }),
      cast,
      { definitions },
    );
    const tell = async (round: number, ...events: Observation[]): Promise<void> => {
      const run = events.reduce(
        (before, event) => advance(before, event, { definitions, hasStatus: () => false }),
        begun,
      );
      const lasting = lastingOf(run, definitions);
      const recorded = {
        actor: 'Actor.merric',
        card: 'identify',
        round: 1,
        activity,
        run,
        ...(lasting && { lasting }),
      };
      const turns = [{ round, combatant: 'merric' }];
      await combat.setFlag('mondarth-visualizer', 'record', { ...emptyRecord(), turns, runs: [recorded] });
    };
    const next = [happens('turn.end', 'Actor.merric', {}), happens('turn.start', 'Actor.merric', {})];
    await tell(2, ...next);
    expect(await screen.findByText('Identify: turn 2 of 10')).toBeInTheDocument();
    expect(screen.getByText('Action: spent')).toBeInTheDocument();

    // Something else took the Action, so it is not taken twice.
    await tell(2, ...next, happens('activity.use', 'Actor.merric', { cost: 'action' }));
    await waitFor(() => {
      expect(screen.queryByText('Identify: turn 2 of 10')).toBeNull();
    });
    expect(screen.queryByText('Action: spent')).toBeNull();

    await tell(2, ...next);
    await track();
    expect(await screen.findByText(/^Identify: turn 2 of 10\. dnd5e does not wait/)).toBeInTheDocument();
    await app.close();
  });

  test('takes the Action of each turn of an action that waits for the last, before anything is used', async () => {
    const IDENTIFY = 'Actor.merric.Item.identify';
    const spell = { ...identify, id: 'cast' };
    const { combat } = createWorld({ items: { ...items(), [IDENTIFY]: guarded(spell, 'Identify') } });
    const app = await open();
    const activity = { item: IDENTIFY, id: 'cast' };
    const definitions = await findMachines(activity, { held: true });
    const run = advance(
      startRun(definitions[0]?.id ?? '', { source: ['Actor.merric'], target: [] }, { definitions }),
      happens('action.begun', 'Actor.merric', { ritual: false }),
      { definitions },
    );
    const recorded = {
      actor: 'Actor.merric',
      card: 'effect',
      casting: 'effect',
      round: 1,
      activity,
      run,
      lasting: lastingOf(run, definitions) ?? 'ongoing',
    };
    const bite = createUse({ id: 'bite', card: 'bite', combatant: 'bear' });
    const turns = [{ round: 1, combatant: 'merric' }];
    const record = { ...emptyRecord(), turns, uses: [bite], runs: [recorded] };
    await combat.setFlag('mondarth-visualizer', 'record', record);
    // Unlike one that does not wait, no use shows that the Action of the first turn is spent.
    expect(await screen.findByText('Identify: turn 1 of 10')).toBeInTheDocument();
    expect(screen.getByText('Action: spent')).toBeInTheDocument();

    // It still took the Action of that turn after it was stopped, but does not go on.
    const stopped = advance(run, happens('effect.removed', 'Actor.merric', {}), { definitions });
    await combat.setFlag('mondarth-visualizer', 'record', { ...record, runs: [{ ...recorded, run: stopped }] });
    expect(await screen.findByText('Identify: broken off on turn 1 of 10')).toBeInTheDocument();
    expect(screen.getByText('Action: spent')).toBeInTheDocument();
    await combat.setFlag('mondarth-visualizer', 'record', record);

    await track();
    expect(await screen.findByText(/^Identify: turn 1 of 10\. Only its last turn costs anything/)).toBeInTheDocument();
    await app.close();
  });

  test('lists what lasts, opens it as something happens to it, and leaves it out after it ended', async () => {
    const { combat } = createWorld({ items: items() });
    const app = await open();
    await track();
    const tell = async (run: RecordedRun): Promise<void> => {
      await combat.setFlag('mondarth-visualizer', 'record', { ...emptyRecord(), runs: [run] });
    };
    await tell(await blessing());
    const listed = /^Bless \(Merric\)/;
    await waitFor(() => {
      expect(panel(listed)).toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: 'Lasting effects' })).toBeInTheDocument();
    expect(panel(listed)).not.toHaveAttribute('open');

    await userEvent.click(screen.getByText(listed));
    const diagram = await screen.findByRole('img', { name: listed });
    expect(diagram).toHaveTextContent('Concentrating');
    expect(diagram).toHaveTextContent('Blessed');
    expect(diagram).not.toHaveTextContent('Apply the results');
    await userEvent.click(screen.getByText(listed));
    expect(panel(listed)).not.toHaveAttribute('open');

    // It stays open while the save is awaited, and for a while after.
    await tell(await blessing(damaged));
    await waitFor(() => {
      expect(panel(listed)).toHaveAttribute('open');
    });
    await new Promise(resolve => setTimeout(resolve, 1200));
    expect(panel(listed)).toHaveAttribute('open');
    await tell(await blessing(damaged, happens('roll.save', 'Actor.merric', { success: true })));
    await waitFor(
      () => {
        expect(panel(listed)).not.toHaveAttribute('open');
      },
      { timeout: 3000 },
    );
    await tell(await blessing(damaged, failed));
    await waitFor(() => {
      expect(panel(listed)).toHaveAttribute('open');
    });
    await waitFor(
      () => {
        expect(screen.queryByText(listed)).toBeNull();
      },
      { timeout: 3000 },
    );
    expect(screen.queryByRole('heading', { name: 'Lasting effects' })).toBeNull();
    await app.close();
  }, 15_000);

  test('marks a save for Concentration with another DC at its own state', async () => {
    const { combat } = createWorld({ items: items() });
    const app = await open();
    await track();
    await combat.setFlag('mondarth-visualizer', 'record', { ...emptyRecord(), runs: [await blessing()] });
    await userEvent.click(await screen.findByText(/^Bless \(Merric\)/));
    await screen.findByRole('img', { name: /^Bless/ });
    expect(document.querySelector('.differs')).toBeNull();

    const damage = { effects: ['held'], card: 'bless', damage: { amount: 24 } };
    comparisons.hear(happens('concentration.damaged', 'Actor.merric', damage));
    comparisons.hear(happens('save.requested', 'Actor.merric', { dc: 10 }));
    await waitFor(() => {
      expect(document.querySelectorAll('.differs')).toHaveLength(1);
    });
    await app.close();
  });

  test('keeps what ended until it is dismissed with a hold time of 0', async () => {
    const { combat } = createWorld({ items: items() });
    const app = await open();
    await track(0);
    const runs = [await blessing()];
    await combat.setFlag('mondarth-visualizer', 'record', { ...emptyRecord(), runs });
    await screen.findByText(/^Bless/);
    const ended = [await blessing(damaged, failed)];
    await combat.setFlag('mondarth-visualizer', 'record', { ...emptyRecord(), runs: ended });
    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(/^Bless/)).toBeNull();
    await app.close();
  });

  test('tells a player nothing of what they may not see, and does not list what is still being used', async () => {
    const world = createWorld({ items: items() });
    const run = await blessing();
    const lasting = (): unknown[] => new LiveTurns(foundryStore, comparisons).read().lasting;
    const tell = (record: Partial<CombatRecord>): Promise<unknown> =>
      world.combat.setFlag('mondarth-visualizer', 'record', { ...emptyRecord(), ...record });
    await tell({ runs: [run] });
    expect(lasting()).toHaveLength(1);
    await tell({ runs: [run], uses: [createUse({ id: 'bless', waitsFor: { role: 'target', for: 'application' } })] });
    expect(lasting()).toEqual([]);
    await tell({ runs: [run, { ...run, actor: 'Actor.bear', card: 'other' }] });
    expect(lasting()).toHaveLength(1);
    world.merric.actor.testUserPermission = () => false;
    expect(lasting()).toEqual([]);
  });

  test('what lasts beyond a combat is kept as that is deleted', async () => {
    const { hooks, combat } = createWorld({ items: items() });
    start();
    const turns = [{ round: 1, combatant: 'merric' }];
    await combat.setFlag('mondarth-visualizer', 'record', { ...emptyRecord(), turns, runs: [await blessing()] });
    hooks.run('deleteCombat', combat);
    await waitFor(() => {
      expect(foundryStore.read('outside')?.runs).toMatchObject([{ card: 'bless', round: 0 }]);
    });
  });
});

describe('what the GM allows outside combat', () => {
  const roll = createMessage({ id: 'roll', type: 'attack', rolls: [{ total: 15 }] }, { origin: { id: 'card' } });
  const uses = (): (string | undefined)[] =>
    new LiveTurns(foundryStore, comparisons).read().outside.map(({ use }) => use.name);
  const settle = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 80));
  const choose = (basis: string): Promise<void> =>
    userEvent.selectOptions(screen.getByRole('combobox', { name: 'Allow' }), basis);

  test('is chosen in the window, and what it does not allow is not shown', async () => {
    const { say } = createWorld({ started: false });
    start();
    const app = await open();
    await userEvent.click(screen.getByText('Outside combat: everything is allowed'));
    await choose('No attacks or spells');
    expect(await screen.findByText('Outside combat: no attacks or spells')).toBeInTheDocument();
    say(createMessage());
    await settle();
    expect(uses()).toEqual([]);

    await choose('Attacks and spells as switched');
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Spells' }));
    expect(await screen.findByText('Outside combat: attacks not allowed, spells allowed')).toBeInTheDocument();
    say(createMessage({ id: 'second' }));
    await settle();
    expect(uses()).toEqual([]);
    say(createBlessCard());
    await waitFor(() => {
      expect(uses()).toEqual(['Bless']);
    });
    await app.close();
  });

  test('a limit counts the attacks of one Action together, until the GM resets it', async () => {
    const { say } = createWorld({ started: false });
    start();
    const app = await open();
    await userEvent.click(screen.getByText('Outside combat: everything is allowed'));
    await choose('A number of Actions');
    // Merric has Extra Attack.
    say(createMessage());
    say(roll);
    say(attack('again'));
    expect(await screen.findByText(/Merric: 1 of 1 spent/)).toBeInTheDocument();
    expect(uses()).toEqual(['Halberd']);
    say(createBlessCard());
    await waitFor(() => {
      expect(uses()).toEqual([]);
    });

    await userEvent.click(screen.getByRole('button', { name: 'Reset Merric' }));
    expect(screen.queryByText(/Merric: /)).toBeNull();
    say(attack('third'));
    expect(await screen.findByText(/Merric: 1 of 1 spent/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reset Merric' }));
    say(attack('fourth'));
    expect(await screen.findByText(/Merric: 1 of 1 spent/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reset all' }));
    expect(screen.queryByText(/Merric: /)).toBeNull();

    const actions = screen.getByRole('spinbutton', { name: /Actions for each character/ });
    await fireEvent.change(actions, { target: { value: '0' } });
    expect(actions).toHaveValue(1);
    await fireEvent.change(actions, { target: { value: '3' } });
    expect(await screen.findByText('Outside combat: Actions for each character: 3')).toBeInTheDocument();
    await app.close();
  });

  test('a player sees the rule and what their characters spent, and cannot change them', async () => {
    const { say, game } = createWorld({ started: false });
    await game.settings.set('mondarth-visualizer', 'outsideRules', { basis: 'limit' });
    start();
    say(createBlessCard());
    await waitFor(() => {
      expect(uses()).toEqual(['Bless']);
    });
    game.user = { id: 'player', name: 'Player', isGM: false };
    const app = await open();
    expect(screen.getByText('Outside combat: Actions for each character: 1')).toBeInTheDocument();
    expect(screen.getByText('Merric: 1 of 1 spent')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Reset/ })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Allow' })).toBeNull();
    await app.close();
  });

  test('an exception for a single item goes before the rule, and is listed for none', async () => {
    const { say, game } = createWorld({ started: false });
    await game.settings.set('mondarth-visualizer', 'outsideRules', { basis: 'nothing' });
    start();
    const item = { getFlag: () => 'allowed', system: { identifier: 'halberd' } };
    say(createMessage({ getAssociatedItem: () => item as never }));
    await waitFor(() => {
      expect(uses()).toEqual(['Halberd']);
    });
  });

  test('an exception for every item of a kind can be taken back in the window', async () => {
    const { say, game } = createWorld({ started: false });
    const exceptions = [{ type: 'spell', identifier: 'bless', name: 'Bless', ruling: 'allowed' }];
    await game.settings.set('mondarth-visualizer', 'outsideRules', { basis: 'nothing', exceptions });
    start();
    say(createBlessCard());
    await waitFor(() => {
      expect(uses()).toEqual(['Bless']);
    });
    const app = await open();
    await userEvent.click(screen.getByText('Outside combat: no attacks or spells'));
    expect(screen.getByText(/Bless: allowed/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove the exception for Bless' }));
    await waitFor(() => {
      expect(screen.queryByText(/Bless: allowed/)).toBeNull();
    });
    // What was allowed when it was used stays.
    expect(uses()).toEqual(['Bless']);
    await app.close();
  });
});

describe('what a combatant cannot use', () => {
  test('is listed with the reason, and shown as unavailable only if the user wants to see it', async () => {
    createWorld();
    const app = await open();
    const [ofMerric] = screen.getAllByText(/^Hidden states/);
    expect(ofMerric).toHaveTextContent('Hidden states (7)');
    expect(ofMerric?.closest('details')).not.toHaveAttribute('open');
    const reasons = ofMerric?.closest('details')?.textContent;
    expect(reasons).toContain('Spell slot: needs spell slots.');
    expect(reasons).toContain('Polearm Master: needs the Polearm Master feature or feat.');
    expect(reasons).not.toContain('Cleave');
    const diagram = await screen.findByRole('img', { name: 'Turn' });
    expect(diagram).toHaveTextContent('Cleave');
    expect(diagram).not.toHaveTextContent('Spell slot');
    expect(screen.queryByText(/^Bonus Action: /)).toBeNull();

    await userEvent.click(screen.getByRole('checkbox', { name: 'Hide inaccessible activities' }));
    await waitFor(() => {
      expect(screen.getByRole('img', { name: 'Turn' })).toHaveTextContent('Spell slot');
    });
    expect(screen.queryByText(/^Hidden states/)).toBeNull();
    expect(screen.getAllByText('Bonus Action: unavailable')).toHaveLength(2);
    await app.close();
  });
});

describe('a combatant at 0 Hit Points', () => {
  test('has nothing available, from the moment it drops until it is healed', async () => {
    const { merric, hooks } = createWorld();
    const app = await open();
    const setHitPoints = (value: number): void => {
      Object.assign(merric.actor, { system: { attributes: { hp: { value, max: 20 } } } });
      hooks.run('updateActor', merric.actor);
    };
    expect(screen.getAllByText('Action: available')).toHaveLength(2);
    setHitPoints(0);
    expect(await screen.findByText('Action: unavailable')).toBeInTheDocument();
    expect(screen.getByText('Reaction: unavailable')).toBeInTheDocument();
    await waitFor(() => {
      expect(document.querySelector('[data-node="action.unavailable"]')).toHaveAttribute('aria-current', 'step');
    });
    setHitPoints(1);
    await waitFor(() => {
      expect(screen.getAllByText('Action: available')).toHaveLength(2);
    });
    await app.close();
  });
});

describe('comparing with what was expected', () => {
  const ATTACK_ID = { id: 'attack', type: 'attack' };
  const sword = createActivity({
    ...ATTACK_ID,
    uuid: `${ATTACK.item}.Activity.attack`,
    labels: { damages: [{ formula: '1d10', damageType: 'slashing' }] },
  });
  const items = {
    [ATTACK.item]: { ...createItem([sword]), name: 'Halberd', uuid: ATTACK.item },
    [BEAR.actor]: { uuid: BEAR.actor, name: 'Black Bear', system: { attributes: { ac: { value: 11 } } } },
  };
  const played = (world: World = {}) => {
    const play = createWorld({ ...world, items });
    vi.stubGlobal('CONFIG', { ...CONFIG, Dice: { DamageRoll: FakeDamageRoll } });
    const origin = { id: 'card' };
    const applyDamage = (amount: number): void => {
      const note = { message: 'ChatMessage.damage', card: 'card', amount };
      play.hooks.run('updateActor', items[BEAR.actor], {}, { 'mondarth-visualizer': note }, 'gm');
    };
    start();
    return {
      ...play,
      applyDamage,
      fight: (): void => {
        play.say(createMessage());
        play.say(
          createMessage(
            { id: 'attack', uuid: 'ChatMessage.attack', type: 'attack', rolls: [{ total: 15 }] },
            { origin },
          ),
        );
        const rolls = [new FakeDamageRoll(9, { type: 'slashing' })];
        play.say(createMessage({ id: 'damage', uuid: 'ChatMessage.damage', type: 'damage', rolls }, { origin }));
      },
    };
  };
  const marks = (): (string | null)[] =>
    screen
      .queryAllByRole('listitem', { hidden: true })
      .flatMap(({ textContent, parentElement }) =>
        parentElement?.classList.contains('read-out') ? [textContent] : [],
      );
  const TWICE = 'Black Bear, damage: expected 9 · applied 18 · no reason known';

  test.each([
    ['in a turn', true],
    ['outside combat', false],
  ])('marks the state where they differ, %s, until the GM hides the marks', async (_name, started) => {
    const { fight, applyDamage, hooks } = played({ started });
    const app = await open();
    fight();
    await screen.findByRole('img', { name: started ? 'Turn' : /^Halberd/ });
    applyDamage(9);
    await new Promise(resolve => setTimeout(resolve, 80));
    expect(marks()).toEqual([]);
    applyDamage(9);
    await waitFor(() => {
      expect(marks()).toEqual([TWICE]);
    });
    Object.assign(HTMLElement.prototype, { showPopover: vi.fn() });
    const marked = document.querySelector('.differs');
    expect(marked?.getAttribute('data-node')).toMatch(/hit\.apply$/);
    await fireEvent.pointerMove(marked ?? document.body, { clientX: 9, clientY: 9 });
    expect(await screen.findByRole('tooltip', { hidden: true })).toHaveTextContent('expected 9 · applied 18');
    // Only what is noted on this card matters.
    hooks.run('updateChatMessage', createMessage({ id: 'another' }), {});
    hooks.run('updateChatMessage', createMessage(), {});

    await userEvent.click(screen.getByRole('checkbox', { name: 'Mark unexpected results' }));
    await waitFor(() => {
      expect(marks()).toEqual([]);
    });
    await app.close();
  });

  test('lists what differs until the GM dismisses it, and keeps what the GM wants to', async () => {
    const { fight, applyDamage, game, messages } = played({ started: false });
    const copyPlainText = vi.fn(() => Promise.resolve());
    const saveDataToFile = vi.fn();
    Object.assign(game, { version: '14.371', clipboard: { copyPlainText } });
    Object.assign(game.system, { title: 'D&D', version: '6.1.2' });
    game.modules.set('midi-qol', { active: true, title: 'Midi QOL', version: '14.7.5' } as never);
    game.modules.set('cat', { active: false, title: 'CAT' });
    vi.stubGlobal('foundry', { ...foundry, utils: { ...foundry.utils, saveDataToFile } });
    const app = await open();
    fight();
    applyDamage(18);
    expect(await screen.findByText('Differences (1)')).toBeInTheDocument();
    // It stays, also without its card, and another attack from the same card is one of its own.
    messages.splice(0);
    fight();
    applyDamage(4);
    expect(await screen.findByText('Differences (2)')).toBeInTheDocument();
    expect(
      screen.getAllByText(/^Black Bear, damage: /, { selector: 'p' }).map(({ textContent }) => textContent),
    ).toEqual(['Black Bear, damage: expected 9 · applied 4 · no reason known', TWICE]);
    expect(screen.getAllByText('Halberd, Merric')).toHaveLength(2);

    const [, older] = screen.getAllByRole('button', { name: 'Keep: Halberd, Merric' });
    await userEvent.click(older ?? document.body);
    expect(await screen.findByText('Differences (1)')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Kept (1)'));
    expect(screen.getAllByText(TWICE, { selector: 'p' })).toHaveLength(1);
    const kept = game.settings.get('mondarth-visualizer', 'keptCases') as KeptCase[];
    expect(kept).toMatchObject([
      { item: 'Halberd', source: 'Merric', versions: { Foundry: '14.371', 'D&D': '6.1.2', 'Midi QOL': '14.7.5' } },
    ]);
    expect(kept[0]?.events.map(({ event }) => event)).toContain('activity.use');
    expect(kept[0]?.versions).not.toHaveProperty('CAT');

    const [current, saved] = screen.getAllByRole('button', { name: 'Copy report: Halberd, Merric' });
    await userEvent.click(current ?? document.body);
    await userEvent.click(saved ?? document.body);
    expect(copyPlainText.mock.calls).toEqual([
      [expect.stringContaining('Target 1, damage: expected 9 · applied 4')],
      [expect.stringContaining('Target 1, damage: expected 9 · applied 18')],
    ]);
    expect(copyPlainText).not.toHaveBeenCalledWith(expect.stringMatching(/Merric|Bear/));

    await userEvent.click(screen.getByRole('button', { name: 'Export kept' }));
    expect(saveDataToFile).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('"format": 1'),
      'application/json',
      'mondarth-visualizer-cases.json',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Delete: Halberd, Merric' }));
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss: Halberd, Merric' }));
    await waitFor(() => {
      expect(screen.queryByText(/^(Differences|Kept) \(/)).toBeNull();
    });
    // What was dismissed does not come back.
    applyDamage(1);
    await new Promise(resolve => setTimeout(resolve, 80));
    expect(screen.queryByText(/^Differences \(/)).toBeNull();
    fight();
    applyDamage(18);
    fight();
    applyDamage(18);
    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss all' }));
    await waitFor(() => {
      expect(screen.queryByText(/^Differences \(/)).toBeNull();
    });
    await app.close();
  });

  test('lists an effect that somebody was given in spite of a miss', async () => {
    const { say, hooks } = played({ started: false });
    const prone = {
      uuid: `${ATTACK.item}.ActiveEffect.prone`,
      name: 'Prone',
      statuses: new Set<string>(),
      duration: { value: null },
      system: {},
    };
    const strike = createActivity({ ...ATTACK_ID, effects: [{ getEffect: () => prone }] });
    Object.assign(items[ATTACK.item] ?? {}, createItem([strike]));
    const app = await open();
    say(createMessage());
    const rolls = [{ total: 4 }];
    say(createMessage({ id: 'attack', type: 'attack', rolls }, { origin: { id: 'card' }, targets: [BEAR] }));
    const given = {
      ...prone,
      active: true,
      duration: {},
      _stats: { duplicateSource: prone.uuid },
      system: { origin: { message: 'ChatMessage.card' } },
      parent: { documentName: 'Actor', uuid: BEAR.actor, effects: [] },
    };
    hooks.run('createActiveEffect', given);
    expect(await screen.findByText('Differences (1)')).toBeInTheDocument();
    expect(
      screen.getByText('Black Bear, effects: expected no effects · applied Prone · no reason known', { selector: 'p' }),
    ).toBeInTheDocument();
    await app.close();
  });

  test('is for a GM only', async () => {
    const { fight, applyDamage } = played({ isGM: false, started: false });
    const app = await open();
    fight();
    applyDamage(18);
    await new Promise(resolve => setTimeout(resolve, 80));
    expect(marks()).toEqual([]);
    expect(comparisons.of('card')).toEqual([]);
    expect(comparisons.differing()).toEqual([]);
    expect(screen.queryByText(/^Differences/)).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Mark unexpected results' })).toBeNull();
    await app.close();
  });

  test('keeps only what belongs to the latest cards', () => {
    const { hooks } = createWorld({ items });
    const judge = vi.fn((_card: string): Judgement => ({ applied: true, finished: true, targets: {} }));
    comparisons = new Comparisons(() => ({ ...describeSystem().comparison, judge }), nameOfDocument);
    start();
    for (let card = 0; card <= 51; card++) {
      const note = { message: 'ChatMessage.damage', card: `card${String(card)}`, amount: 1 };
      hooks.run('updateActor', items[BEAR.actor], {}, { 'mondarth-visualizer': note }, 'gm');
    }
    judge.mockClear();
    hooks.run('updateChatMessage', { id: 'card0' }, {});
    expect(judge).not.toHaveBeenCalled();
    hooks.run('updateChatMessage', { id: 'card51' }, {});
    expect(judge).toHaveBeenCalledExactlyOnceWith('card51');
  });
});

describe('hiding a state diagram', () => {
  const chartWith = (node: string): Element => {
    const found = document.querySelector(`[data-node="${node}"]`);
    if (!found) throw new Error(`No ${node}`);
    return found;
  };
  const HIDE = { name: /HideChart$/ };
  const hide = async (node: Element): Promise<void> => {
    await fireEvent.contextMenu(node);
    await userEvent.click(screen.getByRole('button', HIDE));
  };

  test('takes it out of the turn, and lists it until the user shows it again', async () => {
    const { game } = createWorld();
    const app = await open();
    const diagram = await screen.findByRole('img', { name: 'Turn' });
    expect(diagram).toHaveTextContent('Object interaction');
    // Whatever is in a chart stands for it.
    await hide(chartWith('interaction.available'));
    expect(game.settings.set).toHaveBeenCalledWith('mondarth-visualizer', 'hiddenCharts', { merric: ['interaction'] });
    await waitFor(() => {
      expect(screen.getByRole('img', { name: 'Turn' })).not.toHaveTextContent('Object interaction');
    });
    const [ofMerric, ofBear] = screen.getAllByText(/^Hidden states/).map(({ parentElement }) => parentElement);
    expect(ofMerric).toHaveTextContent('Hidden states (8)');
    expect(ofMerric).toHaveTextContent('Object interaction: Hidden by player');
    expect(ofBear).not.toHaveTextContent('Hidden by player');

    await userEvent.click(screen.getByRole('button', { name: 'Show Object interaction', hidden: true }));
    expect(game.settings.set).toHaveBeenLastCalledWith('mondarth-visualizer', 'hiddenCharts', {});
    await waitFor(() => {
      expect(screen.getByRole('img', { name: 'Turn' })).toHaveTextContent('Object interaction');
    });
    expect(ofMerric).toHaveTextContent('Hidden states (7)');
    await app.close();
  });

  test('works for the Reaction too, but not for what belongs to no chart', async () => {
    createWorld();
    const app = await open();
    await screen.findByRole('img', { name: 'Turn' });
    await fireEvent.contextMenu(chartWith('waiting'));
    expect(screen.queryByRole('button', HIDE)).toBeNull();

    const reactions = (): number => document.querySelectorAll('[data-chart="reaction"]').length;
    expect(reactions()).toBe(2);
    await hide(document.querySelector('[data-actor="merric"] [data-chart="reaction"]') ?? document.body);
    expect(reactions()).toBe(1);
    expect(screen.getByText(/^Reaction$/, { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getAllByText('Reaction: available')).toHaveLength(2);
    await app.close();
  });

  test('says only once why something is missing', async () => {
    const { game } = createWorld();
    const app = await open();
    await game.settings.set('mondarth-visualizer', 'hiddenCharts', { merric: ['slot'] });
    await waitFor(() => {
      expect(screen.getAllByText('Spell slot')).toHaveLength(2);
    });
    expect(screen.queryByText(/Hidden by player/)).toBeNull();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Hide inaccessible activities' }));
    expect(await screen.findByText(/Hidden by player/)).toBeInTheDocument();
    await app.close();
  });
});

describe('pointing at a current state', () => {
  const point = async (state: string): Promise<void> => {
    const diagram = await screen.findByRole('img', { name: /Turn|Action/ });
    const [title] = [...diagram.querySelectorAll('[data-node]')].filter(
      node => node.getAttribute('data-node') === state,
    );
    if (!title) throw new Error(`No ${state}`);
    await fireEvent.pointerMove(title, { clientX: 900, clientY: 700 });
  };

  test('shows what decides how it goes on, and keeps that up to date', async () => {
    const showPopover = vi.fn();
    Object.assign(HTMLElement.prototype, { showPopover });
    const { say } = createWorld();
    start();
    const app = await open();
    await point('action.available');
    const box = await screen.findByRole('tooltip', { hidden: true });
    expect(box).toHaveTextContent(/Merric.*Incapacitated no.*Actions 1 of 1/);
    expect(showPopover).toHaveBeenCalled();
    await point('action.spent');
    expect(screen.queryByRole('tooltip', { hidden: true })).toBeNull();

    await point('grant.cleave.unavailable');
    expect(await screen.findByRole('tooltip', { hidden: true })).toHaveTextContent('Weapons with Cleave Halberd');

    await point('action.available');
    say(createBlessCard());
    await waitFor(() => {
      expect(screen.queryByRole('tooltip', { hidden: true })).toBeNull();
    });
    await fireEvent.pointerLeave(document.querySelector('.scroll') ?? document.body);
    await app.close();
  });
});

describe('access', () => {
  const names = (): string[] => new LiveTurns(foundryStore, comparisons).read().combatants.map(({ name }) => name);

  test('a player sees an enemy only while the GM grants it', () => {
    const { bear } = createWorld({ isGM: false });
    expect(names()).toEqual(['Merric']);
    bear.actor.viewers = ['someone-else'];
    expect(names()).toEqual(['Merric']);
    bear.actor.viewers = ['player'];
    expect(names()).toEqual(['Merric', 'Black Bear']);
    expect(new LiveTurns(foundryStore, comparisons).read().combatants.some(({ access }) => access)).toBe(false);
  });

  test('the GM grants it, and takes it back, in the window', async () => {
    const { bear, hooks } = createWorld();
    const app = await open();
    await userEvent.click(screen.getByText('Black Bear'));
    const [ofMerric, ofBear] = screen.getAllByRole('checkbox', { name: /Player/, hidden: true });
    if (!ofMerric || !ofBear) throw new Error('No checkboxes');
    expect(ofMerric).toBeChecked();
    expect(ofMerric).toBeDisabled();
    expect(ofBear).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: /Gamemaster/, hidden: true })).toBeNull();

    await userEvent.click(ofBear);
    expect(bear.actor.viewers).toEqual(['player']);
    hooks.run('updateActor', bear.actor, {}, {}, 'me');
    expect(ofBear).toBeChecked();
    await userEvent.click(ofBear);
    expect(bear.actor.viewers).toEqual([]);
    await app.close();
  });
});
