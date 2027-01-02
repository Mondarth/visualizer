// DOM matchers (`toBeInTheDocument`, `toHaveTextContent`, …) for every unit test.
import '@testing-library/jest-dom/vitest';

import { vi } from 'vitest';

import { blocks5e } from '@module/dnd5e/blocks';
import { shared } from '@module/api/shared';
import { connect } from '@module/dnd5e/visualizer';
import { replaceBlocks } from '@module/model/blocks';

import { ApplicationV2Mock, DocumentSheetV2Mock } from './mocks/application';

// The module's windows extend Foundry's classes as they are imported, which is before any test can install a mock.
Object.assign(globalThis, {
  foundry: { applications: { api: { ApplicationV2: ApplicationV2Mock, DocumentSheetV2: DocumentSheetV2Mock } } },
  Item: vi.fn(),
});

// What describes 5e is registered as its module is loaded, which most tests do without.
replaceBlocks(blocks5e);
// The same goes for what Visualizer offers to it.
connect(shared);
