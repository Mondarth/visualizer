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
import type { MultiattackPart } from '@module/model/definitions/followed-multiattack';
import { multiattackParts, NO_ROUTINE, poolCount, ROUTINE } from '@module/model/definitions/followed-multiattack';
import { multiattackStates, poolState } from '@module/model/definitions/multiattack';
import type { Budget } from '@module/model/definitions/vocabulary-5e';
import { activationsFor, budgetEachTurn, budgetFor, dnd5e2024 } from '@module/model/definitions/vocabulary-5e';
import type { AttackWay } from '@module/model/attribute-attacks';
import { evaluate } from '@module/model/evaluate';
import type { Casting, GrantOption } from '@module/model/grants';
import { grantOptions } from '@module/model/grants';
import { rulesOf } from '@module/model/rules';
import type { MultiattackPlan, Progress } from '@module/model/multiattack';
import { attacksLeftIn } from '@module/model/multiattack';
import type { Configuration, MachineInstance, Observation, Run } from '@module/model/runtime';
import { valueKey } from '@module/model/values';
import { isMultiattack } from './follow-multiattack';
import type { RecordedUse } from './record';
import { sameTurn } from './record';
import type { LatestUse, TurnInput } from './turn-state';
import { hostOf, MULTIATTACK_WAY } from './turn-state';

/*
 * Works out where a turn stands by letting the engine follow what was seen on the chart of the turn. It is to replace
 * `computeTurnState`, which works the same out with code of its own. Until then nothing uses it but the tests that compare the
 * two.
 */

/** Where a turn stands, by the charts alone. */
export interface FollowedTurn {
  /** The active nodes of the machine that `turn2024` makes. */
  active: Map<string, Activity>;
  /** The active nodes of `reaction2024`. */
  reaction: Map<string, Activity>;
  /** The IDs of the uses that the charts have no explanation for, beginning with the first that does not fit those before it. */
  unexplained: string[];
  /** What each attack can have been made with, by the ID of its use. None, if nothing explains it. */
  ways: Map<string, AttackWay[]>;
  /** The attacks left in an Attack action already begun. Absent, if there is none, or the number is not known. */
  attacksLeft?: { min: number; max: number };
  /** Whether the combatant is, or may be, carrying out its Multiattack in this turn, or has. */
  multiattackEngaged: boolean;
  /** What the combatant used last in the turn being taken now, whoever's that is. */
  latest?: LatestUse;
}

/** Something that an attack can have been made with. */
interface Origin {
  /** What guards read of it. */
  data: Record<string, unknown>;
  option?: GrantOption;
  part?: MultiattackPart;
}

/** What is known of a turn, and the charts to follow it on. They are the same each time that it is followed. */
interface Followed extends TurnInput {
  charts: { turn: MachineDefinition; reaction: MachineDefinition };
}

/** What comes of following a turn once. */
interface Pass {
  turn: Follower;
  reaction: Follower;
  unexplained: string[];
  /** What was tried for each attack or part of a Multiattack that has an explanation, by the ID of its use. */
  origins: Map<string, Origin[]>;
}

const RULES = rulesOf('2024');
const SELF = 'self';
/** The identifier dnd5e gives the feature. */
const SURGE = 'action-surge';
const ANY_CASTING: Casting = { costs: new Set(['action']), slotsLeft: true };

/** What nothing is made with that is not an attack, or is one that nothing explains. */
const NOT_AN_ATTACK = { grant: null, modifier: null, cost: null, inAttackAction: false, part: null, item: null };

/** Parts of a turn that nothing in chat shows. */
const UNSEEN = ['movement', 'interaction'];

