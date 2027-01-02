import { chartUnder } from '@mondarth/visualizer-api';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';

import { needs5e } from '@dnd5e/definitions/needs-5e';
import { blocks5e, editions5e, houseRules5e } from '@dnd5e/definitions/sets-5e';
import { createTurnReader } from '@dnd5e/turns';
import { putInForce } from '@module/model/blocks';
import { english } from '@mocks/dnd5e';

const ALL = [...editions5e, ...houseRules5e];

afterEach(() => {
  putInForce(blocks5e);
});

test('every set is used', () => {
  const files = fs.readdirSync(path.resolve(import.meta.dirname, '../../../src/sets'));
  expect(files).toHaveLength(ALL.length);
});

test.each(ALL)('the set $id has a name for everything', ({ label, hint, changes }) => {
  const keys = JSON.stringify([label, hint, changes]).match(/MONDARTH-VISUALIZER[\w.-]+/g) ?? [];
  expect(keys.filter(key => english(key) === key)).toEqual([]);
});

test('the editions have all that the code relies on', () => {
  expect(putInForce(blocks5e, [], needs5e).unfit).toEqual([]);
});

test.each(houseRules5e)('the example $id fits the game system, and what it changes is as it says', set => {
  expect(putInForce(blocks5e, [set], needs5e)).toEqual({ sets: [set], unfit: [] });
  for (const { block, table, id, was, do: how, chart } of set.changes) {
    if (block === 'charts') {
      const machine = createTurnReader().charts.find(known => known.id === chart) ?? expect.fail();
      expect(chartUnder(machine, [set]).transitions).toHaveLength(machine.transitions.length + 1);
      continue;
    }
    const before = editions5e[0]?.changes.find(entry => entry.table === table && entry.id === id)?.value;
    if (how === 'add') expect(before).toBeUndefined();
    else expect(before).toMatchObject(was ?? {});
  }
});
