import { expect, test } from '../support/fixtures';
import { joinAs, USERS } from '../support/foundry';

const HERO = 'Compared Hero';
const FOE = 'Compared Foe';

test('damage that ignores a save is marked for the GM, until the marks are hidden', async ({ page }) => {
  await joinAs(page, USERS.gm);
  await page.evaluate(
    async ([hero, foe]) => {
      if (!game.ready) throw new Error('Foundry is not ready');
      // This world is only for tests, so all that earlier runs left behind can go.
      await Combat.deleteDocuments(game.combats.map(({ id }) => id));
      await game.settings.set('mondarth-visualizer', 'outsideRules', {});
      await game.settings.set('mondarth-visualizer', 'scope', 'whole');
      await game.settings.set('mondarth-visualizer', 'markDifferences', true);
      await Actor.deleteDocuments(game.actors.filter(({ name }) => name === hero || name === foe).map(({ id }) => id));
      const blast = {
        name: 'Compared Blast',
        type: 'feat',
        effects: [{ _id: 'comparedfallen00', name: 'Compared Fallen', type: 'base', transfer: false }],
        system: {
          activities: {
            comparedblast000: {
              type: 'save',
              activation: { type: 'action' },
              effects: [{ _id: 'comparedfallen00' }],
              damage: { onSave: 'half', parts: [{ bonus: '20', types: ['fire'] }] },
              save: { ability: ['dex'], dc: { calculation: '', formula: '1' } },
            },
          },
        },
      };
      // `character` and `feat` are types that dnd5e adds.
      await Actor.create({ name: hero, type: 'character' as 'base', items: [blast as never] });
      await Actor.create({
        name: foe,
        type: 'character' as 'base',
        system: { attributes: { hp: { value: 90, max: 90 } } } as never,
      });
    },
    [HERO, FOE] as const,
  );

  await page.getByRole('tab', { name: 'Combat Encounters' }).click();
  await page.getByRole('button', { name: 'Show Turns' }).click();
  const shown = page.locator('#mondarth-visualizer-turns');
  await expect(shown.getByRole('checkbox', { name: 'Mark unexpected results' })).toBeChecked();

  const use = (): Promise<void> =>
    page.evaluate(
      async ([hero, foe]) => {
        interface Activity {
          use: (...args: object[]) => Promise<{ message: { id: string } }>;
          rollDamage: (...args: object[]) => Promise<{ total: number; options: { type: string } }[]>;
        }
        interface Target {
          rollSavingThrow: (...args: object[]) => Promise<unknown>;
          applyDamage: (damages: object[], options: object) => Promise<unknown>;
        }
        if (!game.ready) throw new Error('Foundry is not ready');
        const target = game.actors.getName(foe) as unknown as Target;
        const blast = game.actors.getName(hero)?.items.getName('Compared Blast');
        const [activity] = (blast?.system as unknown as { activities: Iterable<Activity> }).activities;
        const { message } = (await activity?.use({ subsequentActions: false }, { configure: false }, {})) ?? {};
        const card = { data: { system: { origin: message?.id } } };
        // Everybody makes a save against DC 1.
        await target.rollSavingThrow({ ability: 'dex', target: 1 }, { configure: false }, card);
        const rolls = (await activity?.rollDamage({}, { configure: false }, card)) ?? [];
        const originatingMessage = game.messages.contents.at(-1);
        await target.applyDamage(
          rolls.map(({ total, options }) => ({ value: total, type: options.type })),
          { originatingMessage },
        );
        // As dnd5e does from the card, whoever the GM chooses there.
        const [effect] = blast?.effects ?? [];
        await ActiveEffect.create(
          {
            ...effect?.toObject(),
            _stats: { duplicateSource: effect?.uuid },
            system: { origin: { message: `ChatMessage.${message?.id ?? ''}` } },
          } as never,
          { parent: game.actors.getName(foe) as never },
        );
      },
      [HERO, FOE] as const,
    );
  await use();
  const mark = shown.getByRole('region', { name: HERO }).locator('.mark');
  await expect(mark).toHaveCount(1);
  await mark.hover();
  await expect(shown.getByRole('tooltip')).toContainText('expected 10 = 20 fire × ½ · applied 20 · no reason known');
  await expect(shown.getByRole('tooltip')).toContainText('expected no effects · applied Compared Fallen');
  // The list outlasts the diagram, and what is kept outlasts the page.
  const title = `Compared Blast, ${HERO}`;
  await shown.getByRole('region', { name: HERO }).getByRole('button', { name: 'Dismiss' }).click();
  await expect(shown.getByText('Differences (1)')).toBeVisible();
  await shown.getByRole('button', { name: `Copy report: ${title}` }).click();
  await expect(page.getByText('The report was copied.')).toBeVisible();
  await shown.getByRole('button', { name: `Keep: ${title}` }).click();
  await expect(shown.getByText('Differences (1)')).toHaveCount(0);
  await page.reload();
  await page.waitForFunction(() => (game as { ready?: boolean }).ready);
  await page.getByRole('tab', { name: 'Combat Encounters' }).click();
  await page.getByRole('button', { name: 'Show Turns' }).click();
  await shown.getByText('Kept (1)').click();
  await expect(shown.getByText(/expected 10 = 20 fire × ½ · applied 20/)).toBeVisible();
  const download = page.waitForEvent('download');
  await shown.getByRole('button', { name: 'Export kept' }).click();
  expect((await download).suggestedFilename()).toBe('mondarth-visualizer-cases.json');
  await shown.getByRole('button', { name: `Delete: ${title}` }).click();
  await expect(shown.getByText(/^Kept/)).toHaveCount(0);
  await use();
  await expect(mark).toHaveCount(1);
  await shown.getByRole('checkbox', { name: 'Mark unexpected results' }).uncheck();
  await expect(mark).toHaveCount(0);

  await page.evaluate(
    async names => {
      if (!game.ready) throw new Error('Foundry is not ready');
      await game.settings.set('mondarth-visualizer', 'markDifferences', true);
      await Actor.deleteDocuments(game.actors.filter(({ name }) => names.includes(name)).map(({ id }) => id));
    },
    [HERO, FOE],
  );
});
