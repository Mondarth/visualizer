import { describe, expect, test } from 'vitest';

import type { DescribedFinding, Finding as AnyFinding } from '@module/api/comparison';
import type { ConcentrationFinding } from '@module/dnd5e/compare/concentration';
import type { DamageFinding, EffectsFinding, Finding, OutcomeFinding } from '@module/dnd5e/compare/compare';
import type { Mark } from '@module/compare/marks';
import { marksOf } from '@module/compare/marks';
import { describeFinding } from '@module/dnd5e/compare/describe';
import type { MachineDefinition } from '@module/model/definition';
import { english } from '../../../mocks/dnd5e';

const chart = (id: string, ...nodes: string[]): MachineDefinition => ({
  id,
  label: id,
  kind: 'activity',
  ruleset: '2024',
  roles: ['source', 'target'],
  provenance: { origin: 'dnd5e', ref: id },
  nodes: nodes.map(node => ({ id: node, type: 'state', label: node })),
  transitions: [],
});
const MACHINES = [chart('fireball', 'use'), chart('fireball.target', 'resisting', 'saved.apply')];
const words = { text: english, nameOf: (uuid: string) => uuid.slice(6), typeOf: (type: string) => type };
const describe5e = (finding: AnyFinding): DescribedFinding => describeFinding(finding as Finding, words);
const damage = (more: Partial<DamageFinding> = {}): DamageFinding => ({
  target: 'Actor.Bear',
  step: 'damage',
  nodes: ['saved.apply', 'resisting'],
  expected: 14,
  actual: 28,
  parts: [{ amount: 28, type: 'fire', properties: [], traits: [] }],
  share: 0.5,
  result: 'differs',
  reasons: [],
  ...more,
});
const save = (more: Partial<OutcomeFinding> = {}): OutcomeFinding => ({
  target: 'Actor.Bear',
  step: 'save',
  nodes: ['resisting'],
  expected: true,
  actual: false,
  total: 17,
  against: 15,
  result: 'differs',
  reasons: [],
  ...more,
});
const at = (findings: Parameters<typeof marksOf>[0], node: string): Mark | undefined =>
  marksOf(findings, MACHINES, describe5e).get(`nested/fireball.target/${node}`);
const said = (finding: DamageFinding | OutcomeFinding): string | undefined =>
  [...marksOf([finding], MACHINES, describe5e).values()][0]?.lines[0]?.value;

describe('the marks in a chart', () => {
  test('count who differs, and list everybody', () => {
    const goblin = damage({ target: 'Actor.Goblin', actual: 14, result: 'expected' });
    expect(at([damage(), goblin], 'saved.apply')).toEqual({
      differs: 1,
      lines: [
        { label: 'Bear, damage', value: 'expected 14 = 28 fire × ½ · applied 28 · no reason known' },
        { label: 'Goblin, damage', value: 'expected 14 = 28 fire × ½ · applied 14' },
      ],
    });
  });

  test('are at the first state that the chart has, if it has any', () => {
    expect(at([damage({ nodes: ['failed.apply', 'resisting'] })], 'resisting')?.differs).toBe(1);
    expect(marksOf([damage({ nodes: ['apply'] })], MACHINES, describe5e).size).toBe(0);
    expect(marksOf([damage()], [], describe5e).size).toBe(0);
  });

  test('say how the damage was worked out', () => {
    const parts = [
      { amount: 7, type: 'fire', properties: [], traits: ['resistance' as const, 'modifier' as const] },
      { amount: 4, properties: [], traits: [] },
    ];
    expect(said(damage({ parts, share: 1 }))).toContain('= 7 fire (resistant, changed by a modifier) + 4 ·');
    expect(said(damage({ parts }))).toContain('= (7 fire (resistant, changed by a modifier) + 4) × ½ ·');
    expect(said(damage({ expected: 0, share: 0, reasons: ['evasion'] }))).toBe(
      'expected 0 = 28 fire × 0 (Evasion) · applied 28 · no reason known',
    );
    expect(said(damage({ expected: 28, actual: 9, share: 1, result: 'unknown', reasons: ['apart'] }))).toBe(
      'expected 28 · applied 9 · cannot be told for certain · some of the damage has a condition of its own',
    );
    expect(said(damage({ share: 0.75 }))).toContain('× 0.75');
  });

  test('say what was rolled against what', () => {
    expect(said(save())).toBe('expected a success (17 against DC 15) · actually a failure · no reason known');
    expect(said(save({ actual: true, otherDc: 13 }))).toContain('actually a success · rolled against DC 13');
    const { expected, total, ...unknown } = save({ step: 'hit', result: 'unknown' });
    expect(expected).toBe(true);
    expect(said(unknown)).toBe('actually a miss · cannot be told for certain');
    expect(said({ ...unknown, ...(total !== undefined && { total }) })).toContain('actually a miss (17 against AC 15)');
  });
});

