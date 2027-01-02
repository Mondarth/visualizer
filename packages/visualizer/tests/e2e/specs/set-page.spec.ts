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
