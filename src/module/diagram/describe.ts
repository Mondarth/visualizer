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

/** What describing a definition needs: text, and the names of the machines it refers to. */
export interface Describer {
  text: Localize;
  machines: ReadonlyMap<string, string>;
}

/**
 * Create a describer for a set of definitions.
 * @param definitions - The definitions
 * @param text - Provides localized text
 * @returns The describer
 */
export function createDescriber(definitions: readonly MachineDefinition[], text: Localize): Describer {
  return { text, machines: new Map(definitions.map(({ id, label }) => [id, text(label)])) };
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

/**
 * Describe an operand.
 * @param operand - The operand
 * @param text - Provides localized text
 * @returns The description
 */
function describeOperand(operand: Operand, text: Localize): string {
  if ('value' in operand) {
    return typeof operand.value === 'boolean' ? text(`${LANG}.Value.${operand.value}`) : `${operand.value}`;
  }
  if ('formula' in operand) return operand.formula;
  if ('event' in operand) return named('Property', operand.event, text);
  if ('unlock' in operand) {
    return text(`${LANG}.Property.Earlier`, { property: named('Property', operand.unlock, text) });
  }
  return `${named('Role', operand.role, text)}: ${named('Path', operand.path, text)}`;
}

/**
 * Describe a condition.
 * @param expression - The condition
 * @param text - Provides localized text
 * @returns The description
 */
export function describeExpression(expression: Expression, text: Localize): string {
  switch (expression.op) {
    case 'all':
    case 'any': {
      const joint = ` ${text(`${LANG}.Expression.${expression.op}`)} `;
      return expression.of
        .map(part => {
          const description = describeExpression(part, text);
          return part.op === 'all' || part.op === 'any' ? `(${description})` : description;
        })
        .join(joint);
    }
    case 'not':
      return text(`${LANG}.Expression.not`, { condition: describeExpression(expression.of, text) });
    case 'compare': {
      const left = describeOperand(expression.left, text);
      // "hit" and "not hit" read better than "hit = true".
      if ('value' in expression.right && typeof expression.right.value === 'boolean') {
        const holds = expression.right.value === (expression.is === '=');
        return holds ? left : text(`${LANG}.Expression.not`, { condition: left });
      }
      return `${left} ${expression.is} ${describeOperand(expression.right, text)}`;
    }
    case 'includes':
      return `${describeOperand(expression.list, text)} ∋ ${describeOperand(expression.value, text)}`;
    case 'hasStatus':
      return `${named('Role', expression.role, text)}: ${expression.status}`;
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
  const { text, machines } = describer;
  switch (operation.do) {
    case 'spend':
      return text(`${LANG}.Operation.spend`, {
        amount: describeOperand(operation.amount, text),
        resource: named('Resource', operation.resource, text),
      });
    case 'roll':
      return text(`${LANG}.Operation.${operation.dc ? 'rollAgainst' : 'roll'}`, {
        roll: named('Roll', operation.roll, text),
        ability: (operation.ability ?? '').toUpperCase(),
        dc: operation.dc ? describeOperand(operation.dc, text) : '',
      }).trim();
    case 'modifyRoll': {
      const { modifier } = operation;
      const change = modifier.kind === 'bonus' ? modifier.formula : named('Modifier', modifier.kind, text);
      const roll = text(`${LANG}.Operation.${operation.as}`, { roll: named('Roll', operation.roll, text) });
      return `${roll}: ${change}${operation.when ? ` [${describeExpression(operation.when, text)}]` : ''}`;
    }
    case 'change': {
      const value = describeOperand(operation.value, text);
      if (operation.path === 'statuses') return text(`${LANG}.Operation.status`, { status: value });
      const symbol = { add: '+', multiply: '×', override: '=', upgrade: '≥', downgrade: '≤' }[operation.mode];
      return `${named('Path', operation.path, text)} ${symbol} ${value}`;
    }
    case 'damage':
      return text(`${LANG}.Operation.damage`, {
        amount: describeOperand(operation.amount, text),
        type: operation.type,
      }).trim();
    case 'start':
      return text(`${LANG}.Operation.${operation.forEach === undefined ? 'start' : 'startEach'}`, {
        machine: machines.get(operation.machine) ?? operation.machine,
      });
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
  const { text, machines } = describer;
  const { trigger, guard, operations = [] } = transition;
  const parts: string[] = [];
  if (trigger) {
    parts.push(
      text(`${LANG}.Event.${trigger.event.replace('.', '-')}`, {
        role: named('Role', trigger.role ?? 'any', text),
        machine: machines.get(trigger.machine ?? '') ?? '',
      }),
    );
  }
  if (guard) parts.push(`[${describeExpression(guard, text)}]`);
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
