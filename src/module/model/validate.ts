import type { Expression, MachineDefinition, Operand, Operation } from './definition';
import { formulaOf } from './formulas';
import { budgetIn, vocabularyOf } from './vocabulary';

/**
 * Every role an operand reads from.
 * @param operand - The operand
 * @returns The roles
 */
function operandRoles(operand: Operand): string[] {
  return 'role' in operand ? [operand.role] : [];
}

/**
 * Every role an expression reads from.
 * @param expression - The expression, with any nested in it
 * @returns The roles, possibly repeated
 */
function expressionRoles(expression: Expression): string[] {
  switch (expression.op) {
    case 'all':
    case 'any':
      return expression.of.flatMap(expressionRoles);
    case 'not':
      return expressionRoles(expression.of);
    case 'compare':
      return [...operandRoles(expression.left), ...operandRoles(expression.right)];
    case 'includes':
      return [...operandRoles(expression.list), ...operandRoles(expression.value)];
    case 'hasStatus':
      return [expression.role];
    case 'recalled':
      return [expression.role, ...expressionRoles(expression.where)];
    case 'opaque':
      return [];
  }
}

/**
 * Every property of an event that an expression reads.
 * @param expression - The expression, with any nested in it
 * @param of - Which event: the present one, or an earlier one. Either, if left out
 * @returns The IDs of the properties, possibly repeated
 */
export function expressionProperties(expression: Expression, of?: 'event' | 'unlock'): string[] {
  const read = (operand: Operand): string[] => {
    if ('event' in operand) return of === 'unlock' ? [] : [operand.event];
    return 'unlock' in operand && of !== 'event' ? [operand.unlock] : [];
  };
  switch (expression.op) {
    case 'all':
    case 'any':
      return expression.of.flatMap(part => expressionProperties(part, of));
    case 'not':
      return expressionProperties(expression.of, of);
    case 'compare':
      return [...read(expression.left), ...read(expression.right)];
    case 'includes':
      return [...read(expression.list), ...read(expression.value)];
    case 'recalled':
      return expressionProperties(expression.where, of);
    default:
      return [];
  }
}

/**
 * Every operand that an operation or its condition is given.
 * @param operation - The operation
 * @returns The operands
 */
function operationOperands(operation: Operation): Operand[] {
  switch (operation.do) {
    case 'roll':
      return operation.dc ? [operation.dc] : [];
    case 'change':
      return [operation.value];
    case 'spend':
    case 'damage':
      return [operation.amount];
    default:
      return [];
  }
}

/**
 * Every role an operation acts on or reads from.
 * @param operation - The operation
 * @returns The roles, possibly repeated
 */
function operationRoles(operation: Operation): string[] {
  switch (operation.do) {
    case 'start':
      return [...Object.values(operation.bind), ...(operation.forEach === undefined ? [] : [operation.forEach])];
    case 'opaque':
      return [];
    case 'remember':
    case 'forget':
      return [operation.role];
    case 'modifyRoll':
      return [operation.role, ...(operation.when ? expressionRoles(operation.when) : [])];
    case 'roll':
      return [operation.role, ...(operation.dc ? operandRoles(operation.dc) : [])];
    case 'change':
      return [operation.role, ...operandRoles(operation.value)];
    case 'spend':
    case 'damage':
      return [operation.role, ...operandRoles(operation.amount)];
  }
}

/**
 * The values that occur more than once.
 * @param values - The values to look through
 * @returns Each repeated value, once
 */
function duplicates(values: string[]): string[] {
  return [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];
}

/**
 * Check a set of definitions for references that lead nowhere, which an editor or adapter could easily produce.
 * @param definitions - The definitions, including every one that another of them starts or waits for
 * @returns A description of each problem, empty if there are none
 */
