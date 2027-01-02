import { flushSync } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import type { Comparison, Finding } from '@module/api/comparison';
import { Comparisons } from '@module/compare/comparisons';
import type { Observation } from '@module/model/runtime';
import { english } from '../../mocks/dnd5e';
import { installFoundryMocks } from '../../mocks/foundry';
import { countReads } from '../../mocks/count-reads.svelte';
import { createComparison } from '../../mocks/three-actions';

const MISSED: Finding = { target: 'Actor.ogre', nodes: ['struck'], result: 'differs' };
const WORDS = { text: english, nameOf: (uuid: string) => uuid.slice(6) };
const OBSERVATION: Observation = {
  event: 'strike.landed',
  subject: 'Actor.ogre',
  targets: [],
  certainty: 'recorded',
  provenance: { origin: 'foundry', ref: 'createChatMessage' },
  data: {},
};

describe('what a game system compares', () => {
  let comparison: Comparison | undefined;
  let comparisons: Comparisons;

  beforeEach(() => {
    installFoundryMocks();
    comparison = createComparison([MISSED]);
    comparisons = new Comparisons(() => comparison);
  });

  test('is passed on to a GM', () => {
    const hear = vi.spyOn(comparison as Comparison, 'hear');
    comparisons.hear(OBSERVATION);
    expect(hear).toHaveBeenCalledExactlyOnceWith(OBSERVATION);
    expect(comparisons.active).toBe(true);
    expect(comparisons.modules).toEqual(['my-automation']);
    expect(comparisons.of('card')).toEqual([MISSED]);
    expect(comparisons.differing()).toHaveLength(1);
    expect(comparisons.describe(MISSED, WORDS)).toEqual({ label: 'ogre', value: 'the strike should have missed' });
    expect(comparisons.actorsIn(MISSED)).toEqual(['Actor.ogre']);
  });

  test('is not for players, and nothing is gathered on their clients', () => {
    Object.assign(game, { user: { isGM: false } });
    const hear = vi.spyOn(comparison as Comparison, 'hear');
    comparisons.hear(OBSERVATION);
    expect(hear).not.toHaveBeenCalled();
    expect(comparisons.active).toBe(false);
    expect(comparisons.of('card')).toEqual([]);
    expect(comparisons.differing()).toEqual([]);
  });

  test('can be missing', () => {
    comparison = undefined;
    comparisons.hear(OBSERVATION);
    expect(comparisons.active).toBe(false);
    expect(comparisons.modules).toEqual([]);
    expect(comparisons.of('card')).toEqual([]);
    expect(comparisons.differing()).toEqual([]);
    expect(comparisons.describe(MISSED, WORDS)).toEqual({ label: 'ogre', value: 'differs' });
    expect(comparisons.actorsIn(MISSED)).toEqual(['Actor.ogre']);
  });

  test('is read again when it changes, and only as long as it is the one that is loaded', async () => {
    const former = comparison as Comparison;
    const { reads, stop } = countReads(() => comparisons.of('card'));
    flushSync();
    expect(reads()).toBe(1);
    former.hear(OBSERVATION);
    flushSync();
    expect(reads()).toBe(2);

    comparison = createComparison([]);
    expect(comparisons.of('card')).toEqual([]);
    former.hear(OBSERVATION);
    flushSync();
    expect(reads()).toBe(2);
    comparison.hear(OBSERVATION);
    flushSync();
    expect(reads()).toBe(3);
    stop();
    await Promise.resolve();
  });
});
