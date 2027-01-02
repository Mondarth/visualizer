import type { RuleSet } from '@mondarth/visualizer-api';
import { MODULE_ID } from '@module/lib/constants';

/**
 * A change set that is on: the ID of one that comes with a module, or a copy of one on a journal page. The module always has the
 * version that fits it, and play does not change while a page is edited.
 */
export type ChosenSet = string | RuleSet;

/**
 * Find the change sets that a GM turned on. A GM's own always decide before those that come with a module.
 * @returns The sets, the one that decides first
 */
export function chosenSets(): ChosenSet[] {
  const chosen = game.settings.get(MODULE_ID, 'houseRules');
  return [...chosen.filter(one => typeof one !== 'string'), ...chosen.filter(one => typeof one === 'string')];
}

/**
 * Tell which set is meant.
 * @param chosen - A set that is on
 * @returns Its ID. For the copy of a page, that is the page's UUID
 */
export const idOfChosen = (chosen: ChosenSet): string => (typeof chosen === 'string' ? chosen : chosen.id);
