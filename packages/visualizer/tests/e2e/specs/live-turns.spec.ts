import type { Locator, Page } from '@playwright/test';

import { disableCanvas, expect, test } from '../support/fixtures';
import { joinAs, USERS } from '../support/foundry';

const HERO = 'Live Hero';
const FOE = 'Live Foe';

/** The part of dnd5e's activities that the test uses. */
interface AttackActivity {
  use: (usage: object, dialog: object, message: object) => Promise<{ message?: ChatMessage }>;
  rollAttack: (config: object, dialog: object, message: object) => Promise<unknown>;
  rollDamage: (config: object, dialog: object, message: object) => Promise<unknown>;
}

/**
 * Begin an attack with the hero's Halberd, as whoever is logged in, without rolling anything.
 * @param page - Their page
 * @returns The ID of its chat card
 */
async function beginAttack(page: Page): Promise<string> {
  return page.evaluate(async name => {
    if (!game.ready) throw new Error('Foundry is not ready');
    const halberd = game.actors.getName(name)?.items.getName('Halberd');
    const { activities } = halberd?.system as unknown as { activities: Iterable<AttackActivity> };
    const [attack] = activities;
    const used = await attack?.use({ subsequentActions: false }, { configure: false }, {});
    if (!used?.message?.id) throw new Error('No chat card');
    return used.message.id;
  }, HERO);
}

/**
 * Roll for an attack that has begun. The roll is linked to the card as dnd5e's own buttons do.
 * @param page - The page of whoever began it
 * @param card - The ID of the chat card
 * @param roll - What to roll
 */
async function rollFrom(page: Page, card: string, roll: 'rollAttack' | 'rollDamage'): Promise<void> {
  await page.evaluate(
    async ({ name, origin, method }) => {
      if (!game.ready) throw new Error('Foundry is not ready');
      const halberd = game.actors.getName(name)?.items.getName('Halberd');
      const { activities } = halberd?.system as unknown as { activities: Iterable<AttackActivity> };
      const [attack] = activities;
      await attack?.[method]({}, { configure: false }, { data: { system: { origin } } });
    },
    { name: HERO, origin: card, method: roll },
  );
}

/**
 * Wait until something in a diagram is scrolled into view. `toBeInViewport` never sees SVG text in WebKit.
 * @param shown - What has to be in view
 * @param panel - The part of the window that scrolls the diagram
 */
async function expectWithinPanel(shown: Locator, panel: Locator): Promise<void> {
  await expect(async () => {
    const [inner, outer] = [await shown.boundingBox(), await panel.boundingBox()];
    if (!inner || !outer) throw new Error('Not drawn');
    expect(inner.x).toBeGreaterThanOrEqual(outer.x);
    expect(inner.y).toBeGreaterThanOrEqual(outer.y);
    expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
    expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height);
  }).toPass({ timeout: 15_000 });
}

/**
 * Open the window from the combat tracker.
 * @param page - A page showing the game
 */
async function showTurns(page: Page): Promise<void> {
  await page.getByRole('tab', { name: 'Combat Encounters' }).click();
  await page.getByRole('button', { name: 'Show Turns' }).click();
  await expect(page.locator('#mondarth-visualizer-turns').getByRole('heading', { name: 'Round 1' })).toBeVisible();
}

// A click that can never happen fails early, rather than using up the whole test.
test.use({ actionTimeout: 15_000 });

