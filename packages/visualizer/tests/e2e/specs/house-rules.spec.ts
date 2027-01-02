import { expect, test } from '../support/fixtures';
import { joinAs, USERS } from '../support/foundry';

const HERO = 'House Rules Hero';

test.use({ actionTimeout: 15_000 });

test('a GM turns on a second Reaction each round, and the turns count it', async ({ page }, testInfo) => {
  await joinAs(page, USERS.gm);
  await page.evaluate(async name => {
    if (!game.ready) throw new Error('Foundry is not ready');
    // This world is only for tests, so all of its combats can go.
    await Combat.deleteDocuments(game.combats.map(({ id }) => id));
    await game.settings.set('mondarth-visualizer', 'scope', 'whole');
    await game.settings.set('mondarth-visualizer', 'hiddenCharts', {});
    await game.settings.set('mondarth-visualizer', 'houseRules', []);
    const parry = {
      name: 'Riposte',
      type: 'feat',
      system: { activities: { riposte000000000: { type: 'utility', activation: { type: 'reaction' } } } },
    };
    const create = async (actor: object): Promise<string> =>
      ((await Actor.create(actor as never)) as { id: string } | undefined)?.id ?? '';
    const system = { attributes: { hp: { value: 20, max: 20 } } };
    const hero = await create({ name, type: 'character', system, items: [parry] });
    const foe = await create({ name: `${name}'s Foe`, type: 'npc', system });
    const combat = await Combat.create({ active: true });
    await combat?.createEmbeddedDocuments('Combatant', [
      { actorId: hero, name, initiative: 10 },
      { actorId: foe, name: 'Foe', initiative: 20 },
    ]);
    await combat?.startCombat();
  }, HERO);
  const react = (): Promise<void> =>
    page.evaluate(async name => {
      if (!game.ready) throw new Error('Foundry is not ready');
      const riposte = game.actors.getName(name)?.items.getName('Riposte');
      const { activities } = riposte?.system as unknown as {
        activities: Iterable<{ use: (usage: object, dialog: object, message: object) => Promise<unknown> }>;
      };
      const [activity] = activities;
      await activity?.use({}, { configure: false }, {});
    }, HERO);

  try {
    await page.getByRole('tab', { name: 'Combat Encounters' }).click();
    await page.getByRole('button', { name: 'Show Turns' }).click();
    const turns = page.locator('#mondarth-visualizer-turns');
    const hero = turns.locator('details', { hasText: HERO }).first();
    await expect(hero.getByText('Reaction: available', { exact: true })).toBeVisible();
    await react();
    await expect(hero.getByText('Reaction: spent', { exact: true })).toBeVisible();

    // From Foundry's own settings, as a GM would.
    await page.evaluate(
      () =>
        void (game.settings as unknown as { sheet: { render: (options: object) => unknown } }).sheet.render({
          force: true,
        }),
    );
    const settings = page.locator('#settings-config');
    await settings.getByRole('button', { name: /^Mondarth Visualizer(?! \(D&D)/ }).click();
    await settings.getByRole('button', { name: 'Open Editor' }).click();
    const rules = page.locator('#mondarth-visualizer-editor');
    await rules.getByRole('button', { name: 'Two Reactions each round', exact: true }).click();
    await expect(rules.getByText('Reactions: 2 instead of 1')).toBeVisible();
    await rules.getByRole('checkbox', { name: 'Two Reactions each round' }).check();
    await testInfo.attach('house-rules', { body: await rules.screenshot(), contentType: 'image/png' });
    // Those that are on can be put in order, and the keyboard goes along.
    await rules.getByRole('checkbox', { name: 'Disengage ends after the first move away' }).check();
    const down = rules.getByRole('button', { name: 'Move down: Two Reactions each round' });
    await down.click();
    await expect(down).toBeDisabled();
    await expect(rules.getByRole('checkbox', { name: 'Two Reactions each round' })).toBeFocused();
    await rules.getByRole('checkbox', { name: 'Disengage ends after the first move away' }).uncheck();
    await expect(down).toHaveCount(0);
    // The game system has more in it than there is room for. The last of it can still be reached, and the sets stay.
    await rules.getByRole('button', { name: /2024/ }).click();
    await testInfo.attach('game-system', { body: await rules.screenshot(), contentType: 'image/png' });
    const last = rules.getByRole('region', { name: 'Chosen change set' }).getByRole('listitem').last();
    await expect(last).not.toBeInViewport();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    await expect(rules.getByRole('checkbox', { name: 'Two Reactions each round' })).toBeInViewport();
    const divider = rules.getByRole('separator', { name: 'Width of the change sets' });
    const box = await divider.boundingBox();
    if (!box) throw new Error('Not shown');
    await page.mouse.move(box.x + 2, box.y + 50);
    await page.mouse.down();
    await page.mouse.move(box.x + 102, box.y + 50, { steps: 5 });
    await page.mouse.up();
    await expect(divider).toHaveAttribute('aria-valuenow', '380');
    await rules.getByRole('button', { name: 'Close Window' }).click();
    await settings.getByRole('button', { name: 'Close Window' }).click();

    // At once, for the turn being taken as well.
    await expect(turns.getByText('Change sets: Two Reactions each round')).toBeVisible();
    await expect(hero.getByText('Reaction: 1 of 2 spent', { exact: true })).toBeVisible();
    await hero.locator('summary').first().click();
    await hero.locator('details > summary', { hasText: /^Reaction$/ }).click();
    const diagram = hero.getByRole('img', { name: 'Reaction', exact: true });
    await diagram.locator('[data-node="available"]').hover();
    await expect(turns.getByRole('tooltip')).toContainText(/1 of 2\s*Change set\s*Two Reactions each round/);
    await testInfo.attach('two-reactions', { body: await turns.screenshot(), contentType: 'image/png' });
    await page.mouse.move(0, 0);
    await react();
    await expect(hero.getByText('Reaction: 2 of 2 spent', { exact: true })).toBeVisible();

    // The turns have a shorter way there.
    await turns.getByRole('button', { name: 'Open Editor' }).click();
    await rules.getByRole('checkbox', { name: 'Two Reactions each round' }).uncheck();
    await expect(turns.getByText('Change sets: none')).toBeVisible();
  } finally {
    await page.evaluate(async name => {
      if (!game.ready) throw new Error('Foundry is not ready');
      await game.settings.set('mondarth-visualizer', 'houseRules', []);
      await Combat.deleteDocuments(game.combats.map(({ id }) => id));
      const made = game.actors.filter(actor => actor.name.startsWith(name));
      await Actor.deleteDocuments(made.map(({ id }) => id));
    }, HERO);
  }
});

test('a healing potion drunk as an Action can heal the most', async ({ page }, testInfo) => {
  const name = 'Potion Hero';
  await joinAs(page, USERS.gm);
  await page.evaluate(async hero => {
    if (!game.ready) throw new Error('Foundry is not ready');
    await Combat.deleteDocuments(game.combats.map(({ id }) => id));
    await game.settings.set('mondarth-visualizer', 'scope', 'whole');
    await game.settings.set('mondarth-visualizer', 'hiddenCharts', {});
    await game.settings.set('mondarth-visualizer', 'markDifferences', true);
    // So that the diagram of what is over stays.
    await game.settings.set('mondarth-visualizer', 'holdTime', 0);
    await game.settings.set('mondarth-visualizer', 'houseRules', []);
    const activity = (called: string, type: string): object => ({
      type: 'heal',
      name: called,
      activation: { type },
      healing: { number: 2, denomination: 4, bonus: '2', types: ['healing'] },
    });
    const potion = {
      name: 'Hero’s Potion',
      type: 'consumable',
      system: {
        identifier: 'potion-of-healing',
        type: { value: 'potion' },
        activities: { drinkbonus000000: activity('Drink (Bonus Action)', 'bonus') },
      },
    };
    const system = { attributes: { hp: { value: 20, max: 90 } } };
    const actor = (await Actor.create({ name: hero, type: 'character', system, items: [potion] } as never)) as
      { id: string } | undefined;
    const combat = await Combat.create({ active: true });
    await combat?.createEmbeddedDocuments('Combatant', [{ actorId: actor?.id ?? '', name: hero, initiative: 10 }]);
    await combat?.startCombat();
  }, name);
  /** Drink it as an Action, and give the most that it can, whatever was rolled. */
  const drink = (): Promise<void> =>
    page.evaluate(async hero => {
      interface Activity {
        name: string;
        use: (...args: object[]) => Promise<{ message: { id: string } }>;
        rollDamage: (...args: object[]) => Promise<unknown>;
      }
      if (!game.ready) throw new Error('Foundry is not ready');
      const actor = game.actors.getName(hero);
      const potion = actor?.items.getName('Hero’s Potion');
      const activities = [...(potion?.system as unknown as { activities: Iterable<Activity> }).activities];
      const activity = activities.find(known => known.name === 'Drink (Action)');
      const { message } = (await activity?.use({ subsequentActions: false }, { configure: false }, {})) ?? {};
      // So that it is not the most by chance.
      const random = CONFIG.Dice.randomUniform;
      CONFIG.Dice.randomUniform = () => 0.99;
      await activity?.rollDamage({}, { configure: false }, { data: { system: { origin: message?.id } } });
      CONFIG.Dice.randomUniform = random;
      const originatingMessage = game.messages.contents.at(-1);
      await (actor as unknown as { applyDamage: (...args: object[]) => Promise<unknown> }).applyDamage(
        [{ value: 10, type: 'healing' }],
        { originatingMessage },
      );
    }, name);

  try {
    // What the diagram offers, while the potion has only its usual activity.
    await page.evaluate(() => game.settings.set('mondarth-visualizer', 'houseRules', ['potion-as-action']));
    await page.evaluate(hero => {
      if (!game.ready) throw new Error('Foundry is not ready');
      const potion = game.actors.getName(hero)?.items.getName('Hero’s Potion');
      void (potion?.sheet as unknown as { render: (options: object) => unknown }).render({ force: true });
    }, name);
    const sheet = page.locator('.application.item', { hasText: 'Hero’s Potion' }).first();
    await sheet.getByRole('button', { name: 'Toggle Controls' }).click();
    await page.getByText('Show State Diagram').click();
    const diagrams = page.locator('[id^="mondarth-visualizer-activity-"]');
    await diagrams
      .getByRole('combobox', { name: 'Activity' })
      .selectOption('Drink (Bonus Action) (Action, change set)');
    await expect(diagrams.getByText(/The item has no activity for this yet/)).toBeVisible();
    await expect(diagrams.getByRole('img', { name: 'Each target' })).toContainText(/\b10\b/);
    await testInfo.attach('potion-diagram', { body: await diagrams.screenshot(), contentType: 'image/png' });
    await diagrams.getByRole('button', { name: 'Close Window' }).click();

    // dnd5e asks which of two activities to use.
    await page.evaluate(async hero => {
      if (!game.ready) throw new Error('Foundry is not ready');
      const potion = game.actors.getName(hero)?.items.getName('Hero’s Potion');
      const copy = {
        type: 'heal',
        name: 'Drink (Action)',
        activation: { type: 'action' },
        healing: { number: 2, denomination: 4, bonus: '2', types: ['healing'] },
      };
      await potion?.update({ 'system.activities.drinkaction00000': copy } as never);
      await (potion?.sheet as unknown as { close: () => Promise<unknown> }).close();
      void (potion as unknown as { use: () => Promise<unknown> }).use();
    }, name);
    const question = page.locator('.activity-choice');
    await expect(question.getByRole('button', { name: 'Drink (Bonus Action)' })).toBeVisible();
    await expect(question.getByRole('button', { name: 'Drink (Action)' })).toBeVisible();
    await testInfo.attach('potion-choice', { body: await question.screenshot(), contentType: 'image/png' });
    await question.getByRole('button', { name: 'Close Window' }).click();

    await page.getByRole('tab', { name: 'Combat Encounters' }).click();
    await page.getByRole('button', { name: 'Show Turns' }).click();
    const turns = page.locator('#mondarth-visualizer-turns');
    // What is used is drawn within the turn.
    const region = turns.locator('details[data-actor]', { hasText: name });
    await drink();
    await expect(turns.getByText('Action: spent', { exact: true })).toBeVisible();
    await expect(turns.getByText('Bonus Action: available', { exact: true })).toBeVisible();
    await region.locator('[data-node$="/apply"]').hover();
    await expect(turns.getByRole('tooltip')).toContainText(
      /expected \d+ · applied 10 · change set: Healing potions heal the most as an Action/,
    );
    await testInfo.attach('potion-explained', { body: await turns.screenshot(), contentType: 'image/png' });
    await expect(region.locator('.mark')).toHaveCount(0);

    // Without the change set, the same is unexpected.
    await page.evaluate(() => game.settings.set('mondarth-visualizer', 'houseRules', []));
    await drink();
    await expect(region.locator('.mark')).toHaveCount(1);
  } finally {
    await page.evaluate(async hero => {
      if (!game.ready) throw new Error('Foundry is not ready');
      await game.settings.set('mondarth-visualizer', 'houseRules', []);
      await game.settings.set('mondarth-visualizer', 'holdTime', 3);
      await Combat.deleteDocuments(game.combats.map(({ id }) => id));
      await Actor.deleteDocuments(game.actors.filter(actor => actor.name === hero).map(({ id }) => id));
    }, name);
  }
});

test('Disengage can end with the first move away from an enemy', async ({ page }, testInfo) => {
  const name = 'Disengage Hero';
  await joinAs(page, USERS.gm);
  await page.evaluate(async hero => {
    if (!game.ready) throw new Error('Foundry is not ready');
    await Combat.deleteDocuments(game.combats.map(({ id }) => id));
    await game.settings.set('mondarth-visualizer', 'scope', 'whole');
    await game.settings.set('mondarth-visualizer', 'hiddenCharts', {});
    await game.settings.set('mondarth-visualizer', 'houseRules', []);
    const create = async (data: object): Promise<string> =>
      ((await Actor.create(data as never)) as { id: string } | undefined)?.id ?? '';
    const system = { attributes: { hp: { value: 20, max: 20 } } };
    const disengage = { type: 'utility', name: 'Disengage', activation: { type: 'action' } };
    const items = [{ name: 'Retreat', type: 'feat', system: { activities: { disengage0000000: disengage } } }];
    const actorId = await create({ name: hero, type: 'character', system, items });
    const foe = await create({ name: `${hero}'s Foe`, type: 'npc', system });
    // The scene is not shown, as drawing it takes long and is not needed.
    const scene = (await Scene.create({
      name: hero,
      width: 1000,
      height: 1000,
      grid: { type: 1, size: 100, distance: 5, units: 'ft' },
      tokens: [
        { name: hero, actorId, actorLink: true, x: 300, y: 300, disposition: 1 },
        { name: 'Foe', actorId: foe, x: 400, y: 300, disposition: -1 },
      ],
    } as never)) as { id: string; tokens: Iterable<{ id: string; name: string }> } | undefined;
    const token = [...(scene?.tokens ?? [])].find(known => known.name === hero);
    const combat = await Combat.create({ active: true });
    await combat?.createEmbeddedDocuments('Combatant', [
      { actorId, tokenId: token?.id ?? '', sceneId: scene?.id ?? '', name: hero, initiative: 10 },
    ] as never);
    await combat?.startCombat();
  }, name);
  /**
   * Move the hero to another column, or undo its last move.
   * @param column - The column
   * @returns When it is done
   */
  const move = (column?: number): Promise<unknown> =>
    page.evaluate(
      async ({ hero, to }) => {
        if (!game.ready) throw new Error('Foundry is not ready');
        const token = game.scenes.getName(hero)?.tokens.getName(hero) as unknown as {
          move: (waypoint: object) => Promise<unknown>;
          movementHistory: { movementId: string }[];
          revertRecordedMovement: (id?: string) => Promise<unknown>;
        };
        const last = token.movementHistory.at(-1)?.movementId;
        await (to === undefined ? token.revertRecordedMovement(last) : token.move({ x: to * 100, y: 300 }));
      },
      { hero: name, to: column },
    );

  try {
    await page.getByRole('tab', { name: 'Combat Encounters' }).click();
    await page.getByRole('button', { name: 'Show Turns' }).click();
    const turns = page.locator('#mondarth-visualizer-turns');
    const state = (id: string): ReturnType<typeof turns.locator> => turns.locator(`[data-node="leaving.${id}"]`);
    await expect(state('provoking')).toHaveAttribute('aria-current', 'step');

    await page.evaluate(async hero => {
      if (!game.ready) throw new Error('Foundry is not ready');
      const retreat = game.actors.getName(hero)?.items.getName('Retreat');
      const { activities } = retreat?.system as unknown as {
        activities: Iterable<{ use: (...options: object[]) => Promise<unknown> }>;
      };
      const [activity] = activities;
      await activity?.use({}, { configure: false }, {});
    }, name);
    await expect(state('disengaged')).toHaveAttribute('aria-current', 'step');
    await move(2);
    await move(1);
    await expect(state('disengaged')).toHaveAttribute('aria-current', 'step');

    // By change set, the move already made ended it. The state says why.
    await turns.getByRole('button', { name: 'Open Editor' }).click();
    const sets = page.locator('#mondarth-visualizer-editor');
    await sets.getByRole('checkbox', { name: 'Disengage ends after the first move away' }).check();
    await sets.getByRole('button', { name: 'Disengage ends after the first move away', exact: true }).click();
    await expect(sets.getByText(/^Turn: “Disengaged” also leads to/)).toBeVisible();
    await testInfo.attach('disengage-set', { body: await sets.screenshot(), contentType: 'image/png' });
    await sets.getByRole('button', { name: 'Close Window' }).click();
    await expect(state('provoking')).toHaveAttribute('aria-current', 'step');

    // The second move was out of reach all along, the first was not.
    await move();
    await expect(state('provoking')).toHaveAttribute('aria-current', 'step');
    await move();
    await expect(state('disengaged')).toHaveAttribute('aria-current', 'step');
    await state('disengaged').hover();
    await expect(turns.getByRole('tooltip')).toContainText(/Change set\s*Disengage ends after the first move away/);
    await testInfo.attach('disengaged', { body: await turns.screenshot(), contentType: 'image/png' });
  } finally {
    await page.evaluate(async hero => {
      if (!game.ready) throw new Error('Foundry is not ready');
      await game.settings.set('mondarth-visualizer', 'houseRules', []);
      await Combat.deleteDocuments(game.combats.map(({ id }) => id));
      await game.scenes.getName(hero)?.delete();
      const made = game.actors.filter(actor => actor.name.startsWith(hero));
      await Actor.deleteDocuments(made.map(({ id }) => id));
    }, name);
  }
});
