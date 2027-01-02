import { expect, test } from '../support/fixtures';
import { joinAs, USERS } from '../support/foundry';

const HERO = 'Loaded Again';

test('a game system can be loaded again in the middle of a turn, with what was done still there', async ({ page }) => {
  await joinAs(page, USERS.gm);
  await page.evaluate(async name => {
    if (!game.ready) throw new Error('Foundry is not ready');
    // This world is only for tests, so all that earlier runs left behind can go.
    await Combat.deleteDocuments(game.combats.map(({ id }) => id));
    await Actor.deleteDocuments(game.actors.filter(known => known.name === name).map(({ id }) => id));
    await game.settings.set('mondarth-visualizer', 'outsideCombat', {});
    await game.settings.set('mondarth-visualizer', 'scope', 'whole');
    await game.settings.set('mondarth-visualizer', 'hiddenCharts', {});
    await game.settings.set('mondarth-visualizer', 'hideInaccessible', true);
    const pack = game.packs.get('dnd5e.actors24');
    const entry = (await pack?.getIndex())?.find(known => known.name === 'Black Bear');
    const source = entry && (await pack?.getDocument(entry._id));
    if (!(source instanceof Actor)) throw new Error('No Black Bear');
    const actor = await Actor.create({ ...source.toObject(), name });
    const combat = await Combat.create({ active: true });
    await combat?.createEmbeddedDocuments('Combatant', [{ actorId: actor?.id ?? '', name, initiative: 10 }]);
    await combat?.startCombat();
  }, HERO);
  const use = (item: string, method: 'use' | 'rollAttack'): Promise<void> =>
    page.evaluate(
      async ({ name, used, what }) => {
        if (!game.ready) throw new Error('Foundry is not ready');
        const owned = game.actors.getName(name)?.items.getName(used);
        const { activities } = owned?.system as unknown as {
          activities: Iterable<Record<typeof what, (...args: object[]) => Promise<unknown>>>;
        };
        const [activity] = activities;
        await activity?.[what]({}, { configure: false }, {});
      },
      { name: HERO, used: item, what: method },
    );

  await page.getByRole('tab', { name: 'Combat Encounters' }).click();
  await page.getByRole('button', { name: 'Show Turns' }).click();
  const turns = page.locator('#mondarth-visualizer-turns');
  await use('Multiattack', 'use');
  await expect(turns.getByText('attacks left: 2')).toBeVisible();

  // As the module does once it has something new, here with what it registered before.
  await page.evaluate(() => {
    Hooks.callAll('mondarth-visualizer.moduleReady', 'mondarth-visualizer-dnd5e');
  });
  await expect(turns.getByText('attacks left: 2')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show Turns' })).toHaveCount(1);
  // Were the former listeners still there, this would count twice.
  await use('Rend', 'rollAttack');
  await expect(turns.getByText('attacks left: 1')).toBeVisible();

  await page.evaluate(async name => {
    if (!game.ready) throw new Error('Foundry is not ready');
    await Combat.deleteDocuments(game.combats.map(({ id }) => id));
    await game.actors.getName(name)?.delete();
  }, HERO);
});
