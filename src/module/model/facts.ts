import type { Expression, MachineDefinition, Operand, Operation, Role, Transition } from './definition';
import type { PropertyEntry, Vocabulary } from './vocabulary';
import { budgetIn, vocabularyOf } from './vocabulary';

/** Something about a participant that decides, or is changed by, how a machine goes on. */
export type Fact =
  /** A property of its data, or a budget of its turn such as `turn.actions`. */
  | { about: 'value'; role: Role; path: string }
  | { about: 'status'; role: Role; status: string }
  /** That a change set has a part in it. `label` is its name. */
  | { about: 'set'; role: Role; label: string }
  /** Which of its weapons have a mastery or property. */
  | { about: 'weapons'; role: Role; having: 'mastery' | 'property'; value: string };

/** What the terms of a definition mean. */
type Terms = Vocabulary | undefined;

// A budget can be spent under another name than that of the value that counts it.
const value = (terms: Terms, role: Role, path: string): Fact => ({
  about: 'value',
  role,
  path: budgetIn(terms, path)?.counter ?? path,
});

/**
 * Find what a condition depends on.
 * @param expression - The condition
 * @param role - Who the event it reads happens to
 * @param terms - What its terms mean
 * @returns The facts
 */
function factsOfExpression(expression: Expression, role: Role, terms: Terms): Fact[] {
  const propertyOf = (operand: Operand): PropertyEntry | undefined =>
    'event' in operand ? terms?.properties.find(({ id }) => id === operand.event) : undefined;
  const ofOperand = (operand: Operand): Fact[] => {
    if ('role' in operand) return [value(terms, operand.role, operand.path)];
    const dependsOn = propertyOf(operand)?.dependsOn;
    return dependsOn ? [value(terms, dependsOn.role ?? role, dependsOn.path)] : [];
  };
  const weapons = (having: 'mastery' | 'property', event: Operand, wanted: Operand): Fact[] =>
    propertyOf(event)?.ofWeapon === having && 'value' in wanted
      ? [{ about: 'weapons', role, having, value: `${wanted.value}` }]
      : [];
  switch (expression.op) {
    case 'all':
    case 'any':
      return expression.of.flatMap(part => factsOfExpression(part, role, terms));
    case 'not':
      return factsOfExpression(expression.of, role, terms);
    case 'compare': {
      const { left, right } = expression;
      return [...ofOperand(left), ...ofOperand(right), ...weapons('mastery', left, right)];
    }
    case 'includes':
      return weapons('property', expression.list, expression.value);
    case 'hasStatus':
      return [{ about: 'status', role: expression.role, status: expression.status }];
    case 'recalled':
      return factsOfExpression(expression.where, role, terms);
    case 'opaque':
      return [];
  }
}

/**
 * Find what an operation changes, or rolls with.
 * @param operation - The operation
 * @param terms - What its terms mean
 * @returns The facts
 */
function factsOfOperation(operation: Operation, terms: Terms): Fact[] {
  switch (operation.do) {
    case 'spend':
      return [value(terms, operation.role, operation.resource)];
    case 'change':
      return [value(terms, operation.role, operation.path)];
    case 'damage':
      return terms?.health === undefined ? [] : [value(terms, operation.role, terms.health)];
    case 'roll': {
      const bonus = terms?.rolls.find(({ id }) => id === operation.roll)?.bonus;
      return bonus !== undefined && operation.ability !== undefined
        ? [value(terms, operation.role, bonus.replace('{ability}', operation.ability))]
        : [];
    }
    default:
      return [];
  }
}

/**
 * Find what a transition depends on, and what it changes.
 * @param transition - The transition
 * @param terms - What its terms mean
 * @returns The facts
 */
function factsOfTransition(transition: Transition, terms: Terms): Fact[] {
  const { trigger, guard, operations = [], provenance } = transition;
  const role = trigger?.role ?? 'self';
  const changed = terms?.events.find(({ id }) => id === trigger?.event)?.changes;
  return [
    ...(provenance?.origin === 'set' ? [{ about: 'set' as const, role, label: provenance.ref }] : []),
    ...(guard ? factsOfExpression(guard, role, terms) : []),
    ...operations.flatMap(operation => factsOfOperation(operation, terms)),
    ...(changed === undefined ? [] : [value(terms, role, changed)]),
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
  const terms = vocabularyOf(definition.ruleset);
  const ofTransition = (transition: Transition): Fact[] => factsOfTransition(transition, terms);
  const parentOf = new Map(definition.nodes.map(node => [node.id, node.parent]));
  const own = definition.transitions.filter(({ from }) => from === id).flatMap(ofTransition);
  const entry = (definition.nodes.find(node => node.id === id)?.entry ?? []).flatMap(operation =>
    factsOfOperation(operation, terms),
  );
  const beside = (): Fact[] =>
    definition.transitions
      .filter(({ from }) => parentOf.has(id) && parentOf.get(from) === parentOf.get(id))
      .flatMap(ofTransition);
  const found = [...entry, ...own];
  const facts = found.length > 0 ? found : beside();
  return [...new Map(facts.map(fact => [JSON.stringify(fact), fact])).values()];
}
