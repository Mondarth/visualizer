/**
 * The repository's release configurations: each package is released on its own, from the commits that change it.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { describe, expect, test } from 'vitest';

import type { Manifest } from '../src/manifest.ts';
import { releaseOf, stampManifest } from '../src/manifest.ts';
import type { Plugin, PluginConfig } from '../src/plugins.ts';

/** The repository's root, which semantic-release runs in. */
const REPOSITORY = path.resolve(import.meta.dirname, '../../..');

/** What the tests read of a release configuration. */
interface ReleaseConfig {
  readonly branches: readonly string[];
  readonly tagFormat: string;
  readonly plugins: readonly (string | readonly [string | Plugin, PluginConfig])[];
}

/**
 * Load a package's release configuration.
 * @param folder - The package's folder
 * @returns The configuration
 */
async function configOf(folder: string): Promise<ReleaseConfig> {
  const file = path.join(REPOSITORY, folder, 'release.config.js');
  return ((await import(file)) as { default: ReleaseConfig }).default;
}

/**
 * The names of a configuration's plugins, as the release's log gives them.
 * @param config - The configuration
 * @returns The names, in order
 */
function pluginNames(config: ReleaseConfig): (string | undefined)[] {
  return config.plugins.map(plugin => {
    if (typeof plugin === 'string') return plugin;
    const [named] = plugin;
    return typeof named === 'string' ? named : named.pluginName;
  });
}

/**
 * The configuration of a plugin, found by the start of its name.
 * @param config - The release configuration
 * @param name - The plugin's module
 * @returns The plugin's configuration
 */
function optionsOf(config: ReleaseConfig, name: string): PluginConfig {
  const index = pluginNames(config).findIndex(found => found?.startsWith(name));
  const plugin = config.plugins[index];
  if (plugin === undefined || typeof plugin === 'string') throw new Error(`No configured ${name}`);
  return plugin[1];
}

/**
 * Whether a tag is one of a release stream's, as semantic-release finds them (lib/branches/get-tags.js).
 * @param tagFormat - The stream's tag format
 * @param tag - The tag
 * @returns `true` if semantic-release would count it as one of the stream's releases
 */
function isTagOf(tagFormat: string, tag: string): boolean {
  const [before = '', after = ''] = tagFormat.split('${version}');
  const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // As semantic-release does: anchored at the start only.
  return new RegExp(`^${escaped(before)}(.+)${escaped(after)}`).test(tag);
}

describe.each([
  // The module was in `src` before the repository became a workspace, and its first release counts that work too.
  { name: 'Visualizer', folder: 'packages/visualizer', prefix: '', on: 'packages/api, packages/visualizer, src' },
  { name: 'Visualizer (D&D 5e)', folder: 'packages/dnd5e', prefix: 'dnd5e-', on: 'packages/api, packages/dnd5e' },
])("$name's releases", async ({ folder, prefix, on }) => {
  const config = await configOf(folder);

  test('are made from main, with tags of their own', () => {
    expect(config.branches).toEqual(['main']);
    expect(config.tagFormat).toBe(`${prefix}v\${version}`);
    const isOwn = (tag: string): boolean => isTagOf(config.tagFormat, tag);
    expect(['v0.9.0', 'dnd5e-v0.1.0'].filter(isOwn)).toEqual([prefix ? 'dnd5e-v0.1.0' : 'v0.9.0']);
  });

  test('count only the commits that change the module', () => {
    expect(pluginNames(config)).toEqual([
      `@semantic-release/commit-analyzer, on ${on}`,
      `@semantic-release/release-notes-generator, on ${on}`,
      '@semantic-release/changelog',
      '@semantic-release/exec',
      '@semantic-release/git',
      // GitHub's latest release is always Visualizer's.
      `@semantic-release/github, on ${on}${prefix && ', as a pre-release'}`,
    ]);
  });

  test('change and commit only files of the module', () => {
    const changelogFile = `${folder}/CHANGELOG.md`;
    expect(optionsOf(config, '@semantic-release/changelog')).toEqual({ changelogFile });
    expect(optionsOf(config, '@semantic-release/git').assets).toEqual([changelogFile, `${folder}/module.json`]);
  });

  test('are packaged by a script the repository has, and attach what it makes', () => {
    const { prepareCmd } = optionsOf(config, '@semantic-release/exec') as { prepareCmd: string };
    const [, script = '', packaged] = /^node (\S+) (\S+) \$\{nextRelease\.gitTag\}$/.exec(prepareCmd) ?? [];
    expect(fs.existsSync(path.join(REPOSITORY, script))).toBe(true);
    expect(packaged).toBe(folder);

    const { assets } = optionsOf(config, '@semantic-release/github') as { assets: { path: string }[] };
    const { archive } = releaseOf(`${prefix}v1.2.3`);
    expect(assets.map(asset => asset.path)).toEqual([
      `${folder}/releases/${archive.replace('1.2.3', '*')}`,
      `${folder}/module.json`,
    ]);
  });

  test('have a manifest as a release writes it', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(REPOSITORY, folder, 'module.json'), 'utf8')) as Manifest;
    expect(stampManifest(manifest, folder, `${prefix}v${manifest.version}`)).toEqual(manifest);
  });
});

