import { LANG } from '@module/lib/localize';
import type { Localize } from '@module/lib/localize';
import type { Spent, TurnState } from '@module/live/turn-state';
import { dnd5e2024 } from '@module/model/definitions/vocabulary-5e';
import type { Fact } from '@module/model/facts';
import type { Budget } from '@module/model/definitions/vocabulary-5e';
import type { ChangedAmount } from '@module/model/rule-sets';
import { budgetIn } from '@module/model/vocabulary';
import { castingOf } from './casting';
import { incapacityOf } from './incapacity';
import type { Dnd5eActor } from './types';

/** A line of information. */
export interface Info {
  label: string;
  value: string;
}

/** Who and what facts are read from. */
export interface FactContext {
  actor: Dnd5eActor;
  state: TurnState;
  /** What the actor's latest use is aimed at. Empty for whoever may not know about them. */
  targets: readonly { name: string; actor: Dnd5eActor }[];
  /** What change sets change, by the ID of the budget. */
  changed?: Partial<Record<Budget, ChangedAmount>>;
  text: Localize;
}

const range = (min: number, max: number): string => (min === max ? `${min}` : `${min}–${max}`);

/**
 * Read a budget or a resource of the actor whose turn it is.
 * @param path - What to read
 * @param context - What to read it from
 * @returns The lines, or `undefined` if it is none
 */
function readBudget(path: string, context: FactContext): Info[] | undefined {
  const { actor, state, text } = context;
  const { budgets, attacksLeft } = state;
  const left = ({ min, max, of }: Spent, label: string): Info => {
    const count = range(Math.max(0, of - max), Math.max(0, of - min));
    return { label: text(label), value: text(`${LANG}.Fact.Of`, { left: count, of: `${of}` }) };
  };
  const budget = dnd5e2024.budgets.find(({ id }) => id === budgetIn(dnd5e2024, path)?.id);
  if (budget) {
    const by = context.changed?.[budget.id];
    return [
      left(budgets[budget.id], budget.plural),
      ...(by ? [{ label: text(`${LANG}.HouseRules.One`), value: text(by.set.label) }] : []),
    ];
  }
  switch (path) {
    case 'castingTime': {
      const { costs } = castingOf(actor);
      return dnd5e2024.budgets.filter(({ id }) => costs.has(id)).map(({ id, plural }) => left(budgets[id], plural));
    }
    case 'turn.attacks': {
      const none = state.attacksUncounted ? text(`${LANG}.Fact.Unknown`) : '0';
      return [
        { label: text(`${LANG}.Fact.Attacks`), value: attacksLeft ? range(attacksLeft.min, attacksLeft.max) : none },
      ];
    }
    case 'spellSlots': {
      const slots = Object.values(actor.system.spells ?? {}).filter(({ max }) => (max ?? 0) > 0);
      if (slots.length === 0) return [{ label: text(`${LANG}.Fact.SpellSlots`), value: text(`${LANG}.Fact.None`) }];
      return slots.map(({ level, value, max }) => ({
        label: text(`${LANG}.Fact.SlotsOfLevel`, { level: `${level ?? ''}` }),
        value: text(`${LANG}.Fact.Of`, { left: `${value ?? 0}`, of: `${max ?? 0}` }),
      }));
    }
    default:
      return undefined;
  }
}

/**
 * Read a property of an actor.
 * @param path - The property
 * @param actor - The actor
 * @param text - Provides localized text
 * @returns The line, or none if it says nothing to a person
 */
function readProperty(path: string, actor: Dnd5eActor, text: Localize): Info[] {
  const { attributes, abilities } = actor.system;
  if (path === 'system.attributes.ac.value') {
    const { value } = attributes?.ac ?? {};
    return [{ label: text(`${LANG}.Fact.ArmorClass`), value: `${value ?? text(`${LANG}.Fact.Unknown`)}` }];
  }
  if (path === 'system.attributes.hp') {
    const { value, max } = attributes?.hp ?? {};
    const shown = text(`${LANG}.Fact.Of`, { left: `${value ?? 0}`, of: `${max ?? 0}` });
    return [{ label: text(`${LANG}.Fact.HitPoints`), value: shown }];
  }
  const ability = /^system\.abilities\.(\w+)\.save\.value$/.exec(path)?.[1];
  const bonus = ability === undefined ? undefined : abilities?.[ability]?.save?.value;
  if (ability === undefined || bonus === undefined) return [];
  const label = text(`${LANG}.Fact.Save`, { ability: ability.toUpperCase() });
  return [{ label, value: bonus < 0 ? `−${-bonus}` : `+${bonus}` }];
}

/**
 * Say how something that matters to a state stands now.
 * @param fact - What matters
 * @param context - What to read it from
 * @returns The lines, none if it is not known or not for this user
 */
export function readFact(fact: Fact, context: FactContext): Info[] {
  const { actor, targets, text } = context;
  if (fact.about === 'set') return [{ label: text(`${LANG}.HouseRules.One`), value: text(fact.label) }];
  const own = fact.role !== 'target';
  const about = own ? [{ name: undefined, actor }] : targets;
  return about.flatMap(({ name, actor: subject }) => {
    let lines: Info[];
    if (fact.about === 'status') {
      const why = fact.status === 'incapacitated' ? incapacityOf(subject) : undefined;
      const holds = why !== undefined || subject.statuses?.has(fact.status) === true;
      const value =
        why === undefined || why === fact.status
          ? text(`${LANG}.Fact.${holds ? 'Yes' : 'No'}`)
          : text(`${LANG}.Fact.YesAs`, { reason: text(`${LANG}.Fact.Incapacity.${why}`) });
      lines = [{ label: text(`${LANG}.Status.${fact.status}`), value }];
    } else if (fact.about === 'weapons') {
      const names = [...subject.items].flatMap(({ name: weapon, system }) => {
        const has =
          fact.having === 'mastery'
            ? system.masteryOptions?.some(({ value }) => value === fact.value)
            : system.properties?.has(fact.value);
        return has && weapon !== undefined ? weapon : [];
      });
      lines = [
        {
          label: text(`${LANG}.Fact.Weapons.${fact.value}`),
          value: names.length > 0 ? names.join(', ') : text(`${LANG}.Fact.None`),
        },
      ];
    } else {
      lines = (own ? readBudget(fact.path, context) : undefined) ?? readProperty(fact.path, subject, text);
    }
    return name === undefined
      ? lines
      : lines.map(({ label, value }) => ({ label: text(`${LANG}.Fact.OfTarget`, { name, label }), value }));
  });
}
