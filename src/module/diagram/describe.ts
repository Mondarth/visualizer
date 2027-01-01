import type { Localize } from '@module/lib/localize';
import { LANG } from '@module/lib/localize';
import type {
  Expression,
  MachineDefinition,
  MachineNode,
  Operand,
  Operation,
  Transition,
} from '@module/model/definition';
import { parseFormula } from '@module/model/formula';
import { formulaOf } from '@module/model/formulas';
import type { Vocabulary } from '@module/model/vocabulary';
import { budgetIn, vocabularyOf } from '@module/model/vocabulary';
import { describeFormula } from './describe-formula';

/** What describing a definition needs: text, and the names of the machines it refers to. */
export interface Describer {
  text: Localize;
  machines: ReadonlyMap<string, string>;
  /** What the game system has names for. */
  terms: Vocabulary | undefined;
}

/**
 * Create a describer for a set of definitions.
 * @param definitions - The definitions
 * @param text - Provides localized text
 * @returns The describer
 */
export function createDescriber(definitions: readonly MachineDefinition[], text: Localize): Describer {
  const machines = new Map(definitions.map(({ id, label }) => [id, text(label)]));
  return { text, machines, terms: vocabularyOf(definitions[0]?.ruleset) };
}

/**
 * Text for a value that may have a name, such as a path within an actor's data. Falls back to the value itself.
 * @param group - The group of names
 * @param value - The value
 * @param text - Provides localized text
 * @returns The name
 */
function named(group: string, value: string, text: Localize): string {
  const key = `${LANG}.${group}.${value}`;
  const name = text(key);
  return name === key ? value : name;
}

/** An entry of a vocabulary. */
interface Named {
  id: string;
  label: string;
}

/**
 * Text for something that the vocabulary has a name for. Falls back to its ID.
 * @param entries - Where to look for it
 * @param id - Its ID
 * @param text - Provides localized text
 * @param found - Its entry, if that is known already
 * @param data - What the name mentions
 * @returns The name
 */
function termIn(
  entries: readonly Named[] | undefined,
  id: string,
  text: Localize,
  found?: Named,
  data?: Record<string, string>,
): string {
  const entry = found ?? entries?.find(known => known.id === id);
  return entry ? text(entry.label, data) : id;
}

/**
 * Describe an operand.
 * @param operand - The operand
 * @param describer - Text and names
 * @returns The description
 */
function describeOperand(operand: Operand, describer: Describer): string {
  const { text, terms } = describer;
  if ('value' in operand) {
    return typeof operand.value === 'boolean' ? text(`${LANG}.Value.${operand.value}`) : `${operand.value}`;
  }
  if ('formula' in operand || 'calculated' in operand) {
    const formula =
      'formula' in operand ? parseFormula(operand.formula) : formulaOf(terms?.id, operand.calculated)?.parts;
    if (formula) return describeFormula(formula, { text, terms });
    // What cannot be read shows as it is.
    return 'formula' in operand ? operand.formula : operand.calculated;
  }
  if ('event' in operand) return termIn(terms?.properties, operand.event, text);
  if ('unlock' in operand) {
    return text(`${LANG}.Property.Earlier`, { property: termIn(terms?.properties, operand.unlock, text) });
  }
  return `${named('Role', operand.role, text)}: ${named('Path', operand.path, text)}`;
}

/**
 * Describe a condition.
 * @param expression - The condition
 * @param describer - Text and names
 * @returns The description
 */
export function describeExpression(expression: Expression, describer: Describer): string {
  const { text } = describer;
  switch (expression.op) {
    case 'all':
    case 'any': {
      const joint = ` ${text(`${LANG}.Expression.${expression.op}`)} `;
      return expression.of
        .map(part => {
          const description = describeExpression(part, describer);
          return part.op === 'all' || part.op === 'any' ? `(${description})` : description;
        })
        .join(joint);
    }
    case 'not':
      return text(`${LANG}.Expression.not`, { condition: describeExpression(expression.of, describer) });
    case 'compare': {
      const left = describeOperand(expression.left, describer);
      // "hit" and "not hit" read better than "hit = true".
      if ('value' in expression.right && typeof expression.right.value === 'boolean') {
        const holds = expression.right.value === (expression.is === '=');
        return holds ? left : text(`${LANG}.Expression.not`, { condition: left });
      }
      return `${left} ${expression.is} ${describeOperand(expression.right, describer)}`;
    }
    case 'includes':
      return `${describeOperand(expression.list, describer)} ∋ ${describeOperand(expression.value, describer)}`;
    case 'hasStatus':
      return `${named('Role', expression.role, text)}: ${expression.status}`;
    case 'recalled':
      return describeExpression(expression.where, describer);
    case 'opaque':
      return expression.summary;
  }
}