test('names the effects of both sides', () => {
  const effects = (more: Partial<EffectsFinding>): string | undefined => {
    const finding: EffectsFinding = {
      target: 'Actor.Bear',
      step: 'effects',
      nodes: ['saved.apply'],
      expected: [],
      actual: ['Prone', 'Slowed'],
      result: 'differs',
      reasons: [],
      ...more,
    };
    const [mark] = marksOf([finding], MACHINES, describe5e).values();
    const [line] = mark?.lines ?? [];
    return line && `${line.label}: ${line.value}`;
  };
  expect(effects({})).toBe('Bear, effects: expected no effects · applied Prone, Slowed · no reason known');
  expect(effects({ expected: ['Prone'], actual: [], result: 'unknown', reasons: ['choice'] })).toMatch(
    /expected Prone · applied no effects · cannot be told .* a condition, a choice or a macro/,
  );
});

describe('Concentration', () => {
  const found = {
    target: 'Actor.Merric',
    chart: 'concentration',
    nodes: ['tested'],
    result: 'differs',
    reasons: [],
  } as const;
  const asked = {
    ...found,
    reasons: [],
    nodes: ['tested'],
    step: 'asked',
    ruleset: '2024',
    amount: 24,
    expected: 12,
  } as const;
  const say = (finding: object): string | undefined => {
    const machines = [...MACHINES, { ...chart('concentration-2024', 'tested'), single: true as const }];
    const [mark] = marksOf([finding as ConcentrationFinding], machines, describe5e).values();
    return mark?.lines.map(({ label, value }) => `${label}: ${value}`).join();
  };

  test.each([
    [
      { ...asked, actual: 10 },
      'expected a save against DC 12 = half of 24 (the damage taken), rounded down, at least 10, at most 30 · actually a save against DC 10 · no reason known',
    ],
    [
      { ...asked, result: 'explained', reasons: ['waived'] },
      'expected a save against DC 12 = half of 24 (the damage taken), rounded down, at least 10, at most 30 · actually no save asked for · the save was left out on purpose, such as by a setting',
    ],
    [
      { ...asked, ruleset: '2014', actual: 10 },
      'expected a save against DC 12 = half of 24 (the damage taken), rounded down, at least 10 · actually a save against DC 10 · no reason known',
    ],
    // Kept before the rules were noted.
    [
      { ...asked, ruleset: undefined, actual: 10 },
      'expected a save against DC 12 after 24 damage · actually a save against DC 10 · no reason known',
    ],
    [
      { ...found, step: 'ended', because: 'failed', actual: false },
      'expected its end after a failed save · actually it goes on · no reason known',
    ],
    [
      { ...found, step: 'ended', because: 'dropped', actual: true, result: 'expected' },
      'expected its end at 0 Hit Points · actually it ended',
    ],
    [
      { ...found, step: 'cleared', actual: [{ target: 'Actor.Bear', name: 'Bless' }] },
      'expected its effects to end with it · actually still Bless on Bear · no reason known',
    ],
    [
      { ...found, step: 'cleared', actual: [], result: 'expected' },
      'expected its effects to end with it · actually nothing left',
    ],
  ])('is put into words, at its own chart', (finding, sentence) => {
    expect(say(finding)).toBe(`Merric, Concentration: ${sentence}`);
  });
});

test('name the change set that explains healing', () => {
  const healing = damage({
    step: 'healing',
    expected: 7,
    actual: 10,
    share: 1,
    parts: [{ amount: 7, type: 'healing', properties: [], traits: [] }],
    result: 'explained',
    reasons: ['houseRule'],
    house: { set: 'Potions', formula: '@healing.most', cost: 'action', paid: true },
  });
  expect(at([healing], 'saved.apply')?.lines).toEqual([
    { label: 'Bear, healing', value: 'expected 7 · applied 10 · change set: Potions' },
  ]);
  expect(said({ ...healing, result: 'unknown', reasons: ['houseRuleUnpaid'] })).toBe(
    'expected 7 · applied 10 · cannot be told for certain · fits the change set “Potions” if it was used with: Action',
  );
});
