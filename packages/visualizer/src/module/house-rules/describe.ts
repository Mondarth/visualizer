import type {
  ActivationEntry,
  Change,
  Localize,
  MachineDefinition,
  Rule,
  Transition,
  Vocabulary,
} from '@mondarth/visualizer-api';
import { budgetIn } from '@mondarth/visualizer-api';
import { createDescriber, describeTransition } from '@module/diagram/describe';
import { LANG } from '@module/lib/localize';

/** What changes are put into words with: the game system as it is without homebrew. */
export interface Known {
  terms: Vocabulary | undefined;
  rules: readonly Rule[];
  /** The charts that a set can change. */
  charts: readonly MachineDefinition[];
  text: Localize;
}

/**
 * Say which transition a set adds to a chart.
 * @param change - The change
 * @param change.chart - The ID of the chart
 * @param change.id - That of the transition
 * @param change.value - The transition
 * @param known - What to put it into words with
 * @param known.charts - The charts
 * @param known.text - Localizes
 * @returns Where it leads
 */
function describeTransitionAdded({ chart: id, id: transition, value }: Change, { charts, text }: Known): string {
  const chart = charts.find(known => known.id === id);
  const added = { ...value, id: transition } as Transition;
  const named = (node: string): string => text(chart?.nodes.find(known => known.id === node)?.label ?? node);
  return text(`${LANG}.HouseRules.Leads`, {
    chart: text(chart?.label ?? id ?? ''),
    from: named(added.from),
    to: named(added.to),
    when: describeTransition(added, createDescriber(charts, text)),
  });
}

/**
 * Say what a set adds.
 * @param change - The change
 * @param known - What to put it into words with
 * @returns Its name, and the most important thing about it
 */
function describeAdded(change: Change, known: Known): string {
  const { table, id, value = {} } = change;
  const { terms, text } = known;
  if (table === 'transitions') return describeTransitionAdded(change, known);
  if ('amount' in value && 'plural' in value) return `${text(value.plural as string)}: ${value.amount as number}`;
  if (table === 'activations') {
    const { pays, paysEachTurn } = value as Omit<ActivationEntry, 'id'>;
    const budget = pays ?? paysEachTurn;
    return budget === undefined ? id : `${id}: ${text(budgetIn(terms, budget)?.label ?? budget)}`;
  }
  if ('formula' in value) return `${id}: ${value.formula as string}`;
  // Names of events say whom it happens to.
  const names = { role: text(`${LANG}.Role.any`), machine: '…' };
  return 'label' in value ? text(value.label as string, names) : id;
}

/**
 * Say what a change does.
 * @param change - The change
 * @param known - What to put it into words with
 * @returns What there is, and what there was
 */
export function describeChange(change: Change, known: Known): string {
  const { table, id, do: how, value = {} } = change;
  const { terms, rules, text } = known;
  if (how === 'add') return describeAdded(change, known);
  const budget = table === 'budgets' && terms ? budgetIn(terms, id) : undefined;
  if (budget && 'amount' in value) {
    const data = { what: text(budget.plural), amount: `${value.amount as number}`, usual: `${budget.amount}` };
    return text(`${LANG}.HouseRules.Amount`, data);
  }
  const label = table === 'rules' ? rules.find(rule => rule.id === id)?.label : budget?.label;
  const what = text('label' in value ? (value.label as string) : (label ?? id));
  return text(`${LANG}.HouseRules.${how === 'change' ? 'Changed' : 'Removed'}`, { what });
}