/**
 * Describe an operation.
 * @param operation - The operation
 * @param describer - Text and names
 * @returns The description
 */
export function describeOperation(operation: Operation, describer: Describer): string {
  const { text, machines, terms } = describer;
  switch (operation.do) {
    case 'spend':
      return text(`${LANG}.Operation.spend`, {
        amount: describeOperand(operation.amount, describer),
        resource: termIn(terms?.resources, operation.resource, text, budgetIn(terms, operation.resource)),
      });
    case 'roll':
      return text(`${LANG}.Operation.${operation.dc ? 'rollAgainst' : 'roll'}`, {
        roll: termIn(terms?.rolls, operation.roll, text),
        ability: (operation.ability ?? '').toUpperCase(),
        dc: operation.dc ? describeOperand(operation.dc, describer) : '',
      }).trim();
    case 'modifyRoll': {
      const { modifier } = operation;
      const change = modifier.kind === 'bonus' ? modifier.formula : named('Modifier', modifier.kind, text);
      const roll = text(`${LANG}.Operation.${operation.as}`, { roll: termIn(terms?.rolls, operation.roll, text) });
      return `${roll}: ${change}${operation.when ? ` [${describeExpression(operation.when, describer)}]` : ''}`;
    }
    case 'change': {
      const value = describeOperand(operation.value, describer);
      if (operation.path === 'statuses') return text(`${LANG}.Operation.status`, { status: value });
      const symbol = { add: '+', multiply: '×', override: '=', upgrade: '≥', downgrade: '≤' }[operation.mode];
      return `${named('Path', operation.path, text)} ${symbol} ${value}`;
    }
    case 'damage': {
      const amount = describeOperand(operation.amount, describer);
      const kind = ['healing', 'temphp', 'maximum'].includes(operation.type) ? operation.type : 'damage';
      return text(`${LANG}.Operation.${kind}`, {
        // The type follows, and would read as part of the last of several phrases.
        amount: amount.includes(', ') ? `(${amount})` : amount,
        type: operation.type,
      }).trim();
    }
    case 'start':
      return text(`${LANG}.Operation.${operation.forEach === undefined ? 'start' : 'startEach'}`, {
        machine: machines.get(operation.machine) ?? operation.machine,
      });
    case 'remember':
    case 'forget':
      return text(`${LANG}.Operation.${operation.do}`);
    case 'opaque':
      return `⚙ ${operation.summary}`;
  }
}

/**
 * Describe a transition as UML does: `trigger [guard] / operations`.
 * @param transition - The transition
 * @param describer - Text and names
 * @returns The description, empty for a transition that is simply taken
 */
export function describeTransition(transition: Transition, describer: Describer): string {
  const { text, machines, terms } = describer;
  const { trigger, guard, operations = [] } = transition;
  const parts: string[] = [];
  if (trigger) {
    parts.push(
      termIn(terms?.events, trigger.event, text, undefined, {
        role: named('Role', trigger.role ?? 'any', text),
        machine: machines.get(trigger.machine ?? '') ?? '',
      }),
    );
  }
  if (guard) parts.push(`[${describeExpression(guard, describer)}]`);
  if (operations.length > 0) {
    parts.push(`/ ${operations.map(operation => describeOperation(operation, describer)).join('; ')}`);
  }
  return parts.join(' ');
}

/**
 * Describe what happens in a node, below its label.
 * @param node - The node
 * @param describer - Text and names
 * @returns One line for each thing
 */
export function describeNode(node: MachineNode, describer: Describer): string[] {
  const { text } = describer;
  const lines = (group: 'entry' | 'while' | 'exit'): string[] =>
    (node[group] ?? []).map(operation => {
      const description = describeOperation(operation, describer);
      // An action is nothing but what it does; a state says when.
      return node.type === 'action' ? description : text(`${LANG}.When.${group}`, { operation: description });
    });
  return [...lines('entry'), ...lines('while'), ...lines('exit')];
}

/**
 * Describe who a node waits for.
 * @param node - The node
 * @param text - Provides localized text
 * @returns The description, or `undefined` if it waits for nobody
 */
export function describeWait(node: MachineNode, text: Localize): string | undefined {
  const { waitsFor } = node;
  return waitsFor && text(`${LANG}.Wait.${waitsFor.for}`, { role: named('Role', waitsFor.role, text) });
}
