import type { Surroundings } from '@module/engine/run';
import { activeNodes, advance, correct, startRun } from '@module/engine/run';
import type { Activity } from '@module/model/compose';
import type { MachineDefinition } from '@module/model/definition';
import {
  accessibleRegions,
  conditionalRegions2024,
  followedReaction2024,
  turn2024,
} from '@module/model/definitions/turn-2024';
import type { Budget } from '@module/model/definitions/vocabulary-5e';
import { activationsFor, budgetEachTurn, budgetFor, dnd5e2024 } from '@module/model/definitions/vocabulary-5e';
import { evaluate } from '@module/model/evaluate';
import type { Casting, GrantOption } from '@module/model/grants';
import { grantOptions } from '@module/model/grants';
import { rulesOf } from '@module/model/rules';
import type { MachineInstance, Observation, Run } from '@module/model/runtime';
import { valueKey } from '@module/model/values';
import type { RecordedUse } from './record';
import type { TurnInput } from './turn-state';

/*
 * Works out where a turn stands by letting the engine follow what was seen on the chart of the turn. It is to replace
 * `computeTurnState`, which works the same out with code of its own. Until then nothing uses it but the tests that compare the
 * two. A Multiattack is not followed yet.
 */

/** Where a turn stands, by the charts alone. */
export interface FollowedTurn {
  /** The active nodes of the machine that `turn2024` makes. */
  active: Map<string, Activity>;
  /** The active nodes of `reaction2024`. */
  reaction: Map<string, Activity>;
  /** The IDs of the uses that the charts have no explanation for, beginning with the first that does not fit those before it. */
  unexplained: string[];
}

const RULES = rulesOf('2024');
const SELF = 'self';
/** The identifier dnd5e gives the feature. */
const SURGE = 'action-surge';
const ANY_CASTING: Casting = { costs: new Set(['action']), slotsLeft: true };

/** What nothing is made with that is not an attack, or is one that nothing explains. */
const NOT_AN_ATTACK = { grant: null, modifier: null, cost: null, inAttackAction: false };

/** Parts of a turn that nothing in chat shows. */
const UNSEEN = ['movement', 'interaction'];

/** A run that uses are added to. */
class Follower {
  readonly #definition: MachineDefinition;
  readonly #explaining: ReadonlySet<string>;
  #run: Run;
  #surroundings: Surroundings;

  constructor(definition: MachineDefinition, surroundings: Omit<Surroundings, 'definitions'>) {
    this.#definition = definition;
    this.#explaining = new Set(definition.transitions.flatMap(({ id, explains }) => (explains ? id : [])));
    this.#surroundings = { ...surroundings, definitions: [definition] };
    this.#run = startRun(definition.id, { self: [SELF] }, this.#surroundings);
  }

