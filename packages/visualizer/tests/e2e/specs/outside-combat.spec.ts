import { expect, test } from '../support/fixtures';
import { joinAs, USERS } from '../support/foundry';

const HERO = 'Outside Hero';

test('what is used outside combat shows alone, until it is dismissed', async ({ page }) => {
  await joinAs(page, USERS.gm);
  await page.evaluate(async name => {
    if (!game.ready) throw new Error('Foundry is not ready');
    // This world is only for tests, so all that earlier runs left behind can go.
    await Combat.deleteDocuments(game.combats.map(({ id }) => id));
    await game.settings.set('mondarth-visualizer', 'outsideRules', {});
    await Actor.deleteDocuments(game.actors.filter(actor => actor.name === name).map(({ id }) => id));
    const equipment = game.packs.get('dnd5e.equipment24');
    const entry = (await equipment?.getIndex())?.find(item => item.name === 'Halberd');
    const halberd = entry && (await equipment?.getDocument(entry._id));
    if (!(halberd instanceof Item)) throw new Error('The world is not set up');
    // `character` is a type that dnd5e adds.
    await Actor.create({ name, type: 'character' as 'base', items: [halberd.toObject()] });
  }, HERO);

  await page.getByRole('tab', { name: 'Combat Encounters' }).click();
  await page.getByRole('button', { name: 'Show Turns' }).click();
  const shown = page.locator('#mondarth-visualizer-turns');
  await expect(shown.getByRole('heading', { name: 'Outside combat' })).toBeVisible();

  await page.evaluate(async name => {
    if (!game.ready) throw new Error('Foundry is not ready');
    const halberd = game.actors.getName(name)?.items.getName('Halberd');
    const [attack] = (halberd?.system as unknown as { activities: Iterable<{ use: (...args: object[]) => unknown }> })
      .activities;
    await attack?.use({ subsequentActions: false }, { configure: false }, {});
  }, HERO);
  const used = shown.getByRole('region', { name: HERO });
  await expect(used.getByRole('img', { name: 'Halberd' })).toBeVisible();
  await expect(used.locator('[aria-current="step"]', { hasText: 'Attack roll' })).toHaveCount(1);
  await used.getByRole('button', { name: 'Dismiss' }).click();
  await expect(used).toHaveCount(0);
});
