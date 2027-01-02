import { expect, test } from '../support/fixtures';
import { joinAs, USERS } from '../support/foundry';

const EXAMPLES = 'mondarth-visualizer-dnd5e.homebrew-examples';
const SYSTEM = 'mondarth-visualizer-dnd5e.game-system';

test.use({ actionTimeout: 15_000 });

test('a GM reads the sets in the compendiums, and can copy one into the world', async ({ page }, testInfo) => {
  await joinAs(page, USERS.gm);
  const open = (id: string): Promise<void> =>
    page.evaluate(pack => {
      if (!game.ready) throw new Error('Foundry is not ready');
      void (game.packs.get(pack as never) as unknown as { render: (force: boolean) => unknown }).render(true);
    }, id);

  try {
    await open(EXAMPLES);
    await page.getByText('Two Reactions each round', { exact: true }).click();
    const journal = page.locator('.journal-sheet.journal-entry');
    await expect(journal.getByText('Homebrew: changes how the game is played.')).toBeVisible();
    await expect(journal.getByText('Reactions: 2 instead of 1')).toBeVisible();
    await testInfo.attach('example', { body: await journal.screenshot(), contentType: 'image/png' });
    await journal.getByRole('button', { name: 'Close Window' }).click();

    await open(SYSTEM);
    await page.getByText('D&D 2024', { exact: true }).click();
    await expect(journal.getByText('The game system, version 1. It cannot be changed.')).toBeVisible();
    await expect(journal.getByText('great-weapon-master')).toBeAttached();
    await testInfo.attach('game-system', { body: await journal.screenshot(), contentType: 'image/png' });
    await journal.getByRole('button', { name: 'Close Window' }).click();

    // As Foundry itself imports it. The copy keeps all of the set, and knows its original.
    const copied = await page.evaluate(async pack => {
      if (!game.ready) throw new Error('Foundry is not ready');
      const examples = game.packs.get(pack as never) as unknown as {
        index: Iterable<{ _id: string; name: string }>;
        getDocument: (id: string) => Promise<{ pages: { contents: { system: { toObject: () => object } }[] } }>;
      };
      const entry = [...examples.index].find(({ name }) => name === 'Healing potions heal the most as an Action');
      const original = await examples.getDocument(entry?._id ?? '');
      const copy = (await game.journal.importFromCompendium(examples as never, entry?._id ?? '')) as unknown as {
        _stats: { compendiumSource: string };
        pages: { contents: { system: { toObject: () => object }; sheet: { render: (options: object) => unknown } }[] };
      };
      const [mine] = copy.pages.contents;
      void mine?.sheet.render({ force: true });
      return {
        source: copy._stats.compendiumSource,
        isSame: JSON.stringify(mine?.system) === JSON.stringify(original.pages.contents[0]?.system),
      };
    }, EXAMPLES);
    expect(copied.source).toMatch(new RegExp(`^Compendium\\.${EXAMPLES.replace('.', '\\.')}\\.JournalEntry\\.`));
    expect(copied.isSame).toBe(true);
    // The page's own window, which Foundry opens for editing, shows the same.
    const sheet = page.locator('.journal-entry-page.application');
    await expect(sheet.getByText('Healing potions: Action as another way to use one')).toBeVisible();
  } finally {
    await page.evaluate(async () => {
      if (!game.ready) throw new Error('Foundry is not ready');
      const copies = game.journal.filter(({ name }) => name === 'Healing potions heal the most as an Action');
      await JournalEntry.deleteDocuments(copies.map(({ id }) => id));
    });
  }
});

