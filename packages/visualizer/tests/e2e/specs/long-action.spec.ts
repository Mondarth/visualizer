import type { Page } from '@playwright/test';

import { expect, test } from '../support/fixtures';
import { joinAs, USERS } from '../support/foundry';

test.use({ actionTimeout: 15_000 });

const CASTER = 'Patient Caster';

/**
 * Put a caster with Identify and a Halberd in a combat, with the window open.
 * @param page - The GM's page
 * @param holds - Whether long castings are made to wait
 * @returns What the caster can do
 */
async function begin(
  page: Page,
  holds: boolean,
): Promise<{ use: (item: string, spellSlot?: boolean) => Promise<void>; nextTurn: () => Promise<void> }> {
  await joinAs(page, USERS.gm);
  await page.evaluate(
    async ({ caster, on }) => {
      if (!game.ready) throw new Error('Foundry is not ready');
      // This world is only for tests, so all of its combats can go.
      await Combat.deleteDocuments(game.combats.map(({ id }) => id));
      await Actor.deleteDocuments(game.actors.filter(known => known.name === caster).map(({ id }) => id));
      await game.settings.set('mondarth-visualizer-dnd5e', 'holdCasting', on);
      await game.settings.set('mondarth-visualizer', 'scope', 'whole');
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
      const feature = {
        name: 'Borrowed Insight',
        type: 'feat',
        system: {
          uses: { max: '1', spent: 0 },
          activities: {
            dnd5eactivity000: {
              _id: 'dnd5eactivity000',
              type: 'cast',
              spell: { uuid: `Compendium.dnd5e.spells24.Item.${(spell as { _id: string })._id}` },
              consumption: { targets: [{ type: 'itemUses', value: '1' }], spellSlot: false },
            },
          },
        },
      };
      const items = [spell, await find('dnd5e.equipment24', 'Halberd'), feature];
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
    },
    { caster: CASTER, on: holds },
  );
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
  await page.getByRole('tab', { name: 'Combat Encounters' }).click();
  await page.getByRole('button', { name: 'Show Turns' }).click();
  return { use, nextTurn };
}

/**
 * Leave the world as it was.
 * @param page - The GM's page
 */
const end = (page: Page): Promise<void> =>
  page.evaluate(async name => {
    if (!game.ready) throw new Error('Foundry is not ready');
    await game.settings.set('mondarth-visualizer-dnd5e', 'holdCasting', false);
    await Combat.deleteDocuments(game.combats.map(({ id }) => id));
    await game.actors.getName(name)?.delete();
  }, CASTER);

test('casting for a minute takes the Action of ten turns', async ({ page }) => {
  const { use, nextTurn } = await begin(page, false);

  try {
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
    await end(page);
  }
});

test('casting that is made to wait costs nothing until its last turn, nor if it fails', async ({ page }) => {
  const { use, nextTurn } = await begin(page, true);
  const stand = (): Promise<object> =>
    page.evaluate(name => {
      if (!game.ready) throw new Error('Foundry is not ready');
      const actor = game.actors.getName(name);
      const { spells } = actor?.system as unknown as { spells: { spell1: { value: number } } };
      return {
        slots: spells.spell1.value,
        effects: actor?.effects.map(effect => effect.name),
        cards: game.messages.filter(({ speaker }) => speaker.actor === actor?.id).length,
      };
    }, CASTER);
  try {
    const turns = page.locator('#mondarth-visualizer-turns');
    const progress = turns.locator('.long-action');
    const untouched = { slots: 4, effects: ['Casting: Identify'], cards: 0 };
    await use('Identify');
    await expect(progress).toHaveText('Identify: turn 1 of 10');
    await expect(turns.getByText('Action: spent', { exact: true })).toBeVisible();
    expect(await stand()).toEqual(untouched);

    // Attacking instead of going on ends it.
    await use('Halberd');
    await expect(progress).toHaveCount(0);
    await expect.poll(stand).toEqual({ slots: 4, effects: [], cards: 1 });

    await nextTurn();
    await use('Identify');
    for (let turn = 2; turn <= 10; turn++) {
      await expect(progress).toHaveText(`Identify: turn ${turn - 1} of 10`);
      expect(await stand()).toEqual({ ...untouched, cards: 1 });
      await nextTurn();
    }
    await expect(progress).toHaveText('Identify: turn 10 of 10');
    await expect.poll(stand).toEqual({ slots: 3, effects: [], cards: 2 });
    await expect(turns.getByText('Action: spent', { exact: true })).toBeVisible();
    await nextTurn();
    await expect(turns.getByText('Action: available', { exact: true })).toBeVisible();

    // Using it again asks whether to stop.
    const question = page.getByRole('dialog').filter({ hasText: 'Casting: Identify' });
    await use('Identify');
    await expect(progress).toHaveText('Identify: turn 1 of 10');
    await use('Identify');
    await question.getByRole('button', { name: 'No' }).click();
    await expect(question).toHaveCount(0);
    expect(await stand()).toEqual({ slots: 3, effects: ['Casting: Identify'], cards: 2 });
    await use('Identify');
    await question.getByRole('button', { name: 'Yes' }).click();
    await expect(progress).toHaveText('Identify: broken off on turn 1 of 10');
    await expect.poll(stand).toEqual({ slots: 3, effects: [], cards: 2 });
  } finally {
    await end(page);
  }
});

test('casting through a feature waits as well, and the feature pays for it in the end', async ({ page }) => {
  const { nextTurn } = await begin(page, true);
  const stand = (): Promise<object> =>
    page.evaluate(name => {
      if (!game.ready) throw new Error('Foundry is not ready');
      const actor = game.actors.getName(name);
      const feature = actor?.items.getName('Borrowed Insight');
      const { uses } = feature?.system as unknown as { uses: { spent: number } };
      const cards = game.messages.filter(({ speaker }) => speaker.actor === actor?.id).length;
      return { spent: uses.spent, effects: actor?.effects.map(effect => effect.name), cards };
    }, CASTER);
  try {
    const progress = page.locator('#mondarth-visualizer-turns .long-action');
    // As somebody does who clicks it: nothing is said of what to spend.
    await page.evaluate(async name => {
      if (!game.ready) throw new Error('Foundry is not ready');
      const feature = game.actors.getName(name)?.items.getName('Borrowed Insight');
      const { activities } = feature?.system as unknown as {
        activities: Iterable<{ use: (...args: object[]) => unknown }>;
      };
      const [activity] = activities;
      await activity?.use({ subsequentActions: false }, { configure: false }, {});
    }, CASTER);
    await expect(progress).toHaveText('Identify: turn 1 of 10');
    const untouched = { spent: 0, effects: ['Casting: Identify'], cards: 0 };
    expect(await stand()).toEqual(untouched);
    for (let turn = 2; turn <= 10; turn++) {
      await nextTurn();
      await expect(progress).toHaveText(`Identify: turn ${turn} of 10`);
      if (turn < 10) expect(await stand()).toEqual(untouched);
    }
    await expect.poll(stand).toEqual({ spent: 1, effects: [], cards: 1 });
  } finally {
    await end(page);
  }
});
