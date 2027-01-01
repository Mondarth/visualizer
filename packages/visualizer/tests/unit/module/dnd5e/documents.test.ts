import { expect, test } from 'vitest';

import { documents5e } from '@module/dnd5e/documents';
import { english } from '../../mocks/dnd5e';
import { createActor } from '../../mocks/live';

test('reads the Armor Class of a target from the target, and says whose it is', () => {
  const armored = (value: number): never => createActor({ system: { attributes: { ac: { value } } } }) as never;
  const read = (role: 'source' | 'target'): object[] =>
    documents5e.readFact(
      { about: 'value', path: 'system.attributes.ac.value', role },
      {
        actor: armored(18),
        state: {} as never,
        targets: [{ name: 'Black Bear', actor: armored(11) }],
        text: english,
      },
    );
  expect(read('source')).toEqual([{ label: 'Armor Class', value: '18' }]);
  expect(read('target')).toEqual([{ label: 'Black Bear: Armor Class', value: '11' }]);
});
