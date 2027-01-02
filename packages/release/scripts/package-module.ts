#!/usr/bin/env node

/**
 * Prepare the release of a Foundry VTT module: stamp the version into its manifest, build it and zip the package that Foundry VTT
 * installs.
 *
 * Run by semantic-release (see each module's `release.config.js`), from the repository's root, as
 * `node packages/release/scripts/package-module.ts <folder> <tag>`.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import type { Manifest } from '../src/manifest.ts';
import { releaseOf, stampManifest } from '../src/manifest.ts';

/** The repository, which holds the files shared by every package. */
const REPOSITORY = path.resolve(import.meta.dirname, '../../..');

/** Files and directories of the module's package shipped to Foundry VTT, when present. */
const PACKAGE_CONTENTS = ['module.json', 'dist', 'packs', 'CHANGELOG.md'];

/** Files of the repository shipped with them, at the archive's root, when present. */
const REPOSITORY_CONTENTS = ['LICENSE', 'README.md'];

const [folder, tag] = process.argv.slice(2);
if (folder === undefined || tag === undefined) {
  console.error(
    'Usage: node packages/release/scripts/package-module.ts <folder> <tag>   (e.g. packages/dnd5e dnd5e-v1.2.3)',
  );
  process.exit(1);
}

const root = path.join(REPOSITORY, folder);
const manifest = path.join(root, 'module.json');
const releases = path.join(root, 'releases');
const archive = path.join(releases, releaseOf(tag).archive);

const stamped = stampManifest(JSON.parse(fs.readFileSync(manifest, 'utf8')) as Manifest, folder, tag);
fs.writeFileSync(manifest, `${JSON.stringify(stamped, null, 2)}\n`);
// Keeps the committed manifest in the project's formatting, so that the CI format check still passes.
execFileSync('pnpm', ['exec', 'prettier', '--write', manifest], { cwd: REPOSITORY, stdio: 'inherit' });

// From a clean `dist/`, so that nothing stale ends up in the package.
fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });
execFileSync('pnpm', ['build'], { cwd: root, stdio: 'inherit' });

const present = (entries: string[], from: string): string[] =>
  entries.filter(entry => fs.existsSync(path.join(from, entry)));
fs.mkdirSync(releases, { recursive: true });
fs.rmSync(archive, { force: true });
// Type declarations are for developers, not for Foundry VTT.
execFileSync('zip', ['-r', '-D', archive, ...present(PACKAGE_CONTENTS, root), '-x', '*.d.ts'], {
  cwd: root,
  stdio: 'inherit',
});
// Zipped from the repository, so that they too land at the archive's root.
execFileSync('zip', ['-D', archive, ...present(REPOSITORY_CONTENTS, REPOSITORY)], {
  cwd: REPOSITORY,
  stdio: 'inherit',
});
console.log(`Created ${path.relative(REPOSITORY, archive)}`);
