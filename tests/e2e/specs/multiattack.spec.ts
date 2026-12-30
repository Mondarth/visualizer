import { expect, test } from '../support/fixtures';
import { joinAs, USERS } from '../support/foundry';

/** The part of dnd5e's activities that the test uses. */
interface Activity {
  use: (usage: object, dialog: object, message: object) => Promise<unknown>;
  rollAttack: (config: object, dialog: object, message: object) => Promise<unknown>;
  rollDamage: (config: object, dialog: object, message: object) => Promise<unknown>;
}

test.use({ actionTimeout: 15_000 });

test("a Black Bear's Multiattack keeps the Attack action open for two Rend attacks", async ({ page }) => {
  await joinAs(page, USERS.gm);
  const bear = await page.evaluate(async () => {
    if (!game.ready) throw new Error('Foundry is not ready');
    // This world is only for tests, so all of its combats can go.
    await Combat.deleteDocuments(game.combats.map(({ id }) => id));
    // What other tests used outside combat would show as well.
    await game.settings.set('mondarth-visualizer', 'outsideCombat', {});
    await game.settings.set('mondarth-visualizer', 'focusOnAction', false);
    await game.settings.set('mondarth-visualizer', 'doNotFollow', false);
    await game.settings.set('mondarth-visualizer', 'holdTime', 3);
    await game.settings.set('mondarth-visualizer', 'hiddenCharts', {});
    await game.settings.set('mondarth-visualizer', 'hideInaccessible', true);
    const pack = game.packs.get('dnd5e.actors24');
    const entry = (await pack?.getIndex())?.find(({ name }) => name === 'Black Bear');
    const source = entry && (await pack?.getDocument(entry._id));
    if (!(source instanceof Actor)) throw new Error('No Black Bear');
    const actor = await Actor.create(source.toObject());
    const combat = await Combat.create({ active: true });
    await combat?.createEmbeddedDocuments('Combatant', [{ actorId: actor?.id ?? '', name: 'Bear', initiative: 10 }]);
    await combat?.startCombat();
    return actor?.id ?? '';
  });
  const use = (item: string, method: keyof Activity): Promise<void> =>
    page.evaluate(
      async ({ id, name, what }) => {
        if (!game.ready) throw new Error('Foundry is not ready');
        const used = game.actors.get(id)?.items.getName(name);
        const { activities } = used?.system as unknown as { activities: Iterable<Activity> };
        const [activity] = activities;
        // Damage belongs to the attack before it, as with dnd5e's own buttons.
        const origin = what === 'rollDamage' ? game.messages.contents.at(-1)?.id : undefined;
        await activity?.[what]({}, { configure: false }, origin ? { data: { system: { origin } } } : {});
      },
      { id: bear, name: item, what: method },
    );

  try {
    await page.getByRole('tab', { name: 'Combat Encounters' }).click();
    await page.getByRole('button', { name: 'Show Turns' }).click();
    const turns = page.locator('#mondarth-visualizer-turns');
    const state = (id: string): ReturnType<typeof turns.locator> => turns.locator(`[data-node="${id}"]`);
    const pool = 'action.multiattack.0.0';
    // Nothing of the Multiattack shows until it is chosen.
    await expect(state('action.attacking')).toBeVisible();
    await expect(state('action.multiattack')).toHaveCount(0);
    // A bear has neither spell slots nor a weapon with Cleave.
    await expect(state('slot')).toHaveCount(0);
    await expect(state('grant.cleave')).toHaveCount(0);

    await use('Multiattack', 'use');
    await expect(turns.getByText('attacks left: 2')).toBeVisible();
    await expect(state('action.attacking')).toHaveAttribute('aria-current', 'step');
    await expect(state(`${pool}.left-2`)).toHaveAttribute('aria-current', 'step');
    await expect(state('action.spent')).not.toHaveAttribute('aria-current');

    // An attack is carried out in the count it is made at, until its damage is rolled.
    await use('Rend', 'rollAttack');
    await expect(turns.getByText('attacks left: 1')).toBeVisible();
    await expect(state(`${pool}.left-2`)).toHaveAttribute('aria-current', 'step');
    await expect(state('nested').getByText('Rend')).toBeVisible();
    await use('Rend', 'rollDamage');
    await expect(state(`${pool}.left-1`)).toHaveAttribute('aria-current', 'step');
    await expect(state('nested')).toHaveCount(0);

    // Without a hold time, what is over stays until it is dismissed, while the turn moves on around it.
    const holdTime = turns.getByRole('spinbutton', { name: 'Keep finished diagrams for (seconds)' });
    await holdTime.fill('0');
    await holdTime.press('Tab');
    const dismiss = turns.getByRole('button', { name: 'Dismiss' });
    await use('Rend', 'rollAttack');
    await expect(state('nested').getByText('Rend')).toBeVisible();
    await expect(dismiss).toHaveCount(0);
    await use('Rend', 'rollDamage');
    await expect(dismiss).toBeVisible();
    await expect(state('action.spent')).toHaveAttribute('aria-current', 'step');
    await page.evaluate(async () => {
      await game.combat?.nextTurn();
    });
    await expect(turns.getByText('Round 2')).toBeVisible();
    await expect(state('action.available')).toHaveAttribute('aria-current', 'step');
    await expect(state('nested').getByText('Rend')).toBeVisible();
    // However far the diagram is scrolled, the button stays within reach.
    const [button, panel] = [await dismiss.boundingBox(), await turns.locator('.scroll').first().boundingBox()];
    if (!button || !panel) throw new Error('Not drawn');
    expect(button.y).toBeGreaterThanOrEqual(panel.y);
    expect(button.x + button.width).toBeLessThanOrEqual(panel.x + panel.width);
    await dismiss.click();
    await expect(state('nested')).toHaveCount(0);
    await use('Multiattack', 'use');
    await use('Rend', 'rollAttack');
    await use('Rend', 'rollDamage');
    await use('Rend', 'rollAttack');
    await use('Rend', 'rollDamage');
    await expect(state('action.spent')).toHaveAttribute('aria-current', 'step');
    await expect(turns.getByText('Action: spent', { exact: true })).toBeVisible();
  } finally {
    await page.evaluate(async id => {
      if (!game.ready) throw new Error('Foundry is not ready');
      await Combat.deleteDocuments(game.combats.map(combat => combat.id));
      await game.actors.get(id)?.delete();
      await game.settings.set('mondarth-visualizer', 'holdTime', 3);
    }, bear);
  }
});
