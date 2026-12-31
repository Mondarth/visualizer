import { expect, test } from '../support/fixtures';
import { joinAs, USERS } from '../support/foundry';

test.use({ actionTimeout: 15_000 });

const CASTER = 'Patient Caster';

test('casting for a minute takes the Action of ten turns', async ({ page }) => {
  await joinAs(page, USERS.gm);
  await page.evaluate(async caster => {
    if (!game.ready) throw new Error('Foundry is not ready');
    // This world is only for tests, so all of its combats can go.
    await Combat.deleteDocuments(game.combats.map(({ id }) => id));
    await Actor.deleteDocuments(game.actors.filter(known => known.name === caster).map(({ id }) => id));
    await game.settings.set('mondarth-visualizer', 'show', 'turns');
    await game.settings.set('mondarth-visualizer', 'hiddenCharts', {});
    const find = async (pack: string, item: string): Promise<object> => {
      const source = game.packs.get(pack);
      const entry = (await source?.getIndex())?.find(known => known.name === item);
      const found = entry && (await source?.getDocument(entry._id));
      if (!(found instanceof Item)) throw new Error('The world is not set up');
      return found.toObject();
    };
    const spell = await find('dnd5e.spells24', 'Identify');
    foundry.utils.mergeObject(spell, { system: { method: 'spell', prepared: 1 } });
    const items = [spell, await find('dnd5e.equipment24', 'Halberd')];
    const actor = await Actor.create({
      name: caster,
      // A type that dnd5e adds.
      type: 'character' as 'base',
      items: items as never,
      system: { attributes: { hp: { value: 20, max: 20 } }, spells: { spell1: { value: 4, override: 4 } } },
    });
    const combat = await Combat.create({ active: true });
    await combat?.createEmbeddedDocuments('Combatant', [{ actorId: actor?.id ?? '', name: caster, initiative: 10 }]);
    await combat?.startCombat();
  }, CASTER);
  const use = (item: string, spellSlot = true): Promise<void> =>
    page.evaluate(
      async ({ name, used, slot }) => {
        if (!game.ready) throw new Error('Foundry is not ready');
        const source = game.actors.getName(name)?.items.getName(used);
        const { activities } = source?.system as unknown as {
          activities: Iterable<{ use: (...args: object[]) => unknown }>;
        };
        const [activity] = activities;
        await activity?.use({ subsequentActions: false, consume: { spellSlot: slot } }, { configure: false }, {});
      },
      { name: CASTER, used: item, slot: spellSlot },
    );
  const nextTurn = (): Promise<void> =>
    page.evaluate(async () => {
      await game.combat?.nextTurn();
    });

  try {
    await page.getByRole('tab', { name: 'Combat Encounters' }).click();
    await page.getByRole('button', { name: 'Show Turns' }).click();
    const turns = page.locator('#mondarth-visualizer-turns');
    const progress = turns.locator('.long-action');
    const spent = turns.getByText('Action: spent', { exact: true });
    await expect(turns.getByText('Action: available', { exact: true })).toBeVisible();

    await use('Identify');
    await expect(progress).toHaveText('Identify: turn 1 of 10');
    await expect(spent).toBeVisible();
    for (let turn = 2; turn <= 10; turn++) {
      await nextTurn();
      await expect(progress).toHaveText(`Identify: turn ${turn} of 10`);
      await expect(spent).toBeVisible();
    }
    await nextTurn();
    await expect(turns.getByText('Action: available', { exact: true })).toBeVisible();
    await expect(progress).toHaveCount(0);

    // Attacking instead of going on ends it.
    await use('Identify');
    await nextTurn();
    await expect(progress).toHaveText('Identify: turn 2 of 10');
    await use('Halberd');
    await expect(progress).toHaveCount(0);
    await nextTurn();
    await expect(turns.getByText('Action: available', { exact: true })).toBeVisible();
    await expect(progress).toHaveCount(0);

    // Without a slot it is a ritual, which takes ten minutes longer.
    await use('Identify', false);
    await expect(progress).toHaveText('Identify: turn 1 of 110');
    await expect(turns.locator('[aria-current="step"]', { hasText: 'Under way' })).toBeVisible();
  } finally {
    await page.evaluate(async name => {
      if (!game.ready) throw new Error('Foundry is not ready');
      await Combat.deleteDocuments(game.combats.map(({ id }) => id));
      await game.actors.getName(name)?.delete();
    }, CASTER);
  }
});
