import { expect, test } from 'vitest';

import moduleJSON from '../../module.json' with { type: 'json' };
import { editions5e, houseRules5e } from '@dnd5e/definitions/sets-5e';
import { english } from '@mocks/dnd5e';
import { journalOf, packOf } from '../../scripts/packs';

const journals = [...editions5e, ...houseRules5e].map(set => journalOf(set, english));

test('a set gets a journal with one page, which holds all of it', () => {
  const [two] = houseRules5e;
  if (!two) throw new Error('There is no set');
  const { label, ...system } = two;
  const journal = journalOf(two, english);
  expect(journal).toMatchObject({
    name: english(label),
    pages: [{ name: english(label), type: 'mondarth-visualizer.set' }],
  });
  expect(journal.pages[0]?.system).toEqual(system);
  expect(journal.pages[0]?._key).toBe(`!journal.pages!${journal._id}.${journal.pages[0]?._id ?? ''}`);
});

test('the IDs are in the form that Foundry wants, unlike each other, and the same in every build', () => {
  const ids = journals.flatMap(({ _id, pages }) => [_id, ...pages.map(page => page._id)]);
  expect(ids.filter(id => !/^[a-zA-Z0-9]{16}$/.test(id))).toEqual([]);
  expect(new Set(ids).size).toBe(ids.length);
  // Changing this would cut off every copy from its original.
  expect(journals[0]?._id).toBe('e0f122bce3a2a4ef');
});

test('the manifest has the compendiums that the sets go to', () => {
  const packs = new Set([...editions5e, ...houseRules5e].map(packOf));
  expect(moduleJSON.packs.map(({ name }) => name)).toEqual([...packs]);
  expect(moduleJSON.packs.map(({ path }) => path)).toEqual([...packs].map(name => `packs/${name}`));
});