test('a copy can be turned on, and play goes by it until its changes are applied', async ({ page }, testInfo) => {
  const name = 'Copied Reactions';
  await joinAs(page, USERS.gm);
  const inForce = (): Promise<unknown> =>
    page.evaluate(() => {
      if (!game.ready) throw new Error('Foundry is not ready');
      const kept = game.settings.get('mondarth-visualizer', 'houseRules');
      return kept.map(set => (typeof set === 'string' ? set : set.changes.map(({ value }) => value)));
    });
  await page.evaluate(
    async ({ pack, called }) => {
      if (!game.ready) throw new Error('Foundry is not ready');
      await game.settings.set('mondarth-visualizer', 'houseRules', []);
      const examples = game.packs.get(pack as never) as unknown as { index: Iterable<{ _id: string; name: string }> };
      const entry = [...examples.index].find(known => known.name === 'Two Reactions each round');
      const copy = await game.journal.importFromCompendium(examples as never, entry?._id ?? '', { name: called });
      void (copy?.sheet as unknown as { render: (options: object) => unknown }).render({ force: true });
      const { menus } = game.settings as unknown as {
        menus: Map<string, { type: new () => { render: (o: object) => void } }>;
      };
      const Choice = menus.get('mondarth-visualizer.editor')?.type;
      if (Choice) new Choice().render({ force: true });
    },
    { pack: EXAMPLES, called: name },
  );
  // With the pencil beside the page, as a GM would.
  const journal = page.locator('.journal-sheet.journal-entry');
  await journal.getByText('Homebrew: changes how the game is played.').hover();
  await journal.locator('[data-action="editPage"]').click();
  const sheet = page.locator('.journal-entry-page.application');
  await sheet.getByRole('textbox', { name: 'Name' }).fill(name);
  await sheet.getByRole('textbox', { name: 'Name' }).press('Tab');
  await expect(journal.getByRole('navigation').or(journal).getByText(name).first()).toBeVisible();
  await expect(sheet.locator('.window-title')).toContainText(name);
  await testInfo.attach('renamed', { body: await sheet.screenshot(), contentType: 'image/png' });
  await sheet.getByRole('button', { name: 'Close Window' }).click();
  await journal.getByRole('button', { name: 'Close Window' }).click();
  const sets = page.locator('#mondarth-visualizer-editor');
  const copied = sets.getByRole('checkbox', { name });

  try {
    await copied.check();
    await sets.getByRole('button', { name, exact: true }).click();
    await expect.poll(inForce).toEqual([[{ amount: 2 }]]);

    await page.evaluate(async called => {
      if (!game.ready) throw new Error('Foundry is not ready');
      const [mine] = game.journal.getName(called)?.pages.contents ?? [];
      const { changes } = (mine?.system as unknown as { toObject: () => { changes: object[] } }).toObject();
      await mine?.update({ 'system.changes': [{ ...changes[0], value: { amount: 3 } }] } as never);
    }, name);
    await expect(sets.getByRole('status')).toContainText('Its page was changed since it was applied.');
    await expect(sets.getByText('Reactions: 3 instead of 1')).toBeVisible();
    expect(await inForce()).toEqual([[{ amount: 2 }]]);
    await copied.scrollIntoViewIfNeeded();
    await testInfo.attach('changed', { body: await sets.screenshot(), contentType: 'image/png' });
    await sets.getByRole('button', { name: 'Apply changes' }).click();
    await expect.poll(inForce).toEqual([[{ amount: 3 }]]);
    await expect(sets.getByRole('status')).toHaveCount(0);

    await page.evaluate(async called => {
      if (!game.ready) throw new Error('Foundry is not ready');
      await game.journal.getName(called)?.delete();
    }, name);
    await expect(sets.getByRole('status')).toContainText('Its page is gone.');
    expect(await inForce()).toEqual([[{ amount: 3 }]]);
    await copied.click();
    await expect(copied).toHaveCount(0);
    expect(await inForce()).toEqual([]);
  } finally {
    await page.evaluate(async called => {
      if (!game.ready) throw new Error('Foundry is not ready');
      await game.settings.set('mondarth-visualizer', 'houseRules', []);
      await game.journal.getName(called)?.delete();
    }, name);
  }
});

test('the editor can be used in a window of its own', async ({ page }, testInfo) => {
  await joinAs(page, USERS.gm);
  const waiting = page.waitForEvent('popup');
  await page.evaluate(async () => {
    if (!game.ready) throw new Error('Foundry is not ready');
    await game.settings.set('mondarth-visualizer', 'houseRules', ['two-reactions', 'disengage-once']);
    const { menus } = game.settings as unknown as { menus: Map<string, { type: new () => Editor }> };
    interface Editor {
      render: (options: object) => Promise<unknown>;
      detachWindow: () => Promise<unknown>;
    }
    const EditorWindow = menus.get('mondarth-visualizer.editor')?.type;
    if (!EditorWindow) throw new Error('No editor');
    const editor = new EditorWindow();
    await editor.render({ force: true });
    await editor.detachWindow();
  });
  const own = await waiting;
  try {
    const down = own.getByRole('button', { name: 'Move down: Two Reactions each round' });
    await down.click();
    await expect(down).toBeDisabled();
    await expect(own.getByRole('checkbox', { name: 'Two Reactions each round' })).toBeFocused();
    await own.getByRole('button', { name: 'Two Reactions each round', exact: true }).click();
    await expect(own.getByText('Reactions: 2 instead of 1')).toBeVisible();
    const divider = own.getByRole('separator', { name: 'Width of the change sets' });
    await divider.press('ArrowRight');
    await expect(divider).toHaveAttribute('aria-valuenow', '300');
    const box = await divider.boundingBox();
    if (!box) throw new Error('Not shown');
    await own.mouse.move(box.x + 2, box.y + 50);
    await own.mouse.down();
    await own.mouse.move(box.x + 52, box.y + 50, { steps: 5 });
    await own.mouse.up();
    await expect(divider).toHaveAttribute('aria-valuenow', '350');
    await own.getByRole('searchbox').fill('disengage');
    await expect(own.getByRole('checkbox')).toHaveCount(1);
    await testInfo.attach('detached', { body: await own.screenshot(), contentType: 'image/png' });
  } finally {
    await page.evaluate(async () => {
      if (!game.ready) throw new Error('Foundry is not ready');
      await game.settings.set('mondarth-visualizer', 'houseRules', []);
    });
    await own.close();
  }
});

test('a player is not shown the compendiums', async ({ page }) => {
  await joinAs(page, USERS.player);
  const visible = await page.evaluate(
    packs => {
      if (!game.ready) throw new Error('Foundry is not ready');
      return packs.map(pack => (game.packs.get(pack as never) as unknown as { visible: boolean } | undefined)?.visible);
    },
    [EXAMPLES, SYSTEM],
  );
  expect(visible).toEqual([false, false]);
});
