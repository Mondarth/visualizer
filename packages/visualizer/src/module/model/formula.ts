/*
 * Formulas as text, such as `max(10, floor(@damage / 2))`: read into their parts, and calculated without Foundry. The
 * names after `@` are values of the vocabulary. Dice are recognised, but rolling them is left to Foundry.
 */

const FUNCTIONS = {
  min: Math.min,
  max: Math.max,
  floor: Math.floor,
  ceil: Math.ceil,
} as const;

type FunctionName = keyof typeof FUNCTIONS;
export type Operator = '+' | '-' | '*' | '/';

/** A formula, in its parts. */
export type Formula =
  | { type: 'number'; value: number }
  /** A value of the vocabulary, by its ID. */
  | { type: 'value'; id: string }
  /** Dice to roll, such as `2d6`. */
  | { type: 'dice'; dice: string }
  | { type: 'negative'; of: Formula }
  | { type: 'binary'; operator: Operator; left: Formula; right: Formula }
  | { type: 'call'; name: FunctionName; of: [Formula, ...Formula[]] };

/** Dice come before numbers, which they can begin with. */
const TOKEN = /\s*(?:(\d*d\d+(?:[a-z]+\d*)*)|(\d+(?:\.\d+)?)|@([A-Za-z_][\w.]*)|([a-z]+)|([-+*/(),]))/y;

type Token =
  | { type: 'number'; value: number }
  | { type: 'value'; id: string }
  | { type: 'dice'; dice: string }
  | { type: 'name'; name: string }
  | { type: 'sign'; sign: string };

/** Why a formula could not be read. */
class Unreadable extends Error {}

/**
 * Split a formula into its smallest parts.
 * @param text - The formula
 * @returns The parts
 * @throws {Unreadable} At anything else than a formula can have
 */
function split(text: string): Token[] {
  const tokens: Token[] = [];
  const end = text.trimEnd().length;
  for (let at = 0; at < end; at = TOKEN.lastIndex) {
    TOKEN.lastIndex = at;
    const [, dice, number, id, name, sign] = TOKEN.exec(text) ?? [];
    if (dice !== undefined) tokens.push({ type: 'dice', dice });
    else if (number !== undefined) tokens.push({ type: 'number', value: Number(number) });
    else if (id !== undefined) tokens.push({ type: 'value', id });
    else if (name !== undefined) tokens.push({ type: 'name', name });
    else if (sign !== undefined) tokens.push({ type: 'sign', sign });
    else throw new Unreadable();
  }
  return tokens;
}

/**
 * Read a formula.
 * @param text - The formula
 * @returns Its parts, or `undefined` if it has anything that is not known here, such as a function of a game system
 */
export function parseFormula(text: string): Formula | undefined {
  try {
    const tokens = split(text);
    let at = 0;
    const take = (...signs: string[]): string | undefined => {
      const token = tokens[at];
      if (token?.type !== 'sign' || !signs.includes(token.sign)) return undefined;
      at++;
      return token.sign;
    };
    const need = (sign: string): void => {
      if (take(sign) === undefined) throw new Unreadable();
    };
    const single = (): Formula => {
      if (take('-')) return { type: 'negative', of: single() };
      if (take('(')) {
        const inner = sum();
        need(')');
        return inner;
      }
      const token = tokens[at++];
      if (!token || token.type === 'sign') throw new Unreadable();
      if (token.type !== 'name') return token;
      if (!Object.hasOwn(FUNCTIONS, token.name)) throw new Unreadable();
      const name = token.name as FunctionName;
      need('(');
      const of: [Formula, ...Formula[]] = [sum()];
      while (take(',')) of.push(sum());
      need(')');
      if ((name === 'floor' || name === 'ceil') && of.length > 1) throw new Unreadable();
      return { type: 'call', name, of };
    };
    const chain = (next: () => Formula, ...signs: Operator[]): Formula => {
      let left = next();
      for (let sign = take(...signs); sign !== undefined; sign = take(...signs)) {
        left = { type: 'binary', operator: sign as Operator, left, right: next() };
      }
      return left;
    };
    const product = (): Formula => chain(single, '*', '/');
    const sum = (): Formula => chain(product, '+', '-');
    const formula = sum();
    return at === tokens.length ? formula : undefined;
  } catch (error) {
    if (error instanceof Unreadable) return undefined;
    throw error;
  }
}

/**
 * Work out a formula.
 * @param formula - The formula
 * @param read - Reads a value by its ID
 * @returns The result, or `undefined` if anything in it is not known, or has to be rolled
 */
export function calculate(formula: Formula, read: (id: string) => unknown): number | undefined {
  const known = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  switch (formula.type) {
    case 'number':
      return formula.value;
    case 'value':
      return known(read(formula.id));
    case 'dice':
      return undefined;
    case 'negative': {
      const value = calculate(formula.of, read);
      return value === undefined ? undefined : -value;
    }
    case 'binary': {
      const left = calculate(formula.left, read);
      const right = calculate(formula.right, read);
      if (left === undefined || right === undefined) return undefined;
      return known({ '+': left + right, '-': left - right, '*': left * right, '/': left / right }[formula.operator]);
    }
    case 'call': {
      const values = formula.of.map(part => calculate(part, read)).filter(value => value !== undefined);
      return values.length === formula.of.length ? known(FUNCTIONS[formula.name](...(values as [number]))) : undefined;
    }
  }
}

/**
 * Find the values that a formula reads.
 * @param formula - The formula
 * @returns Their IDs, each once
 */
export function valuesIn(formula: Formula): string[] {
  const idsIn = (part: Formula): string[] => {
    switch (part.type) {
      case 'value':
        return [part.id];
      case 'negative':
        return idsIn(part.of);
      case 'binary':
        return [...idsIn(part.left), ...idsIn(part.right)];
      case 'call':
        return part.of.flatMap(idsIn);
      default:
        return [];
    }
  };
  return [...new Set(idsIn(formula))];
}
