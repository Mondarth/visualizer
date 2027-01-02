import type { Localize } from '@mondarth/visualizer-api';
import { currentSystem, currentVocabulary } from '@module/api/systems';
import { rulesOf } from '@module/model/rules';
import { vocabularyOf } from '@module/model/vocabulary';
import type { Known } from './describe';

/**
 * Find what changes are put into words with in this world: the game system without homebrew, which says what there would be otherwise.
 * @param text - Localizes
 * @returns What is known of it. Little, if no module describes the game system
 */
export function knownNow(text: Localize): Known {
  const edition = currentVocabulary()?.id;
  return {
    terms: vocabularyOf(edition, 'expected'),
    rules: rulesOf(edition ?? '', 'expected'),
    charts: currentSystem()?.turns.charts ?? [],
    text,
  };
}
