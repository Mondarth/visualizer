/**
 * The repository's release configurations: each package is released on its own, from the commits that change it.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { describe, expect, test } from 'vitest';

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

/** The module was in `src` before the repository became a workspace, and its first release counts that work too. */
const ON_VISUALIZER = 'on packages/api, packages/visualizer, src';

describe("Visualizer's releases", async () => {
  const config = await configOf('packages/visualizer');

  test('are made from main, and tagged v<version>', () => {
    expect(config.branches).toEqual(['main']);
    expect(config.tagFormat).toBe('v${version}');
  });

  test("are tagged as its manifests' download links have it", () => {
    const packaging = fs.readFileSync(path.join(REPOSITORY, 'packages/visualizer/scripts/release/package.ts'), 'utf8');

    expect(packaging).toContain('/releases/download/v${version}/');
  });

  test('count only the commits that change the module', () => {
    expect(pluginNames(config)).toEqual([
      `@semantic-release/commit-analyzer, ${ON_VISUALIZER}`,
      `@semantic-release/release-notes-generator, ${ON_VISUALIZER}`,
      '@semantic-release/changelog',
      '@semantic-release/exec',
      '@semantic-release/git',
      `@semantic-release/github, ${ON_VISUALIZER}`,
    ]);
  });

  test("never take another package's tags", () => {
    expect(isTagOf(config.tagFormat, 'v0.9.0')).toBe(true);
    expect(isTagOf(config.tagFormat, 'dnd5e-v0.1.0')).toBe(false);
  });

  test('change and commit only files of the module', () => {
    expect(optionsOf(config, '@semantic-release/changelog')).toEqual({
      changelogFile: 'packages/visualizer/CHANGELOG.md',
    });
    expect(optionsOf(config, '@semantic-release/git').assets).toEqual([
      'packages/visualizer/CHANGELOG.md',
      'packages/visualizer/module.json',
    ]);
  });

  test('are packaged by a script the repository has', () => {
    const { prepareCmd } = optionsOf(config, '@semantic-release/exec') as { prepareCmd: string };
    const script = /^node (\S+) /.exec(prepareCmd)?.[1] ?? '';

    expect(fs.existsSync(path.join(REPOSITORY, script))).toBe(true);
  });

  test('offer updates from the manifest on main, whichever package was released last', () => {
    const { manifest } = JSON.parse(
      fs.readFileSync(path.join(REPOSITORY, 'packages/visualizer/module.json'), 'utf8'),
    ) as {
      manifest: string;
    };

    expect(manifest).toBe('https://raw.githubusercontent.com/Mondarth/visualizer/main/packages/visualizer/module.json');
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

describe.each([['Visualizer', 'packages/visualizer']])("%s's releases", (_, folder) => {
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
