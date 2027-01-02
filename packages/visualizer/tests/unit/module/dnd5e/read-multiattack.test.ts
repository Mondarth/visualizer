import { describe, expect, test } from 'vitest';

import type { NamedItem } from '@module/dnd5e/read-multiattack';
import { multiattackOf, readMultiattack } from '@module/dnd5e/read-multiattack';
import { UNKNOWN_MULTIATTACK } from '@module/dnd5e/multiattack';
import { createActor } from '../../mocks/live';

const ITEMS: NamedItem[] = [
  'Multiattack',
  'Bite',
  'Claw',
  'Rend',
  'Tail',
  'Fire Breath (Recharge 5–6)',
  'Spellcasting',
  'Dominate Mind (2/Day)',
].map(name => ({ id: name.split(' ')[0] ?? '', name }));
const acid = { id: 'acid', name: 'Acid Arrow', cachedFor: '.Item.Spellcasting.Activity.cast' };
const web = { id: 'web', name: 'Web', cachedFor: '.Item.Spellcasting.Activity.web' };

/**
 * Read a description, and write what it allows in short.
 * @param text - The description
 * @param more - Items besides the usual
 * @returns Each routine, such as `2 Rend ~1 Tail`
 */
const read = (text: string, more: NamedItem[] = []): string[] =>
  readMultiattack(text, [...ITEMS, ...more]).routines.map(({ pools, replacements }) =>
    [
      pools
        .map(({ count, items, optional }) => {
          const names = items?.map(({ ids }) => ids.join('/')).join('|') ?? 'any';
          return `${count ?? '?'} ${names}${optional ? '?' : ''}`;
        })
        .join(' + '),
      ...replacements.map(({ items, cost, times, pools: from }) => {
        const names = items.map(({ ids }) => ids.join('/')).join('|');
        return `~${cost} ${names}${times === Infinity ? ' any' : ''}${from ? ` @${from.join()}` : ''}`;
      }),
    ].join(' '),
  );

describe('reading a Multiattack', () => {
  test.each([
    ['the same attack', 'The bear makes two Rend attacks.', ['2 Rend']],
    ['a choice', 'It makes three attacks, using Bite or Claw in any combination.', ['3 Bite|Claw']],
    ['several attacks', 'It makes one Bite attack and two Claw attacks.', ['1 Bite + 2 Claw']],
    [
      'other attacks',
      'It makes one Bite attack and three other attacks, using Claw or Tail in any combination.',
      ['1 Bite + 3 Claw|Tail'],
    ],
    [
      'something used besides',
      'It makes two Claw attacks and uses either Bite or Dominate Mind if available.',
      ['2 Claw + 1 Bite|Dominate?'],
    ],
    ['alternatives', 'It makes three Rend attacks or uses Tail twice.', ['3 Rend', '2 Tail']],
    ['a replacement', 'It makes three Rend attacks. It can replace one attack with a Tail attack.', ['3 Rend ~1 Tail']],
    [
      'a replacement of two',
      'It makes three Rend attacks. It can replace two attacks with a use of Fire Breath.',
      ['3 Rend ~2 Fire'],
    ],
    [
      'a replacement of any',
      'It makes two Rend attacks. It can replace any attack with a use of Tail.',
      ['2 Rend ~1 Tail any'],
    ],
    [
      'a replacement of one of them',
      'It makes one Bite attack and one Claw attack. It can replace the Claw attack with a use of Fire Breath if available.',
      ['1 Bite + 1 Claw ~1 Fire @1'],
    ],
    ['a number that depends', 'The hydra makes as many Bite attacks as it has heads.', ['? Bite']],
    ['the 2014 rules', 'The bear makes two attacks: one with its bite and one with its claws.', ['2 any']],
    [
      'a replacement of what is not there',
      'It makes two Rend attacks. It can replace the Bite attack with a Tail attack.',
      ['2 Rend'],
    ],
    [
      'a replacement by what is not there',
      'It makes two Rend attacks. It can replace one attack with a Kick.',
      ['2 Rend'],
    ],
  ])('%s', (_case, text, expected) => {
    expect(read(text)).toEqual(expected);
  });

  test("dnd5e's links, by ID or by name", () => {
    expect(read('<p>The [[lookup @name lowercase]]{bear} makes two [[/item .Rend]] attacks.</p>')).toEqual(['2 Rend']);
    expect(read('<p>It makes three [[/item Rend]]{Claws} attacks and one [[/item .gone]]{Kick} attack.</p>')).toEqual([
      '3 Rend + 1 ',
    ]);
  });

  test('spells cast in place of an attack', () => {
    const text =
      'It makes three Rend attacks. It can replace one attack with a use of Spellcasting to cast @UUID[x]{Acid Arrow}.';
    expect(read(text, [acid, web])).toEqual(['3 Rend ~1 acid']);
    expect(read(text, [web])).toEqual(['3 Rend ~1 Spellcasting/web']);
  });

  test('what cannot be read allows any attacks, of an unknown number', () => {
    expect(readMultiattack('The insect attacks as often as it likes.', ITEMS)).toBe(UNKNOWN_MULTIATTACK);
  });

  test('of an actor', () => {
    expect(multiattackOf(createActor())).toBeUndefined();
    const items = [
      { system: { identifier: 'multiattack', description: { value: 'It makes two Rend attacks.' } } },
      { id: 'rend', name: 'Rend', system: {} },
    ];
    expect(multiattackOf(createActor({ items }))?.routines[0]?.pools[0]?.count).toBe(2);
    expect(multiattackOf(createActor({ items: [{ system: { identifier: 'multiattack' } }] }))).toBe(
      UNKNOWN_MULTIATTACK,
    );
  });
});
