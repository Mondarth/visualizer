import { expect, test } from '../support/fixtures';
import { joinAs, USERS } from '../support/foundry';

test.use({ actionTimeout: 15_000 });

test('casting a spell spends the Action and a slot, and takes someone who can act', async ({ page }) => {
  await joinAs(page, USERS.gm);
  const caster = await page.evaluate(async () => {
    if (!game.ready) throw new Error('Foundry is not ready');
    // This world is only for tests, so all of its combats can go.
    await Combat.deleteDocuments(game.combats.map(({ id }) => id));
    await game.settings.set('mondarth-visualizer', 'focusOnAction', false);
    await game.settings.set('mondarth-visualizer', 'hideInaccessible', true);
    await game.settings.set('mondarth-visualizer', 'hiddenCharts', {});
    const pack = game.packs.get('dnd5e.spells24');
    const entry = (await pack?.getIndex())?.find(({ name }) => name === 'Bless');
    const bless = entry && (await pack?.getDocument(entry._id));
    if (!(bless instanceof Item)) throw new Error('No Bless');
    const spell = foundry.utils.mergeObject(bless.toObject(), { system: { method: 'spell', prepared: 1 } });
    const actor = await Actor.create({
      name: 'Live Caster',
      // A type that dnd5e adds.
      type: 'character' as 'base',
      items: [spell],
      system: { attributes: { hp: { value: 20, max: 20 } }, spells: { spell1: { value: 2, override: 2 } } },
    });
    const combat = await Combat.create({ active: true });
    await combat?.createEmbeddedDocuments('Combatant', [{ actorId: actor?.id ?? '', name: 'Caster', initiative: 10 }]);
    await combat?.startCombat();
    return actor?.id ?? '';
  });
  const change = (changes: object): Promise<void> =>
    page.evaluate(
      async ({ id, data }) => {
        if (!game.ready) throw new Error('Foundry is not ready');
        await game.actors.get(id)?.update(data);
      },
      { id: caster, data: changes },
    );

  try {
    await page.getByRole('tab', { name: 'Combat Encounters' }).click();
    await page.getByRole('button', { name: 'Show Turns' }).click();
    const turns = page.locator('#mondarth-visualizer-turns');
    const isAt = (id: string): Promise<void> =>
      expect(turns.locator(`[data-node="${id}"]`)).toHaveAttribute('aria-current', 'step');
    await isAt('slot.available');

    await page.evaluate(async id => {
      if (!game.ready) throw new Error('Foundry is not ready');
      const used = game.actors.get(id)?.items.getName('Bless');
      const { activities } = used?.system as unknown as {
        activities: Iterable<{ use: (usage: object, dialog: object, message: object) => Promise<unknown> }>;
      };
      const [activity] = activities;
      // Without a scene there is nowhere to place anything.
      await activity?.use({ create: { measuredTemplate: false } }, { configure: false }, {});
    }, caster);
    await expect(turns.getByText('Action: spent', { exact: true })).toBeVisible();
    await isAt('slot.spent');

    await page.evaluate(async () => {
      await game.combat?.nextTurn();
    });
    await expect(turns.getByText('Round 2')).toBeVisible();
    await isAt('slot.available');

    // One slot is left, but nobody casts anything at 0 Hit Points.
    await change({ 'system.attributes.hp.value': 0 });
    await isAt('slot.unavailable');
    await isAt('action.unavailable');
    await change({ 'system.attributes.hp.value': 20 });
    await isAt('slot.available');
    await change({ 'system.spells.spell1.value': 0 });
    await isAt('slot.unavailable');
    await isAt('action.available');
  } finally {
    await page.evaluate(async id => {
      if (!game.ready) throw new Error('Foundry is not ready');
      await Combat.deleteDocuments(game.combats.map(combat => combat.id));
      await game.actors.get(id)?.delete();
    }, caster);
  }
});