test('the turns of a combat show as people play, to a player only for their own character', async ({
  page,
  browser,
}) => {
  await joinAs(page, USERS.gm);
  await page.evaluate(
    async ({ hero, foe, player }) => {
      if (!game.ready) throw new Error('Foundry is not ready');
      // The world keeps what an earlier run chose.
      await game.settings.set('mondarth-visualizer', 'scope', 'whole');
      await game.settings.set('mondarth-visualizer', 'doNotFollow', false);
      await game.settings.set('mondarth-visualizer', 'holdTime', 3);
      await game.settings.set('mondarth-visualizer', 'hiddenCharts', {});
      await game.settings.set('mondarth-visualizer', 'hideInaccessible', true);
      const equipment = game.packs.get('dnd5e.equipment24');
      const entry = (await equipment?.getIndex())?.find(({ name }) => name === 'Halberd');
      const halberd = entry && (await equipment?.getDocument(entry._id));
      const owner = game.users.getName(player)?.id;
      if (!(halberd instanceof Item) || !owner) throw new Error('The world is not set up');
      // A run that was cut off leaves its own behind. This world is only for tests, so all of its combats can go.
      await Combat.deleteDocuments(game.combats.map(({ id }) => id));
      const old = game.actors.filter(({ name }) => name === hero || name === foe);
      await Actor.deleteDocuments(old.map(({ id }) => id));
      // `character` and `npc` are types that dnd5e adds.
      const actors = await Actor.createDocuments([
        {
          name: hero,
          type: 'character' as 'base',
          items: [halberd.toObject()],
          ownership: { [owner]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER },
        },
        { name: foe, type: 'npc' as 'base' },
      ]);
      const combat = await Combat.create({ active: true });
      await combat?.createEmbeddedDocuments(
        'Combatant',
        // Foundry does not return them in the order they were given in.
        actors.map(({ id, name }) => ({ actorId: id, name, initiative: name === hero ? 20 : 10 })),
      );
      await combat?.startCombat();
    },
    { hero: HERO, foe: FOE, player: USERS.player },
  );

  const context = await browser.newContext();
  await disableCanvas(context);
  try {
    const playerPage = await context.newPage();
    const problems: string[] = [];
    playerPage.on('pageerror', error => problems.push(error.message));
    await joinAs(playerPage, USERS.player);

    await showTurns(page);
    await showTurns(playerPage);
    const [gmTurns, playerTurns] = [page, playerPage].map(shown => shown.locator('#mondarth-visualizer-turns'));
    if (!gmTurns || !playerTurns) throw new Error('No windows');
    await expect(gmTurns.getByText(FOE, { exact: true })).toBeVisible();
    await expect(playerTurns.getByText(HERO, { exact: true })).toBeVisible();
    await expect(playerTurns.getByText(FOE, { exact: true })).toHaveCount(0);

    // The hero has no spell slots, so that part of the turn is left out unless the GM asks for it.
    const gmDiagram = gmTurns.getByRole('img', { name: 'Turn', exact: true });
    const spellSlot = gmDiagram.getByText('Spell slot', { exact: true });
    await expect(gmDiagram).toBeVisible();
    await expect(spellSlot).toHaveCount(0);
    const hero = gmTurns.locator('details', { hasText: HERO }).first();
    await hero.getByText(/^Hidden states/).click();
    await expect(hero.getByText('Spell slot: needs spell slots.')).toBeVisible();
    const hide = gmTurns.getByRole('checkbox', { name: 'Hide inaccessible activities' });
    await hide.uncheck();
    await expect(spellSlot).toHaveCount(1);
    await hide.check();
    await expect(spellSlot).toHaveCount(0);

    // A chart can be hidden from its menu, by this user only, until it is shown again.
    const movement = gmDiagram.locator('[data-node="movement.remaining"]');
    await movement.click({ button: 'right' });
    await page.getByText('Hide this state diagram').click();
    await expect(movement).toHaveCount(0);
    await expect(playerTurns.locator('[data-node="movement.remaining"]')).toHaveCount(1);
    await hero.getByText(/^Hidden states/).click();
    await expect(hero.getByText('Movement: Hidden by player')).toBeVisible();
    // What is hidden stays hidden after a reload.
    const reaction = hero.locator('[data-chart="reaction"]');
    await reaction.click({ button: 'right' });
    await page.getByText('Hide this state diagram').click();
    await expect(reaction).toHaveCount(0);
    await page.reload();
    await page.waitForFunction(() => typeof game !== 'undefined' && game.ready);
    await showTurns(page);
    await expect(gmDiagram).toBeVisible();
    await expect(movement).toHaveCount(0);
    await hero.getByText(/^Hidden states/).click();
    for (const chart of ['Movement', 'Reaction']) await hero.getByRole('button', { name: `Show ${chart}` }).click();
    await expect(movement).toHaveCount(1);
    await expect(reaction).toHaveCount(1);

    // Pointing at a current state shows what decides how it goes on.
    await gmDiagram.locator('[data-node="action.available"]').hover();
    await expect(gmTurns.getByRole('tooltip')).toContainText('Actions');
    await expect(gmTurns.getByRole('tooltip')).toContainText('1 of 1');
    await page.mouse.move(0, 0);
    await expect(gmTurns.getByRole('tooltip')).toHaveCount(0);

    // Nobody acts at 0 Hit Points, whether or not a condition says so.
    const setHitPoints = (value: number): Promise<void> =>
      page.evaluate(
        async ({ name, hp }) => {
          if (!game.ready) throw new Error('Foundry is not ready');
          const changes = { 'system.attributes.hp.value': hp, 'system.attributes.hp.max': 20 };
          await game.actors.getName(name)?.update(changes as object);
        },
        { name: HERO, hp: value },
      );
    await setHitPoints(0);
    for (const turns of [gmTurns, playerTurns]) {
      await expect(turns.getByText('Action: unavailable', { exact: true }).first()).toBeVisible();
    }
    await gmDiagram.locator('[data-node="action.unavailable"]').hover();
    await expect(gmTurns.getByRole('tooltip')).toContainText(/Incapacitated\s*yes/);
    await page.mouse.move(0, 0);
    await setHitPoints(20);
    await expect(gmDiagram.locator('[data-node="action.available"]')).toHaveAttribute('aria-current', 'step');

    // While the attack goes on, it shows in the state of the turn that it is made in.
    const card = await beginAttack(playerPage);
    for (const turns of [gmTurns, playerTurns]) {
      const diagram = turns.getByRole('img', { name: 'Turn', exact: true });
      await expectWithinPanel(diagram.getByText('Attack roll', { exact: true }), diagram.locator('..'));
      await expect(diagram.getByText('Object interaction', { exact: true })).toHaveCount(1);
    }
    await expect(gmTurns.getByRole('checkbox', { name: 'Do not scroll automatically' })).toBeInViewport();
    // One user's choice does not change what another sees.
    await gmTurns.getByRole('combobox', { name: 'Scope' }).selectOption('Only current sub-chart');
    await expect(
      gmTurns.getByRole('img', { name: 'Action', exact: true }).getByText('Attack roll', { exact: true }),
    ).toBeVisible();
    await expect(gmTurns.getByRole('img', { name: 'Turn', exact: true })).toHaveCount(0);
    await expect(playerTurns.getByRole('img', { name: 'Turn', exact: true })).toBeVisible();

    await rollFrom(playerPage, card, 'rollAttack');
    await rollFrom(playerPage, card, 'rollDamage');
    for (const turns of [gmTurns, playerTurns]) {
      await expect(turns.getByText('Action: spent', { exact: true })).toBeVisible();
      await expect(turns.getByText('– Attack action')).toBeVisible();
      await expect(turns.getByRole('listitem').filter({ hasText: 'Halberd' })).toHaveCount(1);
    }
    // Once it is over, nothing of the turn is drawn until all of it is wanted.
    await expect(gmTurns.getByRole('img', { name: 'Action', exact: true })).toHaveCount(0);
    await gmTurns.getByRole('combobox', { name: 'Scope' }).selectOption('Whole chart');
    const whole = gmTurns.getByRole('img', { name: 'Turn', exact: true });
    await expect(whole).toBeVisible();
    await expect(whole.getByText('Attack roll', { exact: true })).toHaveCount(0);

    await page.evaluate(async () => {
      await game.combat?.nextTurn();
    });
    await expect(playerTurns.getByText('current turn')).toHaveCount(0);
    await playerTurns.getByText(HERO, { exact: true }).click();
    await rollFrom(playerPage, await beginAttack(playerPage), 'rollAttack');
    await expect(playerTurns.getByText('Reaction: spent', { exact: true })).toBeVisible();
    await expect(playerTurns.getByText("(in another's turn)")).toBeVisible();

    // What was recorded outlasts a reload.
    await playerPage.reload();
    await playerPage.waitForFunction(() => typeof game !== 'undefined' && game.ready);
    await showTurns(playerPage);
    await playerTurns.getByText(HERO, { exact: true }).click();
    await expect(playerTurns.getByText('Reaction: spent', { exact: true })).toBeVisible();

    // An enemy shows only once the GM grants it, and no longer than that.
    const access = gmTurns.locator('details', { hasText: FOE }).getByRole('checkbox', { name: USERS.player });
    await gmTurns.locator('details', { hasText: FOE }).getByText('Players who can see this').click();
    await expect(access).not.toBeChecked();
    await access.check();
    await expect(playerTurns.getByText(FOE, { exact: true })).toBeVisible();
    await access.uncheck();
    await expect(playerTurns.getByText(FOE, { exact: true })).toHaveCount(0);
    expect(problems).toEqual([]);
  } finally {
    await context.close();
    await page.evaluate(
      async names => {
        if (!game.ready) throw new Error('Foundry is not ready');
        await game.combat?.delete();
        for (const name of names) await game.actors.getName(name)?.delete();
      },
      [HERO, FOE],
    );
  }
});
