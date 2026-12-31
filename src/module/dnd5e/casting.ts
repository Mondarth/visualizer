import type { Casting } from '@module/model/grants';
import type { Budget } from '@module/model/definitions/vocabulary-5e';
import { budgetEachTurn, budgetFor } from '@module/model/definitions/vocabulary-5e';
import type { Dnd5eActor } from './types';

/** The ways of casting that spend slots. */
const METHODS: ReadonlySet<string | undefined> = new Set(['spell', 'pact']);

/**
 * Work out what an actor can cast spells with.
 * @param actor - The actor
 * @returns What it can. The Action, if no spell says otherwise, since that is what most spells cost
 */
export function castingOf(actor: Dnd5eActor): Casting {
  const costs = new Set<Budget>();
  for (const { type, system } of actor.items) {
    const { level = 0, method, prepared, activities = [] } = system;
    if (type !== 'spell' || level === 0 || prepared === 0 || !METHODS.has(method)) continue;
    for (const { activation } of activities) {
      const cost = budgetFor(activation?.type) ?? budgetEachTurn(activation?.type);
      if (cost) costs.add(cost);
    }
  }
  return {
    costs: costs.size > 0 ? costs : new Set<Budget>(['action']),
    slotsLeft: Object.values(actor.system.spells ?? {}).some(({ value, max }) => (max ?? 0) > 0 && (value ?? 0) > 0),
  };
}
