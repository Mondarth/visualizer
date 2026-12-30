import { expect, test } from '../support/fixtures';
import { joinAs, USERS } from '../support/foundry';

const HERO = 'Ruled Hero';

test('a GM decides what may be used outside combat, with exceptions', async ({ page }) => {
  await joinAs(page, USERS.gm);
  await page.evaluate(async name => {
    if (!game.ready) throw new Error('Foundry is not ready');
    // This world is only for tests, so all that earlier runs left behind can go.
    await Combat.deleteDocuments(game.combats.map(({ id }) => id));
    await Actor.deleteDocuments(game.actors.filter(actor => actor.name === name).map(({ id }) => id));
    await game.settings.set('mondarth-visualizer', 'outsideRules', {});
    const equipment = game.packs.get('dnd5e.equipment24');
    const entry = (await equipment?.getIndex())?.find(item => item.name === 'Halberd');
    const halberd = entry && (await equipment?.getDocument(entry._id));
    if (!(halberd instanceof Item)) throw new Error('The world is not set up');
    // `character` is a type that dnd5e adds.
    await Actor.create({ name, type: 'character' as 'base', items: [halberd.toObject()] });
  }, HERO);
  const attack = () =>
    page.evaluate(async name => {
      if (!game.ready) throw new Error('Foundry is not ready');
      const halberd = game.actors.getName(name)?.items.getName('Halberd');
      const [strike] = (halberd?.system as unknown as { activities: Iterable<{ use: (...args: object[]) => unknown }> })
        .activities;
      await strike?.use({ subsequentActions: false }, { configure: false }, {});
    }, HERO);
  const refusedLast = () =>
    page.evaluate(() => {
      if (!game.ready) throw new Error('Foundry is not ready');
      return game.settings.get('mondarth-visualizer', 'outsideCombat').record?.uses.at(-1)?.refused;
    });

  await page.getByRole('tab', { name: 'Combat Encounters' }).click();
  await page.getByRole('button', { name: 'Show Turns' }).click();
  const shown = page.locator('#mondarth-visualizer-turns');
  await shown.getByText('Outside combat: everything is allowed').click();
  await shown.getByRole('combobox', { name: 'Allow' }).selectOption('No attacks or spells');
  await expect(shown.getByText('Outside combat: no attacks or spells')).toBeVisible();

  const used = shown.getByRole('region', { name: HERO });
  await attack();
  await expect.poll(refusedLast).toBe(true);
  await expect(used).toHaveCount(0);

  await page.evaluate(async name => {
    if (!game.ready) throw new Error('Foundry is not ready');
    const halberd: unknown = game.actors.getName(name)?.items.getName('Halberd');
    const sheet = halberd instanceof Item ? halberd.sheet : null;
    if (!(sheet instanceof foundry.applications.api.ApplicationV2))
      throw new Error('The sheet is not an ApplicationV2');
    await sheet.render({ force: true });
  }, HERO);
  await page.getByRole('button', { name: 'Toggle Controls' }).last().click();
  await page.getByText('Show State Diagram').click();
  const diagrams = page.locator('[id^="mondarth-visualizer-activity"]');
  await diagrams.getByText('Use outside combat').click();
  await diagrams.getByRole('combobox', { name: 'Every item of this kind' }).selectOption('Always allowed');
  await expect(shown.getByText('Halberd: allowed')).toBeAttached();

  await attack();
  await expect(used.getByRole('img', { name: 'Halberd' })).toBeAttached();
  await page.evaluate(async name => {
    if (!game.ready) throw new Error('Foundry is not ready');
    await game.settings.set('mondarth-visualizer', 'outsideRules', {});
    await game.actors.getName(name)?.delete();
  }, HERO);
});
