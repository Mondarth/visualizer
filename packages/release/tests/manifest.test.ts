import { describe, expect, test } from 'vitest';

import { releaseOf, stampManifest } from '../src/manifest.ts';

describe('the release of a module', () => {
  test.each([
    ['v1.2.3', '1.2.3'],
    ['dnd5e-v0.1.0', '0.1.0'],
    ['v1.0.0-beta.1', '1.0.0-beta.1'],
  ])('%s is version %s', (tag, version) => {
    expect(releaseOf(tag)).toEqual({ version, archive: `module-${tag}.zip` });
  });

  test.each(['1.2.3', 'v1.2', 'latest', 'dnd5e-1.2.3'])('%s is refused', tag => {
    expect(() => releaseOf(tag)).toThrow(`${tag} is not a release's tag`);
  });

  test('is written into the manifest, and nothing else is changed', () => {
    const url = 'https://github.com/Mondarth/visualizer';
    const before = { id: 'mine', url, version: '0.0.0', manifest: 'old', download: 'old' };

    expect(stampManifest(before, 'packages/mine', 'mine-v1.2.3')).toEqual({
      id: 'mine',
      url,
      version: '1.2.3',
      manifest: 'https://raw.githubusercontent.com/Mondarth/visualizer/main/packages/mine/module.json',
      download: `${url}/releases/download/mine-v1.2.3/module-mine-v1.2.3.zip`,
    });
  });
});
