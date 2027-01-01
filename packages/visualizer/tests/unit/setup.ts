// DOM matchers (`toBeInTheDocument`, `toHaveTextContent`, …) for every unit test.
import '@testing-library/jest-dom/vitest';

import { vi } from 'vitest';

import { ApplicationV2Mock, DocumentSheetV2Mock } from './mocks/application';

// The module's windows extend Foundry's classes as they are imported, which is before any test can install a mock.
Object.assign(globalThis, {
  foundry: { applications: { api: { ApplicationV2: ApplicationV2Mock, DocumentSheetV2: DocumentSheetV2Mock } } },
  Item: vi.fn(),
});
