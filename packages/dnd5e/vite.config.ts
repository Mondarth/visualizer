import { svelte } from '@sveltejs/vite-plugin-svelte';
import { svelteTesting } from '@testing-library/svelte/vite';
import fs from 'node:fs';
import path from 'node:path';

import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

import moduleJSON from './module.json' with { type: 'json' };

const at = (to: string): string => path.resolve(import.meta.dirname, to);

/**
 * Copy the localization files from `src/lang` into `dist/lang`, where `module.json` expects them.
 * @returns A Vite plugin
 */
function copyLang(): Plugin {
  return {
    name: `${moduleJSON.id}:copy-lang`,
    apply: 'build',
    generateBundle() {
      for (const file of fs.readdirSync(at('src/lang'))) {
        const source = path.join(at('src/lang'), file);
        this.addWatchFile(source);
        this.emitFile({ type: 'asset', fileName: `lang/${file}`, source: fs.readFileSync(source) });
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const isTest = mode === 'test';
  return {
    publicDir: false,
    cacheDir: '.vite-cache',
    resolve: {
      alias: {
        '@dnd5e': at('src/module'),
        // The tests run the module with Visualizer itself. The module's source reaches it only through the API.
        ...(isTest && {
          '@mocks': at('../visualizer/tests/unit/mocks'),
          '@module': at('../visualizer/src/module'),
          '@component': at('../visualizer/src/component'),
        }),
      },
      ...(isTest && { conditions: ['browser', 'import'] }),
    },
    build: {
      outDir: 'dist',
      emptyOutDir: false,
      sourcemap: true,
      minify: false,
      target: ['es2022'],
      lib: { entry: 'src/index.ts', formats: ['es'], fileName: moduleJSON.id },
    },
    plugins: [
      copyLang(),
      ...(isTest ? [svelte({ configFile: at('../visualizer/svelte.config.js') }), svelteTesting()] : []),
    ],
    test: {
      include: [
        'tests/unit/**/*.test.ts',
        // Visualizer's tests that play dnd5e: most of what listens to dnd5e and midi-qol is only tried by these.
        '../visualizer/tests/unit/index.test.ts',
        '../visualizer/tests/unit/module/{apps,events,live}/*.test.ts',
        '../visualizer/tests/unit/module/model/compose.test.ts',
      ],
      environment: 'happy-dom',
      setupFiles: ['../visualizer/tests/unit/setup.ts'],
      restoreMocks: true,
      unstubGlobals: true,
      coverage: {
        provider: 'v8',
        include: ['src/**/*.ts'],
        reportsDirectory: 'coverage',
        reporter: ['text', 'html', 'lcov'],
        // Ratchet these upward as coverage improves; never lower them to make a change pass.
        thresholds: { statements: 95, branches: 90, functions: 100, lines: 95 },
      },
    },
  };
});
