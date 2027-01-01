import { screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { ActivityDiagramApp } from '@module/apps/activity-diagram-app';
import { itemMenuEntry, registerMenuEntries } from '@module/apps/menu-entries';
import { offerDiagrams } from '@module/dnd5e/register';
import { registerHouseRules } from '@module/house-rules/settings';
import { readOutsideRules, registerOutsideRules } from '@module/outside/settings';
import { DocumentSheetV2Mock } from '../../mocks/application';
import { bless, createActivity, createGuarded, createItem, english, petrifyingGaze } from '../../mocks/dnd5e';
import { installFoundryMocks } from '../../mocks/foundry';
import { listen, loadDnd5e } from '../../mocks/game-system';
import { FakeRoll } from '../../mocks/live';

interface Control {
  label: string;
  onClick: () => void;
}

const install = (): ReturnType<typeof installFoundryMocks> => {
  const mocks = installFoundryMocks();
  mocks.game.i18n.localize.mockImplementation(english);
  mocks.game.i18n.format.mockImplementation(english);
  registerOutsideRules();
  loadDnd5e();
  return mocks;
};

const windowOf = (item: object): ActivityDiagramApp => new ActivityDiagramApp(item as never);

describe('ActivityDiagramApp', () => {
  beforeEach(() => {
    install();
    document.body.replaceChildren();
  });

  test('draws every machine of the activity, and leaves nothing behind when closed', async () => {
    const app = windowOf(createItem([bless]));
    document.body.append(app.element);
    await app.render();

    await waitFor(() => {
      expect(screen.getAllByRole('img').map(image => image.getAttribute('aria-label'))).toEqual([
        'Source',
        'Each target',
        'Effect: Blessed',
        'Source: Concentration',
      ]);
    });
    expect(screen.getByText('while active: Saving throws + 1d4')).toBeInTheDocument();
    expect(screen.getByText("⏳ Target's owner or GM to apply")).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Activity' })).toBeNull();
    expect(app.title).toBe('State Diagram: Bless');

    // Rendering again replaces the diagrams instead of adding to them.
    await app.render();
    expect(app.element.querySelectorAll('.diagrams')).toHaveLength(1);

    const { element } = app;
    await app.close();
    await waitFor(() => {
      expect(element.querySelector('.diagrams')).toBeNull();
    });
  });

  test('offers a choice between several activities', async () => {
    const app = windowOf(createItem([bless, petrifyingGaze]));
    document.body.append(app.element);
    await app.render();

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Activity' }), 'First Save');
    expect(await screen.findByRole('img', { name: 'Effect: Restrained' })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Effect: Blessed' })).toBeNull();
    await app.close();
  });

  test('shows the use that a change set adds, until the item has an activity for it', async () => {
    registerHouseRules();
    await game.settings.set('mondarth-visualizer', 'houseRules', ['potion-as-action']);
    vi.stubGlobal('Roll', FakeRoll);
    const drink = (name: string, type: string) =>
      createActivity({
        uuid: `Item.potion.Activity.${type}`,
        name,
        type: 'heal',
        activation: { type },
        labels: { damages: [{ formula: '2d4 + 2', damageType: 'healing' }] },
      });
    const open = async (...activities: ReturnType<typeof drink>[]): Promise<ActivityDiagramApp> => {
      const item = createItem(activities);
      const made = windowOf({ ...item, system: { ...item.system, identifier: 'potion-of-healing' } });
      document.body.append(made.element);
      await made.render();
      return made;
    };

    const app = await open(drink('Drink', 'bonus'));
    await waitFor(() => {
      expect(document.body).toHaveTextContent('2d4 + 2');
    });
    expect(screen.queryByText(/^Change set:/)).toBeNull();
    const choice = screen.getByRole('combobox', { name: 'Activity' });
    await userEvent.selectOptions(choice, 'Drink (Action, change set)');
    expect(screen.getByText(/^Change set: Healing potions heal the most as an Action\. The item has no/)).toBeVisible();
    await waitFor(() => {
      expect(document.body).toHaveTextContent(/10 Hit Points/);
    });
    expect(document.body).not.toHaveTextContent('2d4 + 2');
    await app.close();
    document.body.replaceChildren();

    const both = await open(drink('Drink', 'bonus'), drink('Savour', 'action'));
    const options = screen.getAllByRole('option').map(({ textContent }) => textContent);
    expect(options.slice(0, 3)).toEqual(['Drink', 'Savour', 'As set for everything']);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Activity' }), 'Savour');
    expect(screen.getByText('Change set: Healing potions heal the most as an Action')).toBeVisible();
    await waitFor(() => {
      expect(document.body).toHaveTextContent(/10 Hit Points/);
    });
    expect(document.body).not.toHaveTextContent('2d4 + 2');
    await both.close();
  });

  test('a panel can be collapsed, and stays so for the next activity', async () => {
    const app = windowOf(createItem([bless, petrifyingGaze]));
    document.body.append(app.element);
    await app.render();
    const panels = (): Record<string, boolean> =>
      Object.fromEntries(
        [...document.querySelectorAll('details')].map(panel => [
          panel.querySelector('summary')?.textContent ?? '',
          panel.open,
        ]),
      );

    await userEvent.click(screen.getByText('Each target'));
    await waitFor(() => {
      expect(panels()).toMatchObject({ Source: true, 'Each target': false, 'Effect: Blessed': true });
    });

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Activity' }), 'First Save');
    expect(panels()).toEqual({
      'Players who can see this': false,
      'Use outside combat': false,
      Source: true,
      'Each target': false,
      'Effect: Restrained': true,
    });

    await userEvent.click(screen.getByText('Each target'));
    await waitFor(() => {
      expect(panels()).toMatchObject({ 'Each target': true });
    });
    await app.close();
  });
});

describe('the diagram of a Multiattack', () => {
  const use = { ...bless, id: 'use', uuid: 'use', name: 'Use', type: 'utility' };
  const show = async (description: string, activities: Parameters<typeof createItem>[0] = [use]) => {
    install();
    document.body.replaceChildren();
    const named = (name: string): object => ({ id: name, name, system: {} });
    const item = Object.assign(createItem(activities), {
      name: 'Multiattack',
      actor: { items: ['Rend', 'Tail', 'Sleep Breath'].map(named) },
    });
    Object.assign(item.system, { identifier: 'multiattack', description: { value: description } });
    const app = windowOf(item);
    document.body.append(app.element);
    await app.render();
    return app;
  };
  const drawn = (): (string | null)[] => screen.getAllByRole('img').map(image => image.getAttribute('aria-label'));

  test('shows what it allows instead of its use, without a combat', async () => {
    const app = await show(
      '<p>The dragon makes three Rend attacks or two Tail attacks. It can replace one attack with a use of Sleep Breath.</p>',
    );
    await waitFor(() => {
      expect(drawn()).toEqual(['Multiattack']);
    });
    for (const label of ['Option 1', 'Option 2', '3 left', 'Rend', 'Tail'])
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    expect(screen.queryByText(/could not be read/)).toBeNull();
    await app.close();
  });

  test('says if it could not be read', async () => {
    const app = await show('<p>Ask your GM.</p>', []);
    expect(await screen.findByText(/could not be read/)).toBeInTheDocument();
    await app.close();
  });

  test('comes beside whatever else the item can do', async () => {
    const app = await show('<p>The bear makes two Rend attacks.</p>', [use, petrifyingGaze]);
    const choice = await screen.findByRole('combobox', { name: 'Activity' });
    expect([...choice.querySelectorAll('option')].map(({ text }) => text)).toEqual(['Multiattack', 'First Save']);
    await app.close();
  });
});

describe('the exceptions to what is allowed outside combat', () => {
  const show = async (parent: unknown) => {
    const { hooks } = install();
    document.body.replaceChildren();
    const item = Object.assign(createItem([bless]), { type: 'spell', parent, outsideCombat: undefined });
    item.system.identifier = 'bless';
    const app = windowOf(item);
    document.body.append(app.element);
    await app.render();
    return { app, item, hooks };
  };
  const every = (): HTMLElement => screen.getByRole('combobox', { name: 'Every item of this kind' });

  test('are made for the item of an actor, and for every item of its kind', async () => {
    const { app, item, hooks } = await show(createGuarded());
    const own = screen.getByRole('combobox', { name: 'This item' });
    await userEvent.selectOptions(own, 'Never allowed');
    expect(item.outsideCombat).toBe('forbidden');
    await userEvent.selectOptions(own, 'As set for everything');
    expect(item).not.toHaveProperty('outsideCombat');

    await userEvent.selectOptions(every(), 'Never allowed');
    hooks.run('updateSetting');
    await userEvent.selectOptions(every(), 'Always allowed');
    const exception = { type: 'spell', identifier: 'bless', name: 'Bless', ruling: 'allowed' };
    expect(readOutsideRules().exceptions).toEqual([exception]);
    hooks.run('updateSetting');
    await waitFor(() => {
      expect(every()).toHaveValue('allowed');
    });
    await userEvent.selectOptions(every(), 'As set for everything');
    expect(readOutsideRules().exceptions).toEqual([]);
    await app.close();
  });

  test('are only general for an item that no actor has, and not for players to make', async () => {
    const { app } = await show(null);
    expect(screen.queryByRole('combobox', { name: 'This item' })).toBeNull();
    expect(every()).toBeInTheDocument();
    Object.assign(game, { user: { id: 'player', isGM: false } });
    await app.render();
    expect(screen.queryByRole('combobox')).toBeNull();
    await app.close();
  });
});

describe('registerMenuEntries', () => {
  const entriesFor = (shown: unknown): Control[][] => {
    const { hooks } = install();
    registerMenuEntries();
    loadDnd5e().start?.(listen);
    const header: Control[] = [];
    const context: Control[] = [];
    hooks.run('getHeaderControlsApplicationV2', new DocumentSheetV2Mock({ document: shown }), header);
    hooks.run('dnd5e.getItemContextOptions', shown, context);
    return [header, context];
  };

  test("opens the diagram from an item's own sheet, and from its menu in an actor's", () => {
    const render = vi.spyOn(ActivityDiagramApp.prototype, 'render').mockResolvedValue(undefined as never);
    const entries = entriesFor(createItem([bless]));
    expect(entries.map(menu => menu.map(({ label }) => english(label)))).toEqual([
      ['Show State Diagram'],
      ['Show State Diagram'],
    ]);
    for (const { onClick } of entries.flat()) onClick();
    expect(render.mock.calls).toEqual([[{ force: true }], [{ force: true }]]);
  });

  test('is not offered anywhere else', () => {
    expect(entriesFor(createItem([]))).toEqual([[], []]);
    expect(entriesFor({ name: 'An actor' })).toEqual([[], []]);
  });

  test('is offered to a player who may observe the item, or was granted access to it or its actor', () => {
    const offered = (guarded: object): boolean => {
      const { hooks } = installFoundryMocks({ isGM: false });
      loadDnd5e();
      offerDiagrams({ itemMenuEntry }, listen);
      const options: Control[] = [];
      hooks.run('dnd5e.getItemContextOptions', Object.assign(createItem([bless]), guarded), options);
      return options.length > 0;
    };
    const granted = Object.assign(createGuarded(), { viewers: ['player'] });
    expect(offered(createGuarded())).toBe(false);
    expect(offered(createGuarded(['player']))).toBe(true);
    expect(offered(granted)).toBe(true);
    expect(offered(createGuarded([], granted))).toBe(true);
    expect(offered(createGuarded([], createGuarded()))).toBe(false);
  });

  test('is offered on the chat card of what was used', () => {
    const render = vi.spyOn(ActivityDiagramApp.prototype, 'render').mockResolvedValue(undefined as never);
    const { hooks, game } = install();
    const cards = new Map([
      ['used', { getAssociatedItem: () => createItem([bless]) }],
      ['deleted', { getAssociatedItem: () => undefined }],
    ]);
    Object.assign(game, { messages: cards });
    registerMenuEntries();
    const options: { visible: (li: HTMLElement) => boolean; onClick: (event: null, li: HTMLElement) => void }[] = [];
    hooks.run('getChatMessageContextOptions', {}, options);
    const element = (messageId: string): HTMLElement => {
      const shown = document.createElement('li');
      shown.dataset['messageId'] = messageId;
      return shown;
    };
    expect(['used', 'deleted', 'unknown'].map(id => options[0]?.visible(element(id)))).toEqual([true, false, false]);
    options[0]?.onClick(null, element('used'));
    expect(render).toHaveBeenCalledOnce();
  });
});

test('a GM decides who sees an item, and the window of whoever may no longer closes', async () => {
  const { hooks, game } = install();
  Object.assign(game, { users: [{ id: 'player', name: 'Player', isGM: false }] });
  const item = createItem([bless]);
  const app = windowOf(item);
  document.body.replaceChildren(app.element);
  await app.render();
  await userEvent.click(screen.getByRole('checkbox', { name: 'Player', hidden: true }));
  expect((item as unknown as ReturnType<typeof createGuarded>).viewers).toEqual(['player']);

  registerMenuEntries();
  Object.assign(foundry.applications, { instances: new Map([['diagram', app]]) });
  const close = vi.spyOn(app, 'close');
  Object.assign(game, { user: { id: 'player', isGM: false } });
  hooks.run('updateItem');
  expect(close).not.toHaveBeenCalled();
  Object.assign(item, { viewers: [] });
  hooks.run('updateItem');
  expect(close).toHaveBeenCalledOnce();
});
