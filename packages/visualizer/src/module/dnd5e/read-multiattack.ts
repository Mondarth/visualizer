import type { MultiattackItem, MultiattackPlan, Pool, Replacement, Routine } from '@module/dnd5e/multiattack';
import { UNKNOWN_MULTIATTACK } from '@module/dnd5e/multiattack';
import type { Dnd5eActor, Dnd5eActorItem, Dnd5eItem } from './types';
import { isMultiattackItem } from './types';

/** What is read of an item. */
export interface NamedItem {
  id: string;
  name: string;
  /** For a spell that belongs to another item's activity: where that is, such as `.Item.<id>.Activity.<id>`. */
  cachedFor?: string | undefined;
}

const NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const NUMBER = `(${NUMBERS.join('|')}|\\d+)`;
// Items and spells become marks, so that nothing in their names is taken for part of the sentence.
const MARK = '«(\\d+)»';
const LIST = `(?:either )?(${MARK}(?:(?:,? (?:or|and) |, )${MARK})*)`;

/**
 * Name an item as descriptions do, without a note such as "(Recharge 5–6)".
 * @param item - The item
 * @returns The name
 */
function nameOf(item: NamedItem): string {
  return item.name.split(' (')[0] ?? item.name;
}
const toNumber = (word: string): number => NUMBERS.indexOf(word) + 1 || Number(word);

/**
 * Take apart one way of carrying out a Multiattack, such as "two Claw attacks and uses Fling".
 * @param clause - The text, with marks
 * @param named - The items that a list of marks stands for
 * @returns What it allows
 */
function readPools(clause: string, named: (list: string) => MultiattackItem[]): Pool[] {
  const found: { at: number; pool: Pool }[] = [];
  let rest = clause;
  const each = (pattern: string, read: (groups: string[]) => Pool): void => {
    rest = rest.replace(new RegExp(pattern, 'g'), (...parts: unknown[]) => {
      const groups = parts.map(part => (typeof part === 'string' ? part : ''));
      found.push({ at: parts.find(part => typeof part === 'number') ?? 0, pool: read(groups) });
      // As long as what it replaces, so that positions stay the same.
      return ' '.repeat(groups[0]?.length ?? 0);
    });
  };
  const items = (list = ''): Pick<Pool, 'items'> => ({ items: named(list) });

  each(`(can )?uses? (?:its )?${LIST}(?: to cast ${LIST})?( twice| ${NUMBER} times)?( if available)?`, groups => {
    const [, optional, list, , , spells, , , often, number, available] = groups;
    const count = often === ' twice' ? 2 : number ? toNumber(number) : 1;
    return {
      count,
      items: named(`${list ?? ''}${spells ? ` to cast ${spells}` : ''}`),
      ...((optional || available) && { optional: true }),
    };
  });
  each(`${NUMBER} (?:other )?attacks?,? using ${LIST}`, ([, count = '', list]) => ({
    count: toNumber(count),
    ...items(list),
  }));
  each(`${NUMBER} ${LIST}(?: attacks?)?`, ([, count = '', list]) => ({ count: toNumber(count), ...items(list) }));
  each(`as many ${LIST} attacks`, ([, list]) => items(list));
  each(`${NUMBER} (?:\\w+ )?attacks?`, ([, count = '']) => ({ count: toNumber(count) }));
  return found.sort((one, other) => one.at - other.at).map(({ pool }) => pool);
}

/**
 * Read what may take the place of attacks, such as "It can replace one attack with a use of Fire Breath".
 * @param sentence - The text, with marks
 * @param routines - What each routine allows by itself
 * @param named - The items that a list of marks stands for
 * @returns For each routine, its replacements
 */
function readReplacement(
  sentence: string,
  routines: readonly Pool[][],
  named: (list: string) => MultiattackItem[],
): Replacement[][] {
  const pattern = `replace (?:(any|the)|${NUMBER}) (?:(?:of (?:the|its|those) )?(?:${LIST} )?)?attacks? with (.*)`;
  const match = new RegExp(pattern).exec(sentence);
  if (!match) return routines.map(() => []);
  const [, any, count = 'one', list, , , instead = ''] = match;
  const items = named(instead);
  if (items.length === 0) return routines.map(() => []);
  const replaced = list === undefined ? undefined : named(list).flatMap(({ ids }) => ids);
  return routines.map(pools => {
    const from = pools.flatMap(({ items: made }, index) =>
      made?.some(({ ids }) => ids.some(id => replaced?.includes(id))) ? [index] : [],
    );
    if (replaced && from.length === 0) return [];
    return [
      {
        items,
        cost: any ? 1 : toNumber(count),
        times: any === 'any' ? Infinity : 1,
        ...(replaced && { pools: from }),
      },
    ];
  });
}

