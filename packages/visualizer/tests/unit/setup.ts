// DOM matchers (`toBeInTheDocument`, `toHaveTextContent`, …) for every unit test.
import '@testing-library/jest-dom/vitest';

import { vi } from 'vitest';

import { blocks5e } from '@dnd5e/definitions/sets-5e';
import { shared } from '@module/api/shared';
import { connect } from '@dnd5e/visualizer';
import { putInForce } from '@module/model/blocks';

import { ApplicationV2Mock, DocumentSheetV2Mock, JournalEntryPageSheetMock } from './mocks/application';

// The module's windows extend Foundry's classes as they are imported, which is before any test can install a mock.
Object.assign(globalThis, {
  foundry: {
    abstract: { TypeDataModel: vi.fn() },
    applications: {
      api: { ApplicationV2: ApplicationV2Mock, DocumentSheetV2: DocumentSheetV2Mock },
      apps: { DocumentSheetConfig: { registerSheet: vi.fn() } },
      sheets: { journal: { JournalEntryPageSheet: JournalEntryPageSheetMock } },
    },
  },
  Item: vi.fn(),
  JournalEntryPage: vi.fn(),
});

// What describes 5e is registered as its module is loaded, which most tests do without.
putInForce(blocks5e);
// The same goes for what Visualizer offers to it.
connect(shared);
