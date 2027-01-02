import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

import { english } from '@mocks/dnd5e';

const PACKAGES = path.resolve(import.meta.dirname, '../../..');

test.each(['api', 'dnd5e', 'visualizer'])('no text that the source of %s names in full is missing', name => {
  const source = path.join(PACKAGES, name, 'src');
  const own = name === 'dnd5e' ? 'MONDARTH-VISUALIZER-DND5E' : 'MONDARTH-VISUALIZER';
  const keys = fs
    .readdirSync(source, { recursive: true, encoding: 'utf8' })
    .filter(file => /\.(ts|svelte)$/.test(file))
    .map(file => fs.readFileSync(path.join(source, file), 'utf8'))
    .flatMap(text => [
      ...[...text.matchAll(/\$\{LANG\}\.([\w.-]+)`/g)].map(([, key = '']) => `${own}.${key}`),
      ...[...text.matchAll(/'(MONDARTH-VISUALIZER[\w.-]+\.[\w.-]+)'/g)].map(([, key = '']) => key),
    ])
    // Part of a key, for another part to follow.
    .filter(key => key !== 'MONDARTH-VISUALIZER-DND5E.Turn' && !/\.(Compare|Formula|Differences)$/.test(key));
  expect(keys.filter(key => english(key) === key)).toEqual([]);
});
