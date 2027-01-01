import { expect, test } from '../support/fixtures';
import { joinAs, USERS } from '../support/foundry';

test('the state diagram of Bless opens from its sheet', async ({ page }) => {
  await joinAs(page, USERS.gm);

  // Bless from dnd5e's own 2024 spells, shown without adding anything to the world.
  await page.evaluate(async () => {
    const spells = game.packs.get('dnd5e.spells24');
    const entry = (await spells?.getIndex())?.find(({ name }) => name === 'Bless');
    const bless = entry && (await spells?.getDocument(entry._id));
    if (!(bless instanceof Item)) throw new Error('Bless is not in dnd5e.spells24');
    const { sheet } = bless;
    if (!(sheet instanceof foundry.applications.api.ApplicationV2))
      throw new Error('The sheet is not an ApplicationV2');
    await sheet.render({ force: true });
  });

  await page.getByRole('button', { name: 'Toggle Controls' }).last().click();
  await page.getByText('Show State Diagram').click();

  for (const name of ['Source', 'Each target', 'Effect: Blessed', 'Source: Concentration']) {
    await expect(page.getByRole('img', { name, exact: true })).toBeVisible();
  }
  await expect(page.getByText('while active: Saving throws + 1d4')).toBeVisible();
});

test("the diagram opens from the item's menu on a character sheet, and fits a small window", async ({ page }) => {
  await joinAs(page, USERS.gm);

  await page.evaluate(async () => {
    const spells = game.packs.get('dnd5e.spells24');
    const entry = (await spells?.getIndex())?.find(({ name }) => name === 'Bless');
    const bless = entry && (await spells?.getDocument(entry._id));
    if (!(bless instanceof Item)) throw new Error('Bless is not in dnd5e.spells24');
    // `character` is a type that dnd5e adds.
    const actor = await Actor.create({
      name: 'Diagram Tester',
      type: 'character' as 'base',
      items: [bless.toObject()],
    });
    const sheet = actor?.sheet;
    if (!(sheet instanceof foundry.applications.api.ApplicationV2)) throw new Error('The actor has no sheet');
    await sheet.render({ force: true });
    sheet.changeTab('spells', 'primary');
  });

  try {
    await page.locator('[data-item-id]').getByText('Bless', { exact: true }).click({ button: 'right' });
    await page.getByText('Show State Diagram').click();
    const diagram = page.locator('[id^="mondarth-visualizer-activity-"]');
    await expect(diagram.getByRole('img')).toHaveCount(4);

    await page.evaluate(() => {
      const app = [...foundry.applications.instances.values()].find(({ id }) =>
        id.startsWith('mondarth-visualizer-activity-'),
      );
      app?.setPosition({ left: 10, top: 10, width: 300, height: 260 });
    });

    // The largest diagram scrolls both ways within its panel, and the panel fits in the window.
    const area = diagram.locator('details').last().locator('.scroll');
    await expect
      .poll(() =>
        area.evaluate(({ scrollWidth, clientWidth, scrollHeight, clientHeight }) => [
          scrollWidth > clientWidth,
          scrollHeight > clientHeight,
          clientHeight < 260,
        ]),
      )
      .toEqual([true, true, true]);

    const target = diagram.getByRole('img', { name: 'Each target' });
    await diagram.getByText('Each target', { exact: true }).click();
    await expect(target).toBeHidden();
    await diagram.getByText('Each target', { exact: true }).click();
    await expect(target).toBeVisible();
  } finally {
    await page.evaluate(async () => {
      if (!game.ready) throw new Error('Foundry is not ready');
      await game.actors.getName('Diagram Tester')?.delete();
    });
  }
});

test('the diagram of a Multiattack shows what it allows, without a combat', async ({ page }, testInfo) => {
  await joinAs(page, USERS.gm);
  const open = (actor: string): Promise<void> =>
    page.evaluate(async wanted => {
      const pack = game.packs.get('dnd5e.actors24');
      const entry = (await pack?.getIndex())?.find(({ name }) => name === wanted);
      const source = entry && (await pack?.getDocument(entry._id));
      const sheet = source instanceof Actor ? source.items.getName('Multiattack')?.sheet : undefined;
      if (!(sheet instanceof foundry.applications.api.ApplicationV2)) throw new Error(`No Multiattack of ${wanted}`);
      await sheet.render({ force: true });
    }, actor);

  await open('Black Bear');
  await page.getByRole('button', { name: 'Toggle Controls' }).last().click();
  await page.getByText('Show State Diagram').click();

  const diagram = page.locator('[id^="mondarth-visualizer-activity-"]');
  await expect(diagram.getByRole('img', { name: 'Multiattack', exact: true })).toBeVisible();
  for (const label of ['Rend', '2 left', '1 left']) {
    await expect(diagram.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(diagram.getByText('could not be read')).toHaveCount(0);
  await testInfo.attach('multiattack', { body: await diagram.screenshot(), contentType: 'image/png' });

  // Where the pointer really is decides, so that the thin line and what is written at it can both be reached.
  const first = diagram.locator('[data-edge="action.multiattack.0.0.left-2.use"]');
  const second = diagram.locator('[data-edge="action.multiattack.0.0.left-1.use"]');
  await first.locator('text').first().hover();
  await expect(first).toHaveClass(/pointed/);
  await expect(second).not.toHaveClass(/pointed/);
  await diagram.locator('[data-node="action.multiattack.0.0.left-1"]').hover();
  await expect(first).toHaveClass(/incoming/);
  await expect(second).toHaveClass(/outgoing/);
  // A colour that the theme does not define falls back to that of the text.
  const colour = (edge: typeof first): Promise<string> =>
    edge.locator('.line').evaluate(line => getComputedStyle(line).stroke);
  const plain = await colour(diagram.locator('[data-edge="use"]'));
  expect(new Set([plain, await colour(first), await colour(second)]).size).toBe(3);
  await testInfo.attach('highlighted', { body: await diagram.screenshot(), contentType: 'image/png' });
});