/**
 * Load a step of a plugin from semantic-release's own dependencies, as semantic-release does.
 * @param name - The plugin's module
 * @param step - The step
 * @returns The step
 */
async function stepOf<T>(name: string, step: string): Promise<T> {
  const fromSemanticRelease = createRequire(createRequire(import.meta.url).resolve('semantic-release/package.json'));
  const loaded = (await import(fromSemanticRelease.resolve(name))) as Record<string, unknown>;
  return loaded[step] as T;
}

type AnalyzeCommits = (config: PluginConfig, context: object) => Promise<string | null>;
type GenerateNotes = (config: PluginConfig, context: object) => Promise<string>;

const QUIET = { log: () => undefined, error: () => undefined };

describe.each([
  ['Visualizer', 'packages/visualizer'],
  ['Visualizer (D&D 5e)', 'packages/dnd5e'],
])("%s's releases", (_, folder) => {
  test.each([
    ['build(deps): bump a runtime library', 'patch'],
    ['build(deps-dev): bump a development tool', null],
    ['build(repo): change how it is built', null],
    ['fix(module): repair a thing', 'patch'],
    ['feat(module): add a thing', 'minor'],
  ])('are cut for %s: %s', async (message, release) => {
    const config = await configOf(folder);
    const analyzeCommits = await stepOf<AnalyzeCommits>('@semantic-release/commit-analyzer', 'analyzeCommits');

    const type = await analyzeCommits(optionsOf(config, '@semantic-release/commit-analyzer'), {
      cwd: REPOSITORY,
      logger: QUIET,
      commits: [{ hash: 'aaaaaaa1', message }],
    });

    expect(type).toBe(release);
  });

  test("say what a dependency's bump was, and leave the chores out", async () => {
    const config = await configOf(folder);
    const generateNotes = await stepOf<GenerateNotes>('@semantic-release/release-notes-generator', 'generateNotes');

    const notes = await generateNotes(optionsOf(config, '@semantic-release/release-notes-generator'), {
      cwd: REPOSITORY,
      options: { repositoryUrl: 'https://github.com/Mondarth/visualizer.git' },
      logger: QUIET,
      lastRelease: { gitTag: 'v1.0.0', version: '1.0.0' },
      nextRelease: { gitTag: 'v1.0.1', version: '1.0.1' },
      commits: [
        { hash: 'aaaaaaa1', message: 'build(deps): bump a runtime library' },
        { hash: 'aaaaaaa2', message: 'chore(repo): not in the notes' },
      ],
    });

    expect(notes).toContain('### Build System');
    expect(notes).toContain('**deps:** bump a runtime library');
    expect(notes).not.toContain('not in the notes');
  });
});
