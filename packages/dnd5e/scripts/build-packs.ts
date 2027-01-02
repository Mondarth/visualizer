#!/usr/bin/env node

/**
 * Build the module's compendiums from the sets in `src/sets`, with Foundry's own tool.
 *
 * Usage: `node scripts/build-packs.ts [folder]`. Without a folder, they go to `packs`, where `module.json` expects them.
 */

import { compilePack } from '@foundryvtt/foundryvtt-cli';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { PackedSet } from './packs.ts';
import { journalOf, packOf } from './packs.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const SETS = path.join(ROOT, 'src/sets');
const target = path.resolve(process.argv[2] ?? path.join(ROOT, 'packs'));

const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));
const texts = read(path.join(ROOT, 'src/lang/en.json'));
const nameOf = (key: string): string => {
  const name = key.split('.').reduce((at: unknown, part) => (at as Record<string, unknown> | undefined)?.[part], texts);
  if (typeof name !== 'string') throw new Error(`en.json has no ${key}`);
  return name;
};

/**
 * Tell whether building failed because Foundry has the compendium open.
 * @param error - What was thrown
 * @returns Whether that was it
 */
const isLocked = (error: unknown): boolean =>
  error instanceof Error && (('code' in error && error.code === 'LEVEL_LOCKED') || isLocked(error.cause));

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'packs-'));
try {
  const sets = fs.readdirSync(SETS).map(file => read(path.join(SETS, file)) as PackedSet);
  for (const [pack, some] of Map.groupBy(sets, packOf)) {
    const source = path.join(temporary, pack);
    fs.mkdirSync(source);
    for (const set of some)
      fs.writeFileSync(path.join(source, `${set.id}.json`), JSON.stringify(journalOf(set, nameOf)));
    // It opens the compendium first, and only then changes anything. What is no longer there is taken out.
    await compilePack(source, path.join(target, pack));
    console.log(`Built the compendium ${pack}: ${some.map(({ id }) => id).join(', ')}`);
  }
} catch (error) {
  if (!isLocked(error)) throw error;
  console.warn(
    'The compendiums were not built, as Foundry VTT has them open. Those from the last build stay. To build them, return to its setup screen first.',
  );
} finally {
  fs.rmSync(temporary, { recursive: true });
}