/**
 * Read what a Multiattack allows from its description, which is the only place that says so. Follows the wording of the
 * 2024 rules, and dnd5e's links to items.
 * @param description - The description, as HTML
 * @param items - The actor's items
 * @returns What it allows. Anything of an unknown number, if that cannot be read
 */
export function readMultiattack(description: string, items: readonly NamedItem[]): MultiattackPlan {
  const marked: { name: string; ids: string[] }[] = [];
  const mark = (name: string, ids: string[]): string => ` «${marked.push({ name, ids }) - 1}» `;
  const own = items.filter(({ cachedFor }) => cachedFor === undefined);
  const markItem = (item: NamedItem): string => {
    const spells = items.filter(({ cachedFor }) => cachedFor?.startsWith(`.Item.${item.id}.`));
    return mark(nameOf(item), [item.id, ...spells.map(({ id }) => id)]);
  };

  let text = description
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\[\[\/item ([^\]]+)\]\](?:\{([^}]*)\})?/g, (_link, target: string, label?: string) => {
      const [reference = ''] = target.trim().split('|');
      const wanted = reference.replace(/^\./, '').replace(/^"|"$/g, '');
      const item = own.find(({ id, name }) => id === wanted || name.toLowerCase() === wanted.toLowerCase());
      return item ? markItem(item) : mark(label ?? wanted, []);
    })
    .replace(/@UUID\[[^\]]+\]\{([^}]*)\}/g, (_link, name: string) => mark(name, []));
  // Longest first, as one name may be part of another.
  for (const item of own.toSorted((one, other) => other.name.length - one.name.length)) {
    const name = nameOf(item);
    if (name === '' || /^multiattack/i.test(name)) continue;
    const literal = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(`(?<![\\w«])${literal}(?![\\w»])`, 'g'), () => markItem(item));
  }
  text = text
    .replace(/\([A-Z]\)/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/ ([,.])/g, '$1');

  /**
   * Find what a piece of text names.
   * @param list - The text, with marks
   * @returns The items. Of a feature that casts certain spells, only those spells where the actor has them
   */
  const named = (list: string): MultiattackItem[] => {
    const found: MultiattackItem[] = [];
    let casting: MultiattackItem | undefined;
    for (const [, before = '', index] of list.matchAll(/([^«]*)«(\d+)»/g)) {
      const item = marked[Number(index)];
      if (!item) continue;
      if (before.endsWith(' to cast ')) casting = found.pop();
      else if (item.ids.length > 0) casting = undefined;
      if (casting) {
        const { name: caster, ids: all } = casting;
        const spells = items.filter(({ id, name }) => all.includes(id) && name === item.name);
        found.push({ name: `${caster}: ${item.name}`, ids: spells.length > 0 ? spells.map(({ id }) => id) : all });
      } else found.push(item);
    }
    return found;
  };

  const [first = '', ...others] = text.split(/\. ?(?=[A-Z]|$)/);
  // "one X attack and two Y attacks, or it makes three Z attacks", "two X attacks or three Y attacks".
  const pools = first
    .split(new RegExp(`,? or (?=it makes|makes|uses|${NUMBER} )`))
    .filter((_part, index, all) => index % 2 === 0 || all.length === 1)
    .map(clause => readPools(clause, named))
    .filter(found => found.length > 0);
  if (pools.length === 0) return UNKNOWN_MULTIATTACK;

  const replacements = others.map(sentence => readReplacement(sentence, pools, named));
  return {
    routines: pools.map((found, index): Routine => ({
      pools: found,
      replacements: replacements.flatMap(perRoutine => perRoutine[index] ?? []),
    })),
  };
}

/**
 * Read what a Multiattack allows, going by the other items of whoever has it.
 * @param feature - The item
 * @param items - All items of its owner
 * @returns What it allows
 */
function planOf(feature: Dnd5eActorItem, items: readonly Dnd5eActorItem[]): MultiattackPlan {
  const named = items.flatMap(({ id, name, flags }) =>
    id !== undefined && name !== undefined ? [{ id, name, cachedFor: flags?.dnd5e?.cachedFor }] : [],
  );
  return readMultiattack(feature.system.description?.value ?? '', named);
}

/**
 * Read what an item allows, if it is a Multiattack.
 * @param item - The item. It need not belong to anybody, as in a compendium
 * @returns What it allows, or `undefined` if it is something else
 */
export function multiattackIn(item: Dnd5eItem): MultiattackPlan | undefined {
  return isMultiattackItem(item) ? planOf(item, [...(item.actor?.items ?? [])]) : undefined;
}

/**
 * Read what an actor's Multiattack allows.
 * @param actor - The actor
 * @returns What it allows, or `undefined` if the actor has none
 */
export function multiattackOf(actor: Dnd5eActor): MultiattackPlan | undefined {
  const items = [...actor.items];
  const feature = items.find(isMultiattackItem);
  return feature && planOf(feature, items);
}
