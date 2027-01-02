/**
 * semantic-release configuration for the module that describes dnd5e, run from the repository's root by the release workflow
 * (`pnpm run release:dnd5e`), after Visualizer's release.
 *
 * Versions follow SemVer from the Conventional Commits history, as Visualizer's do. Only the commits that change the module, or the
 * workspace packages it is built from, count towards its releases (see docs/developers/workflow.md).
 *
 * Each release is a GitHub pre-release, so that the latest release stays Visualizer's. Foundry VTT does not go by that.
 */
import path from 'node:path';

import { asPrerelease, NOTE_TYPES, onlyCommitsTo, packageFolders, RELEASE_RULES } from '@mondarth/visualizer-release';

/** The folders whose commits make up the module's releases. */
const FOLDERS = packageFolders(path.resolve(import.meta.dirname, '../..'), 'packages/dnd5e');

export default {
  branches: ['main'],
  tagFormat: 'dnd5e-v${version}',
  plugins: [
    await onlyCommitsTo(FOLDERS, [
      '@semantic-release/commit-analyzer',
      { preset: 'conventionalcommits', releaseRules: RELEASE_RULES },
    ]),
    await onlyCommitsTo(FOLDERS, [
      '@semantic-release/release-notes-generator',
      { preset: 'conventionalcommits', presetConfig: { types: NOTE_TYPES } },
    ]),
    ['@semantic-release/changelog', { changelogFile: 'packages/dnd5e/CHANGELOG.md' }],
    // Stamps the version into module.json, builds, and zips packages/dnd5e/releases/module-dnd5e-v<version>.zip.
    // Afterwards, hands the version to the later jobs of the release workflow.
    [
      '@semantic-release/exec',
      {
        prepareCmd: 'node packages/release/scripts/package-module.ts packages/dnd5e ${nextRelease.gitTag}',
        successCmd: 'echo "version=${nextRelease.version}" >> "$GITHUB_OUTPUT"',
      },
    ],
    // Committing module.json to main updates the stable manifest URL Foundry finds updates at.
    [
      '@semantic-release/git',
      {
        assets: ['packages/dnd5e/CHANGELOG.md', 'packages/dnd5e/module.json'],
        message: 'chore(release): dnd5e ${nextRelease.version} [skip ci]\n\n${nextRelease.notes}',
      },
    ],
    // module.json is attached so that each release has a manifest of its own, for installing that version. Foundry
    // finds updates from the copy committed to main (see packages/release/scripts/package-module.ts).
    await asPrerelease(
      await onlyCommitsTo(FOLDERS, [
        '@semantic-release/github',
        {
          assets: [
            { path: 'packages/dnd5e/releases/module-dnd5e-v*.zip', label: 'Foundry VTT module package' },
            { path: 'packages/dnd5e/module.json', label: 'Foundry VTT manifest' },
          ],
          releaseNameTemplate: 'Mondarth Visualizer (D&D 5e) <%= nextRelease.version %>',
          failTitle: 'The automated release of Visualizer (D&D 5e) is failing',
        },
      ]),
    ),
  ],
};
