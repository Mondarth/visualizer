import { defineConfig, devices } from '@playwright/test';

import type { CanvasOption } from './support/fixtures';

const SETUP = /.*\.setup\.ts/;

/**
 * Tests that need Foundry's canvas. Without a GPU it is drawn in software, which is very slow, so they are kept apart, in
 * projects of their own. Everything else runs with the canvas turned off.
 */
const CANVAS = /specs\/canvas\/.*\.spec\.ts/;

/**
 * Foundry VTT logs a console error, which fails the test, in a window smaller than 1024x768; the desktop device
 * presets are 1280x720.
 */
const VIEWPORT = { width: 1280, height: 800 };

const BROWSERS = {
  chromium: devices['Desktop Chrome'],
  firefox: devices['Desktop Firefox'],
  webkit: devices['Desktop Safari'],
};

/**
 * Whether a browser can run without a window. Foundry needs WebGL as early as its login page, even with the canvas turned
 * off, and headless Firefox has none. In a window it renders WebGL in software. That needs a display:
 * `pnpm test:e2e:xvfb` provides a virtual one.
 * @param browser - The browser's name
 * @returns Whether it can
 */
const isHeadless = (browser: string): boolean => browser !== 'firefox';

/**
 * End-to-end tests against a real Foundry VTT server (see `compose.yaml`). They are meant to run in CI: one browser
 * project per runner, each with its own freshly started server.
 */
export default defineConfig<CanvasOption>({
  testDir: '.',
  outputDir: './test-results',
  // A Foundry user can only be logged in once, so tests must not run side by side.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI
    ? [
        ['github'],
        ['html', { outputFolder: './playwright-report', open: 'never' }],
        ['json', { outputFile: './test-results/results.json' }],
      ]
    : [['list'], ['html', { outputFolder: './playwright-report', open: 'never' }]],
  use: {
    baseURL: process.env.FOUNDRY_URL ?? 'http://localhost:30001',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Recording costs time on every test, failing or not; locally, the trace and screenshot of a failure are enough.
    video: process.env.CI ? 'retain-on-failure' : 'off',
  },
  projects: [
    // Accepts the licence agreement, creates and launches the test world and enables the modules.
    { name: 'setup', testMatch: SETUP, use: { ...devices['Desktop Chrome'], viewport: VIEWPORT } },
    ...Object.entries(BROWSERS).flatMap(([name, device]) => [
      {
        name,
        testIgnore: [SETUP, CANVAS],
        dependencies: ['setup'],
        use: { ...device, viewport: VIEWPORT, headless: isHeadless(name) },
      },
      {
        name: `${name}-canvas`,
        testMatch: CANVAS,
        dependencies: ['setup'],
        use: { ...device, viewport: VIEWPORT, canvas: true, headless: isHeadless(name) },
      },
    ]),
  ],
});
