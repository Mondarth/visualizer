import { expect, test } from '../support/fixtures';
import { joinAs, USERS } from '../support/foundry';

const HERO = 'House Rules Hero';

test.use({ actionTimeout: 15_000 });

test('a GM turns on a second Reaction each round, and the turns count it', async ({ page }, testInfo) => {
  await joinAs(page, USERS.gm);
  await page.evaluate(async name => {
    if (!game.ready) throw new Error('Foundry is not ready');
    // This world is only for tests, so all of its combats can go.
    await Combat.deleteDocuments(game.combats.map(({ id }) => id));
    await game.settings.set('mondarth-visualizer', 'show', 'turns');
    await game.settings.set('mondarth-visualizer', 'hiddenCharts', {});
    await game.settings.set('mondarth-visualizer', 'houseRules', []);
    const parry = {
      name: 'Riposte',
      type: 'feat',
      system: { activities: { riposte000000000: { type: 'utility', activation: { type: 'reaction' } } } },
    };
    const create = async (actor: object): Promise<string> =>
      ((await Actor.create(actor as never)) as { id: string } | undefined)?.id ?? '';
    const system = { attributes: { hp: { value: 20, max: 20 } } };
    const hero = await create({ name, type: 'character', system, items: [parry] });
    const foe = await create({ name: `${name}'s Foe`, type: 'npc', system });
    const combat = await Combat.create({ active: true });
    await combat?.createEmbeddedDocuments('Combatant', [
      { actorId: hero, name, initiative: 10 },
      { actorId: foe, name: 'Foe', initiative: 20 },
    ]);
    await combat?.startCombat();
  }, HERO);
  const react = (): Promise<void> =>
    page.evaluate(async name => {
      if (!game.ready) throw new Error('Foundry is not ready');
      const riposte = game.actors.getName(name)?.items.getName('Riposte');
      const { activities } = riposte?.system as unknown as {
        activities: Iterable<{ use: (usage: object, dialog: object, message: object) => Promise<unknown> }>;
      };
      const [activity] = activities;
      await activity?.use({}, { configure: false }, {});
    }, HERO);

  try {
    await page.getByRole('tab', { name: 'Combat Encounters' }).click();
    await page.getByRole('button', { name: 'Show Turns' }).click();
    const turns = page.locator('#mondarth-visualizer-turns');
    const hero = turns.locator('details', { hasText: HERO }).first();
    await expect(hero.getByText('Reaction: available', { exact: true })).toBeVisible();
    await react();
    await expect(hero.getByText('Reaction: spent', { exact: true })).toBeVisible();

    // From Foundry's own settings, as a GM would.
    await page.evaluate(
      () =>
        void (game.settings as unknown as { sheet: { render: (options: object) => unknown } }).sheet.render({
          force: true,
        }),
    );
    const settings = page.locator('#settings-config');
    await settings.getByRole('button', { name: /Mondarth Visualizer/ }).click();
    await settings.getByRole('button', { name: 'Choose House Rules' }).click();
    const rules = page.locator('#mondarth-visualizer-house-rules');
    await expect(rules.getByText('Reactions: 2 instead of 1')).toBeVisible();
    await rules.getByRole('checkbox', { name: 'Two Reactions each round' }).check();
    await testInfo.attach('house-rules', { body: await rules.screenshot(), contentType: 'image/png' });
    // With more sets than there is room for, the last of them can still be reached.
    await page.evaluate(() => {
      foundry.applications.instances.get('mondarth-visualizer-house-rules')?.setPosition({ height: 200 });
    });
    const last = rules.getByText('Reactions: 2 instead of 1');
    await expect(last).not.toBeInViewport({ ratio: 1 });
    await rules.getByRole('checkbox', { name: 'Two Reactions each round' }).hover();
    await page.mouse.wheel(0, 500);
    await expect(last).toBeInViewport({ ratio: 1 });
    await rules.getByRole('button', { name: 'Close Window' }).click();
    await settings.getByRole('button', { name: 'Close Window' }).click();

    // At once, for the turn being taken as well.
    await expect(turns.getByText('House rules: Two Reactions each round')).toBeVisible();
    await expect(hero.getByText('Reaction: 1 of 2 spent', { exact: true })).toBeVisible();
    await hero.locator('summary').first().click();
    await hero.locator('details > summary', { hasText: /^Reaction$/ }).click();
    const diagram = hero.getByRole('img', { name: 'Reaction', exact: true });
    await diagram.locator('[data-node="available"]').hover();
    await expect(turns.getByRole('tooltip')).toContainText(/1 of 2\s*House rule\s*Two Reactions each round/);
    await testInfo.attach('two-reactions', { body: await turns.screenshot(), contentType: 'image/png' });
    await page.mouse.move(0, 0);
    await react();
    await expect(hero.getByText('Reaction: 2 of 2 spent', { exact: true })).toBeVisible();

    // The turns have a shorter way there.
    await turns.getByRole('button', { name: 'Choose House Rules' }).click();
    await rules.getByRole('checkbox', { name: 'Two Reactions each round' }).uncheck();
    await expect(turns.getByText('House rules: none')).toBeVisible();
  } finally {
    await page.evaluate(async name => {
      if (!game.ready) throw new Error('Foundry is not ready');
      await game.settings.set('mondarth-visualizer', 'houseRules', []);
      await Combat.deleteDocuments(game.combats.map(({ id }) => id));
      const made = game.actors.filter(actor => actor.name.startsWith(name));
      await Actor.deleteDocuments(made.map(({ id }) => id));
    }, HERO);
  }
});
