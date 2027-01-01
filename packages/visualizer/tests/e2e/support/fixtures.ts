import type { BrowserContext } from '@playwright/test';
import { test as base, expect } from '@playwright/test';

/**
 * Console errors that are known and accepted. Keep this list short and explain every entry: Foundry modules commonly
 * look fine while throwing silently, so anything not listed here fails the test.
 */
const ALLOWED_CONSOLE_ERRORS: RegExp[] = [];

/** Set by the projects of `playwright.config.ts`. */
export interface CanvasOption {
  /** Whether Foundry draws its canvas. Only tests in `specs/canvas` have it do so. */
  canvas: boolean;
}

/**
 * Turn on Foundry's "Disable Game Canvas" client setting, kept in local storage, before any page loads. Without a GPU the
 * browsers draw the canvas in software, which keeps most CPU cores busy and slows every test.
 * @param context - The browser context to turn it on in
 */
export async function disableCanvas(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    localStorage.setItem('core.noCanvas', 'true');
  });
}

export const test = base.extend<CanvasOption & { failOnBrowserErrors: undefined }>({
  canvas: [false, { option: true }],

  context: async ({ context, canvas }, use) => {
    if (!canvas) await disableCanvas(context);
    await use(context);
  },

  failOnBrowserErrors: [
    async ({ page }, use) => {
      const problems: string[] = [];

      page.on('console', message => {
        if (message.type() !== 'error') return;
        const text = message.text();
        if (!ALLOWED_CONSOLE_ERRORS.some(allowed => allowed.test(text))) problems.push(`console.error: ${text}`);
      });
      page.on('pageerror', error => {
        problems.push(`uncaught: ${error.message}`);
      });

      await use(undefined);

      expect(problems, 'unexpected errors in the browser').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
