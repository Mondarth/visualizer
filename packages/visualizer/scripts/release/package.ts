#!/usr/bin/env node

/**
 * Prepare a release: stamp the version into the manifest, build the bundle and zip the Foundry package.
 *
 * Run by semantic-release (see `release.config.js`) as `node scripts/release/package.ts <version>`.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** The module's package, `packages/visualizer`. */
const ROOT = path.resolve(import.meta.dirname, '../..');
/** The repository, which holds the files shared by every package. */
const REPOSITORY = path.resolve(ROOT, '../..');
const MANIFEST = path.join(ROOT, 'module.json');
const DIST = path.join(ROOT, 'dist');
const RELEASES = path.join(ROOT, 'releases');

/**
 * Where Foundry finds the latest manifest, so installed copies keep finding updates: the one committed to `main`, which
 * the release commit updates. GitHub's latest release may be another package's. Each release keeps its own manifest too,
 * at `releases/download/v<version>/module.json`.
 */
const STABLE_MANIFEST = 'https://raw.githubusercontent.com/Mondarth/visualizer/main/packages/visualizer/module.json';

/** Files and directories of the module's package shipped in the Foundry package, when present. */
const PACKAGE_CONTENTS = ['module.json', 'dist', 'packs', 'CHANGELOG.md'];

/** Files of the repository shipped in the Foundry package, at its root, when present. */
const REPOSITORY_CONTENTS = ['LICENSE', 'README.md'];

interface Manifest {
  url: string;
  version: string;
  manifest: string;
  download: string;
  [key: string]: unknown;
}

/**
 * Name of the release archive for a version.
 * @param version - The release version, without a leading `v`
 * @returns The archive file name
 */
function archiveName(version: string): string {
  return `module-v${version}.zip`;
}

/**
 * Write the release version and its versioned download link into `module.json`.
 * @param version - The release version, without a leading `v`
 */
function stampManifest(version: string): void {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) as Manifest;

  manifest.version = version;
  manifest.manifest = STABLE_MANIFEST;
  manifest.download = `${manifest.url}/releases/download/v${version}/${archiveName(version)}`;

  fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  // Keep the committed manifest in the project's formatting so the CI format check still passes.
  execFileSync('pnpm', ['exec', 'prettier', '--write', MANIFEST], { cwd: ROOT, stdio: 'inherit' });
}

/**
 * Build the bundle from a clean `dist/` so nothing stale ends up in the package.
 */
function build(): void {
  fs.rmSync(DIST, { recursive: true, force: true });
  execFileSync('pnpm', ['build'], { cwd: ROOT, stdio: 'inherit' });
}

/**
 * Zip the package contents into `releases/module-v<version>.zip`, with `module.json` and the repository's licence
 * and readme at the archive root.
 * @param version - The release version, without a leading `v`
 * @returns The path of the created archive
 */
function createArchive(version: string): string {
  const archive = path.join(RELEASES, archiveName(version));
  const contents = PACKAGE_CONTENTS.filter(entry => fs.existsSync(path.join(ROOT, entry)));
  const shared = REPOSITORY_CONTENTS.filter(entry => fs.existsSync(path.join(REPOSITORY, entry)));

  fs.mkdirSync(RELEASES, { recursive: true });
  fs.rmSync(archive, { force: true });
  // Type declarations are for developers consuming the API, not for the Foundry runtime.
  execFileSync('zip', ['-r', '-D', archive, ...contents, '-x', '*.d.ts'], { cwd: ROOT, stdio: 'inherit' });
  // Zipped from the repository, so they too land at the archive root.
  execFileSync('zip', ['-D', archive, ...shared], { cwd: REPOSITORY, stdio: 'inherit' });

  return archive;
}

const releaseVersion = process.argv[2];
if (!releaseVersion || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(releaseVersion)) {
  console.error('Usage: node scripts/release/package.ts <version>   (e.g. 1.2.3)');
  process.exit(1);
}

stampManifest(releaseVersion);
build();
console.log(`Created ${path.relative(ROOT, createArchive(releaseVersion))}`);
