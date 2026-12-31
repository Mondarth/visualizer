import type { Localize } from '@module/lib/localize';
import { LANG } from '@module/lib/localize';
import type { Formula, Operator } from '@module/model/formula';
import type { Vocabulary } from '@module/model/vocabulary';

const PREFIX = `${LANG}.Formula`;
const SYMBOLS: Record<Operator, string> = { '+': '+', '-': '−', '*': '×', '/': '÷' };

/** Words for part of a formula. What binds less than what it is part of needs brackets. */
interface Words {
  words: string;
  binds: 'loosely' | 'sum' | 'product' | 'tightly';
}
const ORDER: Words['binds'][] = ['loosely', 'sum', 'product', 'tightly'];

/**
 * Put a formula into words, such as "half of 24 (the damage taken), rounded down, at least 10".
 * @param formula - The formula
 * @param options - What that needs
 * @param options.text - Provides localized text
 * @param options.terms - What the game system has names for
 * @param options.read - Reads a value by its ID, to show it with its name. Only the names are shown, if left out
 * @returns The words
 */
export function describeFormula(
  formula: Formula,
  { text, terms, read }: { text: Localize; terms: Vocabulary | undefined; read?: (id: string) => unknown },
): string {
  const say = (key: string, data: Record<string, string>): string => text(`${PREFIX}.${key}`, data);
  const within = (part: Formula, least: Words['binds']): string => {
    const { words, binds } = describe(part);
    return ORDER.indexOf(binds) < ORDER.indexOf(least) ? `(${words})` : words;
  };
  const describe = (part: Formula): Words => {
    switch (part.type) {
      case 'number':
        return { words: `${part.value}`, binds: 'tightly' };
      case 'dice':
        return { words: part.dice, binds: 'tightly' };
      case 'value': {
        const label = terms?.values?.find(({ id }) => id === part.id)?.label;
        const name = label === undefined ? `@${part.id}` : text(label);
        const value = read?.(part.id);
        return { words: typeof value === 'number' ? `${value} (${name})` : name, binds: 'tightly' };
      }
      case 'negative':
        return { words: `−${within(part.of, 'tightly')}`, binds: 'product' };
      case 'binary': {
        const { operator, left, right } = part;
        if (operator === '/' && right.type === 'number' && right.value === 2) {
          return { words: say('half', { value: within(left, 'product') }), binds: 'loosely' };
        }
        const binds = operator === '+' || operator === '-' ? 'sum' : 'product';
        // Taking away and dividing depend on the order.
        const after = operator === '+' ? 'sum' : operator === '/' ? 'tightly' : 'product';
        return { words: `${within(left, binds)} ${SYMBOLS[operator]} ${within(right, after)}`, binds };
      }
      case 'call': {
        const { name, of } = part;
        if (name === 'floor' || name === 'ceil') {
          return { words: say(name, { value: describe(of[0]).words }), binds: 'loosely' };
        }
        // The highest of something and a number says that it is at least that number.
        const [limit, ...others] = of.filter(({ type }) => type === 'number');
        const [value, ...more] = of.filter(({ type }) => type !== 'number');
        if (limit && value && others.length === 0 && more.length === 0) {
          const key = name === 'min' ? 'atMost' : 'atLeast';
          return { words: say(key, { value: describe(value).words, limit: describe(limit).words }), binds: 'loosely' };
        }
        return { words: say(name, { values: of.map(one => within(one, 'sum')).join(', ') }), binds: 'loosely' };
      }
    }
  };
  return describe(formula).words;
}
