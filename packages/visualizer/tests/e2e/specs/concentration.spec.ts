import { expect, test } from '../support/fixtures';
import { joinAs, USERS } from '../support/foundry';

const HERO = 'Concentrating Hero';

test('a save for Concentration that nobody asks for is listed for the GM', async ({ page }) => {
  await joinAs(page, USERS.gm);
  await page.evaluate(async hero => {
    if (!game.ready) throw new Error('Foundry is not ready');
    await game.settings.set('mondarth-visualizer', 'markDifferences', true);
    await Actor.deleteDocuments(game.actors.filter(({ name }) => name === hero).map(({ id }) => id));
    const spell = {
      name: 'Lasting Aid',
      type: 'spell',
      system: {
        level: 0,
        method: 'atwill',
        properties: ['concentration'],
        duration: { value: '1', units: 'minute' },
        activities: { lastingaid000000: { type: 'utility', activation: { type: 'action' } } },
      },
    };
    // `character` and `spell` are types that dnd5e adds.
    await Actor.create({
      name: hero,
      type: 'character' as 'base',
      system: { attributes: { hp: { value: 90, max: 90 } } } as never,
      items: [spell as never],
    });
  }, HERO);
  await page.getByRole('tab', { name: 'Combat Encounters' }).click();
  await page.getByRole('button', { name: 'Show Turns' }).click();
  const shown = page.locator('#mondarth-visualizer-turns');

  await page.evaluate(async name => {
    if (!game.ready) throw new Error('Foundry is not ready');
    const hero = game.actors.getName(name) as unknown as {
      items: {
        getName: (item: string) => {
          system: { activities: Iterable<{ use: (...args: object[]) => Promise<unknown> }> };
        };
      };
      applyDamage: (damages: object[]) => Promise<unknown>;
    };
    const [activity] = hero.items.getName('Lasting Aid').system.activities;
    await activity?.use({}, { configure: false }, {});
    // The first damage is saved against as usual, and then something keeps dnd5e from asking.
    await hero.applyDamage([{ value: 8, type: 'fire' }]);
    await new Promise(resolve => setTimeout(resolve, 1000));
    const hook = Hooks.on('preCreateChatMessage', () => false);
    await hero.applyDamage([{ value: 24, type: 'fire' }]);
    await new Promise(resolve => setTimeout(resolve, 1000));
    Hooks.off('preCreateChatMessage', hook);
  }, HERO);
  await expect(shown.getByText('Differences (1)')).toBeVisible({ timeout: 15_000 });
  await expect(
    shown
      .getByRole('list', { name: 'Unexpected results' })
      .getByText(
        `${HERO}, Concentration: expected a save against DC 12 = half of 24 (the damage taken), rounded down, at least 10, at most 30 · actually no save asked for · no reason known`,
      ),
  ).toBeVisible();

  await page.evaluate(async name => {
    if (!game.ready) throw new Error('Foundry is not ready');
    await Actor.deleteDocuments(game.actors.filter(actor => actor.name === name).map(({ id }) => id));
  }, HERO);
});