const count = ({ values }: Configuration, path: string): number => Number(values[valueKey('self', path)]);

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
   * Let something happen, but only if the chart can explain it.
   * @param event - The ID of the event
   * @param data - What is known of it
   * @param alternatives - What may be the case besides
   * @returns Whether it could
   */
  accept(event: string, data: Record<string, unknown>, alternatives: Record<string, unknown>[]): boolean {
    const before = this.#run;
    if (alternatives.length > 0 && this.see(event, data, alternatives)) return true;
    this.#run = before;
    return false;
  }

  /** @returns Every way in which it can stand */
  get possible(): Configuration[] {
    return this.#instance?.possible ?? [];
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
    return Math.max(...this.possible.map(standing => count(standing, path)));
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
 * Tell whether all that a way to attack takes is known to be so.
 * @param option - The way
 * @param use - The attack
 * @param before - What was used before it
 * @returns Whether it is
 */
function isVerified(option: GrantOption, use: RecordedUse, before: readonly RecordedUse[]): boolean {
  const { grant, modifier } = option;
  const eventOf = ({ attack, turn, combatant }: RecordedUse): Record<string, unknown> => ({
    ...attack?.data,
    ownTurn: combatant === turn.combatant,
  });
  const event = eventOf(use);
  const holds = (unlock?: Record<string, unknown>): boolean =>
    [grant.allows, modifier?.when].every(
      condition => !condition || evaluate(condition, { event, ...(unlock && { unlock }) }) === true,
    );
  const { unlockedBy } = grant;
  if (!unlockedBy) return holds();
  return before
    .filter(({ kind }) => kind === 'attack')
    .map(eventOf)
    .some(unlock => evaluate(unlockedBy.when, { event: unlock }) === true && holds(unlock));
}

/**
 * Make the charts to follow a turn on.
 * @param input - What is known of it
 * @returns The charts
 */
function chartsFor(input: TurnInput): Followed['charts'] {
  const { uses, features, incapacitated = false, multiattack } = input;
  const { costs } = input.casting ?? ANY_CASTING;
  // What the character sheet lacks may still have been used, but not what takes a feature.
  const accessible = accessibleRegions({ features });
  if (uses.some(({ identifier }) => identifier === SURGE)) accessible.add('surge');
  return {
    turn: turn2024({ features }, { accessible, incapacitated, followed: { casting: { costs }, multiattack } }),
    reaction: followedReaction2024(incapacitated),
  };
}

/**
 * Follow a combatant's turn on its charts.
 * @param given - What is known
 * @returns Where it stands
 */
export function followTurn(given: TurnInput): FollowedTurn {
  const input: Followed = { ...given, charts: chartsFor(given) };
  const { current, now, multiattack: plan } = input;
  const { pass, uses } = bestOf(input);
  const { turn, reaction, unexplained } = pass;
  const ways = new Map(
    uses
      // Something else can be part of a Multiattack, such as a breath weapon.
      .filter(({ id, kind }) => kind === 'attack' || pass.origins.has(id))
      .map(use => [use.id, waysIn({ ...input, uses }, pass, use).ways]),
  );
  const latest = now && latestOf(input, now);

  const attacking = turn.possible.filter(({ active }) => active.includes('action.attacking'));
  const engaged = turn.possible.some(standing => count(standing, ROUTINE) >= 0);
  const left = attacking.map(standing => leftIn(standing, plan));
  const known = left.filter(attacks => attacks !== undefined);
  // Those that are over, or of which nothing more has to come, have nothing left.
  const isOpen = attacking.length === turn.possible.length;
  return {
    active: activeIn(turn, input),
    reaction: reaction.active,
    unexplained,
    ways,
    ...(current &&
      known.length > 0 &&
      known.length === left.length && {
        attacksLeft: {
          min: isOpen ? Math.min(...known.map(({ min }) => min)) : 0,
          max: Math.max(...known.map(({ max }) => max)),
        },
      }),
    multiattackEngaged:
      current && (engaged || (latest?.machine === 'turn' && latest.host.startsWith('action.multiattack.'))),
    ...(latest && { latest }),
  };
}

/**
 * Count the attacks left in an Attack action.
 * @param standing - One way in which the turn can stand
 * @param plan - What the combatant's Multiattack allows, if it has one
 * @returns The least that still have to be made for it to be complete, and the most that can be, or `undefined` if not known
 */
function leftIn(standing: Configuration, plan: MultiattackPlan | undefined): { min: number; max: number } | undefined {
  const progress = plan && progressIn(standing, plan);
  const most = count(standing, 'turn.attacks');
  return progress ? (attacksLeftIn(plan, progress) ?? undefined) : { min: most, max: most };
}

/**
 * Follow a turn in the order that explains the most.
 * @param input - What is known
 * @param pins - What to take single attacks to be made with, by the ID of the use
 * @returns What came of it, and the order
 */
function bestOf(input: Followed, pins?: ReadonlyMap<string, Origin>): { pass: Pass; uses: readonly RecordedUse[] } {
  const { uses } = input;
  const pass = follow(input, pins);
  const surge = uses.find(({ identifier }) => identifier === SURGE);
  if (!surge || pass.unexplained.length === 0) return { pass, uses };
  // Action Surge may only be clicked once its action is taken.
  const reordered = [surge, ...uses.filter(use => use !== surge)];
  const again = follow({ ...input, uses: reordered }, pins);
  return again.unexplained.length < pass.unexplained.length ? { pass: again, uses: reordered } : { pass, uses };
}

/**
 * Find what an attack can have been made with, given everything else that was done. Each is tried by itself.
 * @param input - What is known
 * @param pass - What came of following it
 * @param use - The attack
 * @returns What it can have been made with, and the parts of a Multiattack that it can have been
 */
function waysIn(input: Followed, pass: Pass, use: RecordedUse): { ways: AttackWay[]; parts: MultiattackPart[] } {
  const tried = pass.origins.get(use.id) ?? [];
  const explains = (assumed: Origin): boolean =>
    follow(input, new Map([[use.id, assumed]])).unexplained.join() === pass.unexplained.join();
  const fitting = tried.length < 2 ? tried : tried.filter(explains);
  const before = input.uses.slice(0, input.uses.indexOf(use));
  const parts = fitting.flatMap(({ part }) => part ?? []);
  return {
    parts,
    ways: [
      ...(parts.length > 0 ? [MULTIATTACK_WAY] : []),
      ...fitting.flatMap(({ option }): AttackWay[] => {
        if (!option) return [];
        const { grant, modifier } = option;
        return [
          {
            grant: grant.id,
            ...(modifier && { modifier: modifier.id }),
            cost: grant.cost,
            abilityModifier: grant.abilityModifier,
            verified: isVerified(option, use, before),
          },
        ];
      }),
    ],
  };
}

/**
 * Find what the combatant used last, and the state that it is carried out in.
 * @param input - What is known
 * @param now - The turn being taken now
 * @returns The use, or `undefined` if it did nothing in that turn, or only began a Multiattack
 */
function latestOf(input: Followed, now: NonNullable<TurnInput['now']>): LatestUse | undefined {
  const { uses, multiattack: plan } = input;
  const last = uses.at(-1);
  // A Multiattack is carried out in the attacks that follow, not in itself.
  if (!last || !sameTurn(last.turn, now) || (plan && isMultiattack(last))) return undefined;
  // Nothing is known yet of an attack that has only begun, but it can be told what it could be made with.
  const done: RecordedUse = last.kind === 'begun' ? { ...last, kind: last.attack ? 'attack' : 'use' } : last;
  const { pass, uses: ordered } = bestOf({ ...input, uses: [...uses.slice(0, -1), done] });
  const { ways, parts } = waysIn({ ...input, uses: ordered }, pass, done);
  if (!plan || parts.length === 0) return { use: last, ...hostOf(last, ways) };

  // It is made at the count that was left before it.
  const before = bestOf({ ...input, uses: uses.slice(0, -1) }).pass.turn.possible.flatMap(
    standing => progressIn(standing, plan) ?? [],
  );
  const hosts = parts.flatMap(({ routine, pool }) => {
    const left = before.filter(progress => progress.routine === routine).map(progress => progress.left[pool]);
    const whole = plan.routines[routine]?.pools[pool]?.count ?? null;
    return (left.length > 0 ? left : [whole])
      .filter((attacks): attacks is number | null => attacks !== 0 && attacks !== undefined)
      .map(attacks => poolState(routine, pool, attacks));
  });
  const [host = 'action.attacking'] = hosts;
  return {
    use: last,
    machine: 'turn',
    host,
    certainty: new Set(hosts).size > 1 || ways.length > 1 ? 'possible' : 'certain',
  };
}

/**
 * Read how far a Multiattack has got from what is counted.
 * @param standing - One way in which the turn can stand
 * @param plan - What the Multiattack allows
 * @returns That, or `undefined` if none is carried out
 */
function progressIn(standing: Configuration, plan: MultiattackPlan): Progress | undefined {
  const number = count(standing, ROUTINE);
  const routine = plan.routines[number];
  if (number === NO_ROUTINE || !routine) return undefined;
  const left = routine.pools.map((pool, position) =>
    pool.count === undefined ? null : count(standing, poolCount(number, position)),
  );
  return { routine: number, left, replaced: [] };
}

/**
 * Find the active nodes of the turn's machine.
 * @param turn - What followed the turn
 * @param input - What is known
 * @returns The nodes. Object interactions and movement are missing: nothing in chat shows them
 */
function activeIn(turn: Follower, input: TurnInput): Map<string, Activity> {
  const { features, capabilities, current, multiattack: plan } = input;
  const { active } = turn;
  for (const id of active.keys()) if (UNSEEN.some(part => id.startsWith(`${part}.`))) active.delete(id);
  if (!current) return active;

  const progress = turn.possible.flatMap(standing => {
    const found = standing.active.includes('action.attacking') && plan ? progressIn(standing, plan) : undefined;
    return plan && found ? [multiattackStates(plan, found)] : [];
  });
  for (const id of new Set(progress.flat())) {
    active.set(id, progress.every(states => states.includes(id)) ? 'certain' : 'possible');
  }
  // Whatever was seen to happen was possible, whatever the character sheet says. It just cannot be done again.
  const accessible = accessibleRegions({ features, capabilities });
  for (const { id } of conditionalRegions2024) {
    if (accessible.has(id)) continue;
    const spent = active.get(`${id}.spent`);
    for (const node of active.keys()) if (node.startsWith(`${id}.`) && node !== `${id}.spent`) active.delete(node);
    if (spent !== 'certain') active.set(`${id}.unavailable`, spent ?? 'certain');
  }
  return active;
}

/**
 * Tell what a use is to a Multiattack.
 * @param use - The use
 * @returns The ID of the item, or `undefined` if it cannot be part of one, such as a Bonus Action
 */
function itemOf(use: RecordedUse): string | null | undefined {
  const { activity, attack, activation } = use;
  if (activation && activation !== 'action') return undefined;
  const weapon = attack?.data['weapon'];
  return activity?.item.split('.').at(-1) ?? (typeof weapon === 'string' ? weapon : null);
}

/**
 * Follow a combatant's turn on its charts, in the order in which things were seen.
 * @param input - What is known
 * @param pins - What to take single attacks to be made with, by the ID of the use
 * @returns What came of it
 */
function follow(input: Followed, pins?: ReadonlyMap<string, Origin>): Pass {
  const { uses, features, recorded, current, continued, incapacitated = false, multiattack: plan } = input;
  const { slotsLeft } = input.casting ?? ANY_CASTING;
  const options = grantOptions(RULES, features);
  const parts = plan ? multiattackParts(plan) : [];
  const origins = new Map<string, Origin[]>();
  const surged = uses.some(({ identifier }) => identifier === SURGE);
  let reactionsLeft = 1;
  const surroundings = (now: boolean): Omit<Surroundings, 'definitions'> => ({
    hasStatus: () => now && incapacitated,
    read: (_actor, path) => {
      if (path === 'reaction') return reactionsLeft;
      return path === 'spellSlots' ? Number(!now || slotsLeft) : undefined;
    },
  });
  const reaction = new Follower(input.charts.reaction, surroundings(false));
  const turn = new Follower(input.charts.turn, surroundings(false));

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
    const ways = waysOf(use, options).map((option): Origin => {
      const { grant, modifier } = option;
      const { id, cost, partOfAttackAction } = grant;
      return {
        data: { grant: id, modifier: modifier?.id ?? 'none', cost, inAttackAction: partOfAttackAction },
        option,
      };
    });
    const data = { ...seen.data, ...NOT_AN_ATTACK };
    // Of all that it could be, it is taken to be part of a Multiattack before anything else.
    const inMultiattack = partsOf(use);
    const ordinary = ways.filter(({ option }) => option?.grant.id === 'attack-action');
    const tries = [...(inMultiattack.length > 0 ? [[...inMultiattack, ...ordinary]] : []), ways];
    const pinned = pins?.get(use.id);
    const reactions = (pinned ? [pinned] : ways).filter(({ option }) => option?.grant.cost === 'reaction');
    if (reactions.length > 0 && spend('reaction')) {
      origins.set(use.id, reactions);
      turn.see('roll.attack', { ...data, grant: 'reaction', cost: 'reaction' });
      return true;
    }
    for (const assumptions of pinned ? [[pinned]] : tries) {
      const alternatives = assumptions.map(({ data: assumed }) => assumed);
      if (!turn.accept('roll.attack', data, alternatives)) continue;
      origins.set(use.id, assumptions);
      return true;
    }
    return turn.see('roll.attack', data);
  };
  const partsOf = (use: RecordedUse): Origin[] => {
    const item = use.combatant === use.turn.combatant ? itemOf(use) : undefined;
    if (item === undefined) return [];
    return parts
      .filter(({ items }) => (items ? items.some(({ ids }) => ids.includes(item ?? '')) : use.attack))
      .map(part => ({ data: { grant: 'multiattack', part: part.id, item }, part }));
  };
  const asMultiattack = (use: RecordedUse): boolean => {
    const { identifier, spellSlot: spellSlotUsed } = use;
    const data = { ...NOT_AN_ATTACK, activation: null, identifier, spellSlotUsed };
    if (plan && isMultiattack(use)) {
      return turn.accept(
        'activity.use',
        data,
        plan.routines.map((_routine, position) => ({ part: `${position}` })),
      );
    }
    const found = partsOf(use);
    if (
      !turn.accept(
        'activity.use',
        data,
        found.map(({ data: assumed }) => assumed),
      )
    )
      return false;
    origins.set(use.id, found);
    return true;
  };

  turn.see('turn.start');
  if (continued) spend(continued);
  const unexplained = uses.filter(use => {
    const ownTurn = use.combatant === use.turn.combatant;
    if (!ownTurn) turn.see('turn.end');
    if (use.kind === 'begun') return false;
    if (use.kind === 'attack') return !attack(use);
    if (ownTurn && asMultiattack(use)) return false;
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

  return { turn, reaction, unexplained: unexplained.map(({ id }) => id), origins };
}
