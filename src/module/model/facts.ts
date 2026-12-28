import type { Expression, MachineDefinition, Operand, Operation, Role, Transition } from './definition';

/** Something about a participant that decides, or is changed by, how a machine goes on. */
export type Fact =
  /** A property of its data, or a budget of its turn such as `turn.actions`. */
  | { about: 'value'; role: Role; path: string }
  | { about: 'status'; role: Role; status: string }
  /** Which of its weapons have a mastery or property. */
  | { about: 'weapons'; role: Role; having: 'mastery' | 'property'; value: string };

/** The budgets that are spent under another name than that of the value that counts them. */
const COUNTED_BY: Partial<Record<string, string>> = {
  action: 'turn.actions',
  bonusAction: 'turn.bonusActions',
  reaction: 'turn.reactions',
};

const HIT_POINTS = 'system.attributes.hp';
const value = (role: Role, path: string): Fact => ({ about: 'value', role, path: COUNTED_BY[path] ?? path });

/**
 * Find what a condition depends on.
 * @param expression - The condition
 * @param role - Who the event it reads happens to
 * @returns The facts
 */
function factsOfExpression(expression: Expression, role: Role): Fact[] {
  const ofOperand = (operand: Operand): Fact[] => {
    if ('role' in operand) return [value(operand.role, operand.path)];
    if (!('event' in operand)) return [];
    if (operand.event === 'hit') return [value('target', 'system.attributes.ac.value')];
    return operand.event === 'spellSlotUsed' ? [value(role, 'spellSlots')] : [];
  };
  const weapons = (having: 'mastery' | 'property', event: Operand, wanted: Operand): Fact[] => {
    const read = 'event' in event && event.event === (having === 'mastery' ? 'mastery' : 'properties');
    return read && 'value' in wanted ? [{ about: 'weapons', role, having, value: `${wanted.value}` }] : [];
  };
  switch (expression.op) {
    case 'all':
    case 'any':
      return expression.of.flatMap(part => factsOfExpression(part, role));
    case 'not':
      return factsOfExpression(expression.of, role);
    case 'compare': {
      const { left, right } = expression;
      return [...ofOperand(left), ...ofOperand(right), ...weapons('mastery', left, right)];
    }
    case 'includes':
      return weapons('property', expression.list, expression.value);
    case 'hasStatus':
      return [{ about: 'status', role: expression.role, status: expression.status }];
    case 'opaque':
      return [];
  }
}

/**
 * Find what an operation changes, or rolls with.
 * @param operation - The operation
 * @returns The facts
 */
function factsOfOperation(operation: Operation): Fact[] {
  switch (operation.do) {
    case 'spend':
      return [value(operation.role, operation.resource)];
    case 'change':
      return [value(operation.role, operation.path)];
    case 'damage':
      return [value(operation.role, HIT_POINTS)];
    case 'roll':
      return operation.roll === 'save' && operation.ability !== undefined
        ? [value(operation.role, `system.abilities.${operation.ability}.save.value`)]
        : [];
    default:
      return [];
  }
}

/**
 * Find what a transition depends on, and what it changes.
 * @param transition - The transition
 * @returns The facts
 */
function factsOfTransition(transition: Transition): Fact[] {
  const { trigger, guard, operations = [] } = transition;
  const role = trigger?.role ?? 'self';
  return [
    ...(guard ? factsOfExpression(guard, role) : []),
    ...operations.flatMap(factsOfOperation),
    ...(trigger?.event === 'damage.taken' ? [value(role, HIT_POINTS)] : []),
  ];
}

/**
 * Find what matters to how a machine goes on from a state.
 * @param definition - The machine
 * @param id - The ID of the state
 * @returns The facts, each once: those its own transitions depend on or change, or if there are none, such as in a state
 * that lasts until the turn ends, those of the states beside it
 */
export function factsAt(definition: MachineDefinition, id: string): Fact[] {
  const parentOf = new Map(definition.nodes.map(node => [node.id, node.parent]));
  const own = definition.transitions.filter(({ from }) => from === id).flatMap(factsOfTransition);
  const entry = (definition.nodes.find(node => node.id === id)?.entry ?? []).flatMap(factsOfOperation);
  const beside = (): Fact[] =>
    definition.transitions
      .filter(({ from }) => parentOf.has(id) && parentOf.get(from) === parentOf.get(id))
      .flatMap(factsOfTransition);
  const found = [...entry, ...own];
  const facts = found.length > 0 ? found : beside();
  return [...new Map(facts.map(fact => [JSON.stringify(fact), fact])).values()];
}