export function validateDefinitions(definitions: MachineDefinition[]): string[] {
  const machines = new Map(definitions.map(definition => [definition.id, definition]));
  const problems = duplicates(definitions.map(({ id }) => id)).map(id => `${id}: duplicate machine`);

  for (const definition of definitions) {
    const { id: machine, roles, nodes, transitions, ruleset } = definition;
    const terms = vocabularyOf(ruleset);
    const report = (problem: string): void => void problems.push(`${machine}: ${problem}`);
    if (!terms) report(`unknown vocabulary ${ruleset}`);
    const isKnown = (table: 'events' | 'properties' | 'rolls' | 'resources', id: string): boolean =>
      !terms || terms[table].some(entry => entry.id === id);
    const properties: string[] = [];
    const nodeIds = new Set(nodes.map(node => node.id));

    for (const id of duplicates([...nodes, ...transitions].map(node => node.id))) report(`duplicate id ${id}`);

    // Each place where activity begins needs exactly one initial node: the machine, or each region of a parallel node.
    const parallels = new Set(nodes.filter(({ type }) => type === 'parallel').map(({ id }) => id));
    const scopes = new Set(nodes.map(({ parent }) => parent).filter(parent => !parallels.has(parent ?? '')));
    for (const scope of scopes) {
      const count = nodes.filter(({ type, parent }) => type === 'initial' && parent === scope).length;
      if (count !== 1) report(`${scope ?? 'top level'} has ${count} initial nodes`);
    }

    const operations: Operation[] = [];
    const usedRoles: string[] = [];
    for (const node of nodes) {
      if (node.parent !== undefined && !nodeIds.has(node.parent))
        report(`${node.id} has unknown parent ${node.parent}`);
      if ((node.type === 'region') !== parallels.has(node.parent ?? '')) {
        report(`${node.id}: regions, and only regions, belong directly in a parallel node`);
      }
      if (node.waitsFor) {
        usedRoles.push(node.waitsFor.role);
        if (node.type !== 'state' || !transitions.some(({ from, trigger }) => from === node.id && trigger)) {
          report(`${node.id} waits, but is not a state that an event leads out of`);
        }
      }
      operations.push(...(node.entry ?? []), ...(node.while ?? []), ...(node.exit ?? []));
    }
    for (const { id, from, to, trigger, guard, operations: taken = [] } of transitions) {
      for (const end of [from, to]) if (!nodeIds.has(end)) report(`${id} refers to unknown node ${end}`);
      if (trigger?.machine !== undefined && !machines.has(trigger.machine)) {
        report(`${id} waits for unknown machine ${trigger.machine}`);
      }
      if (trigger && !isKnown('events', trigger.event)) report(`${id} waits for unknown event ${trigger.event}`);
      if (trigger?.role !== undefined) usedRoles.push(trigger.role);
      if (guard) {
        usedRoles.push(...expressionRoles(guard));
        properties.push(...expressionProperties(guard));
      }
      operations.push(...taken);
    }

    for (const operation of operations) {
      usedRoles.push(...operationRoles(operation));
      for (const operand of operationOperands(operation)) {
        if (terms && 'calculated' in operand && !formulaOf(ruleset, operand.calculated)) {
          report(`unknown formula ${operand.calculated}`);
        }
      }
      if (operation.do === 'remember') properties.push(...operation.properties);
      if (operation.do === 'modifyRoll' && operation.when) properties.push(...expressionProperties(operation.when));
      if ((operation.do === 'roll' || operation.do === 'modifyRoll') && !isKnown('rolls', operation.roll)) {
        report(`unknown roll ${operation.roll}`);
      }
      if (operation.do === 'spend') {
        const { resource } = operation;
        // Anything else that is counted is found by its path.
        const isPath = resource.includes('.') && !resource.startsWith('turn.');
        // Several of a kind are counted apart, such as `turn.pool.0.1` of `turn.pool`.
        const [turn, kind] = resource.split('.');
        const isNamed = isKnown('resources', resource) || isKnown('resources', `${turn}.${kind}`);
        if (terms && !isPath && !budgetIn(terms, resource) && !isNamed) {
          report(`spends unknown resource ${resource}`);
        }
      }
      if (operation.do !== 'start') continue;
      const started = machines.get(operation.machine);
      if (!started) report(`starts unknown machine ${operation.machine}`);
      for (const role of started?.roles ?? []) {
        if (!(role in operation.bind)) report(`starts ${operation.machine} without binding ${role}`);
      }
    }
    for (const id of new Set(properties)) if (!isKnown('properties', id)) report(`reads unknown property ${id}`);
    for (const role of new Set(usedRoles)) if (!roles.includes(role)) report(`unknown role ${role}`);
  }

  return problems;
}