  get #instance(): MachineInstance | undefined {
    return this.#run.instances[0];
  }

  get active(): Map<string, Activity> {
    const active = this.#instance ? activeNodes(this.#instance) : new Map<string, Activity>();
    const isRegion = (id: string): boolean =>
      this.#definition.nodes.some(node => node.id === id && node.type === 'region');
    return new Map([...active].filter(([id]) => !isRegion(id)));
  }

  /**
   * Let something happen.
   * @param event - The ID of the event
   * @param data - What is known of it
   * @param alternatives - What may be the case besides
   * @returns Whether the chart explains it
   */
  see(event: string, data: Record<string, unknown> = {}, alternatives: Record<string, unknown>[] = []): boolean {
    const before = this.#instance?.trace.length ?? 0;
    const observation: Observation = {
      event,
      subject: SELF,
      targets: [],
      certainty: 'inferred',
      provenance: { origin: 'dnd5e', ref: '' },
      data,
      alternatives,
    };
    this.#run = advance(this.#run, observation, this.#surroundings);
    return (this.#instance?.trace ?? []).slice(before).some(({ transition }) => this.#explaining.has(transition));
  }

  /**
   * Take account of what holds now, rather than when things happened.
   * @param surroundings - What holds now
   * @param most - The most that can be left of what it counts, by path
   */
  settle(surroundings: Omit<Surroundings, 'definitions'>, most: Readonly<Record<string, number>>): void {
    this.#surroundings = { ...surroundings, definitions: [this.#definition] };
    this.#run = correct(this.#run, most, this.#surroundings);
  }

  /**
   * Find the most that can be left of something it counts.
   * @param path - Where it is counted
   * @returns The number
   */
  most(path: string): number {
    const key = valueKey('self', path);
    return Math.max(...(this.#instance?.possible ?? []).map(({ values }) => Number(values[key])));
  }
}

/**
 * Find what an attack can have been made with, as far as that does not depend on those before it.
 * @param use - The attack
 * @param options - The ways to attack that the combatant has
 * @returns The ways
 */
function waysOf(use: RecordedUse, options: readonly GrantOption[]): GrantOption[] {
  const { attack, turn, combatant } = use;
  const { data = {}, recorded } = attack ?? {};
  const event = { ...data, ownTurn: combatant === turn.combatant };
  return options.filter(
    ({ grant, modifier }) =>
      (recorded === undefined || recorded === grant.id || recorded === modifier?.id) &&
      [grant.allows, modifier?.when].every(condition => !condition || evaluate(condition, { event }) !== false),
  );
}

/**
 * Follow a combatant's turn on its charts.
 * @param input - What is known
 * @returns Where it stands
 */
export function followTurn(input: Omit<TurnInput, 'multiattack' | 'now'>): FollowedTurn {
  const followed = follow(input);
  const surge = input.uses.find(({ identifier }) => identifier === SURGE);
  if (!surge || followed.unexplained.length === 0) return followed;
  // Action Surge may only be clicked once its action is taken.
  const reordered = follow({ ...input, uses: [surge, ...input.uses.filter(use => use !== surge)] });
  return reordered.unexplained.length < followed.unexplained.length ? reordered : followed;
}

/**
 * Follow a combatant's turn on its charts, in the order in which things were seen.
 * @param input - What is known
 * @returns Where it stands
 */
function follow(input: Omit<TurnInput, 'multiattack' | 'now'>): FollowedTurn {
  const { uses, features, capabilities, recorded, current, continued, incapacitated = false } = input;
  const { costs, slotsLeft } = input.casting ?? ANY_CASTING;
  const options = grantOptions(RULES, features);
  const surged = uses.some(({ identifier }) => identifier === SURGE);
  // What the character sheet lacks may still have been used, but not what takes a feature.
  const followed = accessibleRegions({ features });
  if (surged) followed.add('surge');

  let reactionsLeft = 1;
  const surroundings = (now: boolean): Omit<Surroundings, 'definitions'> => ({
    hasStatus: () => now && incapacitated,
    read: (_actor, path) => {
      if (path === 'reaction') return reactionsLeft;
      return path === 'spellSlots' ? Number(!now || slotsLeft) : undefined;
    },
  });
  const reaction = new Follower(followedReaction2024(incapacitated), surroundings(false));
  const turn = new Follower(
    turn2024({ features }, { accessible: followed, incapacitated, followed: { casting: { costs } } }),
    surroundings(false),
  );

  const spend = (budget: Budget | undefined, use?: RecordedUse): boolean => {
    const data = {
      ...NOT_AN_ATTACK,
      activation: (budget && activationsFor(budget)[0]) ?? null,
      identifier: use?.identifier ?? '',
      spellSlotUsed: use?.spellSlot ?? false,
    };
    // Each of the two hears it, as something with a slot can cost a Reaction.
    const seen = [turn.see('activity.use', data), reaction.see('activity.use', data)];
    return budget === undefined || seen.includes(true);
  };
  const attack = (use: RecordedUse): boolean => {
    const { activation, attack: seen } = use;
    // Legendary actions, lair actions and the like have a budget of their own.
    if (!seen || (activation !== null && !budgetFor(activation))) return true;
    const ways = waysOf(use, options);
    if (ways.some(({ grant }) => grant.cost === 'reaction') && spend('reaction')) {
      turn.see('roll.attack', { ...seen.data, ...NOT_AN_ATTACK, grant: 'reaction', cost: 'reaction' });
      return true;
    }
    return turn.see(
      'roll.attack',
      { ...seen.data, ...NOT_AN_ATTACK },
      ways.map(({ grant: { id, cost, partOfAttackAction }, modifier }) => ({
        grant: id,
        modifier: modifier?.id ?? 'none',
        cost,
        inAttackAction: partOfAttackAction,
      })),
    );
  };

  turn.see('turn.start');
  if (continued) spend(continued);
  const unexplained = uses.filter(use => {
    const ownTurn = use.combatant === use.turn.combatant;
    if (!ownTurn) turn.see('turn.end');
    if (use.kind === 'begun') return false;
    if (use.kind === 'attack') return !attack(use);
    return !spend(budgetFor(use.activation, ownTurn) ?? (ownTurn ? budgetEachTurn(use.activation) : undefined), use);
  });
  if (!current) turn.see('turn.end');
  const left = dnd5e2024.budgets.flatMap(({ id, counter, amount }) => {
    const spent = recorded[id];
    const total = id === 'action' && surged ? amount + 1 : amount;
    return spent === undefined ? [] : [[counter, Math.max(0, total - spent)] as const];
  });
  const most = Object.fromEntries(left);
  reaction.settle(surroundings(true), most);
  reactionsLeft = reaction.most('turn.reactions');
  turn.settle(surroundings(true), most);

  const active = turn.active;
  for (const id of active.keys()) if (UNSEEN.some(part => id.startsWith(`${part}.`))) active.delete(id);
  if (current) {
    // Whatever was seen to happen was possible, whatever the character sheet says. It just cannot be done again.
    const accessible = accessibleRegions({ features, capabilities });
    for (const { id } of conditionalRegions2024) {
      if (accessible.has(id)) continue;
      const spent = active.get(`${id}.spent`);
      for (const node of active.keys()) if (node.startsWith(`${id}.`) && node !== `${id}.spent`) active.delete(node);
      if (spent !== 'certain') active.set(`${id}.unavailable`, spent ?? 'certain');
    }
  }
  return { active, reaction: reaction.active, unexplained: unexplained.map(({ id }) => id) };
}
