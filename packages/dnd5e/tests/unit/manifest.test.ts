import { expect, test } from 'vitest';

import { english } from '@mocks/dnd5e';
import { LANG, MODULE_ID } from '@dnd5e/lib';

import moduleJSON from '../../module.json';

test('the module goes by the ID of its manifest, and needs Visualizer', () => {
  expect(MODULE_ID).toBe(moduleJSON.id);
  expect(moduleJSON.esmodules).toEqual([`dist/${MODULE_ID}.js`]);
  expect(english(`${LANG}.Title`)).toBe(moduleJSON.title);
  expect(moduleJSON.relationships.requires.map(({ id }) => id)).toEqual(['mondarth-visualizer']);
});
