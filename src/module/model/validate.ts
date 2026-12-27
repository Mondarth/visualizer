import type { Expression, MachineDefinition, Operand, Operation } from './definition';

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
    case 'opaque':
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
    const { id: machine, roles, nodes, transitions } = definition;
    const report = (problem: string): void => void problems.push(`${machine}: ${problem}`);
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
      if (trigger?.role !== undefined) usedRoles.push(trigger.role);
      if (guard) usedRoles.push(...expressionRoles(guard));
      operations.push(...taken);
    }

    for (const operation of operations) {
      usedRoles.push(...operationRoles(operation));
      if (operation.do !== 'start') continue;
      const started = machines.get(operation.machine);
      if (!started) report(`starts unknown machine ${operation.machine}`);
      for (const role of started?.roles ?? []) {
        if (!(role in operation.bind)) report(`starts ${operation.machine} without binding ${role}`);
      }
    }
    for (const role of new Set(usedRoles)) if (!roles.includes(role)) report(`unknown role ${role}`);
  }

  return problems;
}
