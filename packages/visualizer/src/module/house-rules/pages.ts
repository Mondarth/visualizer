import type { RuleSet } from '@mondarth/visualizer-api';
import type { SetOnPage } from '@module/set-page/data';
import { SET_PAGE } from '@module/set-page/data';

/** A change set on a page of the world's journals. */
export interface PageSet {
  /** The set as the page has it now. Its ID is the page's UUID, as copies of a page have the same ID in them. */
  set: RuleSet;
  /** What the journal is called. */
  journal: string;
}

/**
 * Find the change sets for this game system on the pages of the world's journals. What describes a game system is not one.
 * @returns The sets, by name
 */
export function setsOnPages(): PageSet[] {
  const found = game.journal?.contents.flatMap(journal =>
    journal.pages.contents.flatMap((page): PageSet[] => {
      if (page.type !== SET_PAGE) return [];
      const { hint, kind, system, source, changes } = page.system as unknown as SetOnPage;
      if (kind === 'system' || system !== game.system.id) return [];
      // Always in this order, as it is compared with what was applied.
      return [{ set: { id: page.uuid, label: page.name, hint, kind, system, source, changes }, journal: journal.name }];
    }),
  );
  return (found ?? []).sort((one, other) => one.set.label.localeCompare(other.set.label));
}
