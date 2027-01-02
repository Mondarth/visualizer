import { expect, test } from '../support/fixtures';
import { joinAs, USERS } from '../support/foundry';

const HERO = 'Tracked Hero';

test('the current sub-charts show what is used, and lists what lasts of it', async ({ page }) => {
  await joinAs(page, USERS.gm);
  await page.evaluate(async name => {
    if (!game.ready) throw new Error('Foundry is not ready');
    // This world is only for tests, so all that earlier runs left behind can go.
    await Combat.deleteDocuments(game.combats.map(({ id }) => id));
    await Actor.deleteDocuments(game.actors.filter(actor => actor.name === name).map(({ id }) => id));
    await game.settings.set('mondarth-visualizer', 'outsideRules', {});
    await game.settings.set('mondarth-visualizer', 'outsideCombat', {});
    await game.settings.set('mondarth-visualizer', 'scope', 'whole');
    await game.settings.set('mondarth-visualizer', 'holdTime', 3);
    const find = async (pack: string, item: string): Promise<object> => {
      const source = game.packs.get(pack);
      const entry = (await source?.getIndex())?.find(known => known.name === item);
      const found = entry && (await source?.getDocument(entry._id));
      if (!(found instanceof Item)) throw new Error('The world is not set up');
      return found.toObject();
    };
    const items = [await find('dnd5e.spells24', 'Bless'), await find('dnd5e.equipment24', 'Halberd')];
    // `character` is a type that dnd5e adds.
    await Actor.create({ name, type: 'character' as 'base', items: items as never });
  }, HERO);
  const use = (item: string): Promise<void> =>
    page.evaluate(
      async ({ name, used }) => {
        if (!game.ready) throw new Error('Foundry is not ready');
        const source = game.actors.getName(name)?.items.getName(used);
        const { activities } = source?.system as unknown as {
          activities: Iterable<{ use: (...args: object[]) => unknown }>;
        };
        const [activity] = activities;
        await activity?.use({ subsequentActions: false, consume: false }, { configure: false }, {});
      },
      { name: HERO, used: item },
    );

  try {
    await page.getByRole('tab', { name: 'Combat Encounters' }).click();
    await page.getByRole('button', { name: 'Show Turns' }).click();
    const shown = page.locator('#mondarth-visualizer-turns');
    await shown.getByRole('combobox', { name: 'Scope' }).selectOption('Only current sub-chart');

    const used = shown.getByRole('region', { name: HERO });
    await use('Bless');
    await expect(used.getByRole('img', { name: 'Bless' })).toBeVisible();
    await expect(shown.getByRole('heading', { name: 'Lasting effects' })).toHaveCount(0);

    // Something else is used, and Concentration lasts.
    await use('Halberd');
    await expect(used.getByRole('img', { name: 'Halberd' })).toBeVisible();
    await expect(shown.getByRole('heading', { name: 'Lasting effects' })).toBeVisible();
    const lasting = shown.getByText(`Bless (${HERO})`);
    await lasting.click();
    await expect(shown.locator('[aria-current="step"]', { hasText: 'Concentrating' })).not.toHaveCount(0);

    await page.evaluate(async name => {
      if (!game.ready) throw new Error('Foundry is not ready');
      const effects = game.actors.getName(name)?.effects.filter(({ statuses }) => statuses.has('concentrating')) ?? [];
      for (const effect of effects) await effect.delete();
    }, HERO);
    await expect(lasting).toHaveCount(0);

    // Without the turn, nothing that is used is shown.
    await shown.getByText('Sections', { exact: true }).click();
    await shown.getByRole('checkbox', { name: 'Turn', exact: true }).uncheck();
    await use('Halberd');
    await expect(used).toHaveCount(0);
    await shown.getByRole('checkbox', { name: 'Turn', exact: true }).check();
    await expect(used.getByRole('img', { name: 'Halberd' })).toBeVisible();
  } finally {
    await page.evaluate(async name => {
      if (!game.ready) throw new Error('Foundry is not ready');
      await game.settings.set('mondarth-visualizer', 'scope', 'whole');
      await game.settings.set('mondarth-visualizer', 'hiddenSections', []);
      await game.actors.getName(name)?.delete();
    }, HERO);
  }
});
