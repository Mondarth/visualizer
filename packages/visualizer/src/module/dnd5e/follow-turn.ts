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
import { activationsFor, budgetFor, dnd5e2024, eachBudget } from '@module/model/definitions/vocabulary-5e';
import { evaluate } from '@module/model/evaluate';
import type { Casting, GrantOption } from '@module/model/grants';
import { grantOptions, grantsIn } from '@module/model/grants';
import { rules2024 } from '@module/model/definitions/rules-2024';
import { withTransitions } from '@module/model/rule-sets';
import type { MultiattackPlan, Progress } from '@module/model/multiattack';
import { attacksLeftIn } from '@module/model/multiattack';
import type { Configuration, MachineInstance, Observation, Run } from '@module/model/runtime';
import { valueKey } from '@module/model/values';
import type { RecordedUse } from '@module/live/record';
import { inOwnTurn, sameTurn } from '@module/live/record';
import type { AttackWay, LatestUse, Spent, TurnInput, TurnState } from './turn-state';
import { costOf, hostOf, isMultiattack, MULTIATTACK_WAY } from './turn-state';

/*
 * Works out where a turn stands by letting the engine follow what was seen on the chart of the turn.
 */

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
  /** Where the charts stood before each use, by its ID. */
  moments: Map<string, Moment>;
}

/** Where the charts of a turn stand. */
interface Moment {
  turn: Run;
  reaction: Run;
}

const RULES = rules2024;
const GRANTS = grantsIn(RULES);
const SELF = 'self';
/** Whoever else takes a turn. */
const OTHER = 'other';
/** The identifier dnd5e gives the feature. */
const SURGE = 'action-surge';
const ANY_CASTING: Casting = { costs: new Set(['action']), slotsLeft: true };

/** What nothing is made with that is not an attack, or is one that nothing explains. */
const NOT_AN_ATTACK = { grant: null, modifier: null, cost: null, inAttackAction: false, part: null, item: null };

/** Parts of a turn that nothing in chat shows. */
const UNSEEN = ['movement', 'interaction'];

const count = ({ values }: Configuration, path: string): number => Number(values[valueKey('self', path)]);

/**
 * Keep what may have come of something that can have gone in two ways.
 * @param one - What came of it one way
 * @param other - What came of it the other way
 * @returns The first, with every way in which either can stand
 */
const either = (one: Run, other: Run): Run => ({
  instances: one.instances.map((instance, position) => {
    const all = [...instance.possible, ...(other.instances[position]?.possible ?? [])];
    return { ...instance, possible: [...new Map(all.map(standing => [JSON.stringify(standing), standing])).values()] };
  }),
});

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

  /** @returns Where it stands. It can be taken back to that */
  get run(): Run {
    return this.#run;
  }

  set run(run: Run) {
    this.#run = run;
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
   * @param subject - Who does it
   * @returns Whether the chart explains it
   */
  see(
    event: string,
    data: Record<string, unknown> = {},
    alternatives: Record<string, unknown>[] = [],
    subject = SELF,
  ): boolean {
    const before = this.#instance?.trace.length ?? 0;
    const observation: Observation = {
      event,
      subject,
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
 * Tell whether an attack is paid for with one of the budgets of a turn. Legendary actions, lair actions and the like have their own.
 * @param use - The attack
 * @returns Whether it is
 */
const hasBudget = (use: RecordedUse): boolean => use.activation === null || budgetFor(use.activation) !== undefined;

/**
 * Find what an attack can have been made with, as far as that does not depend on those before it.
 * @param use - The attack
 * @param options - The ways to attack that the combatant has
 * @returns The ways
 */
function waysOf(use: RecordedUse, options: readonly GrantOption[]): GrantOption[] {
  const { data = {}, recorded } = use.attack ?? {};
  const event = { ...data, ownTurn: inOwnTurn(use) };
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
  const eventOf = (made: RecordedUse): Record<string, unknown> => ({ ...made.attack?.data, ownTurn: inOwnTurn(made) });
  const event = eventOf(use);
  const holds = (unlock?: Record<string, unknown>): boolean =>
    [grant.allows, modifier?.when].every(
      condition => !condition || evaluate(condition, { event, ...(unlock && { unlock }) }) === true,
    );
  const { unlockedBy } = grant;
  if (!unlockedBy) return holds();
  return before
    .filter(({ kind, turn }) => kind === 'attack' && sameTurn(turn, use.turn))
    .map(eventOf)
    .some(unlock => evaluate(unlockedBy.when, { event: unlock }) === true && holds(unlock));
}

/**
 * Tell whether a combatant took an additional action in its turn.
 * @param uses - What it did
 * @returns Whether it did
 */
const hasSurged = (uses: readonly RecordedUse[]): boolean =>
  uses.some(use => use.identifier === SURGE && inOwnTurn(use));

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
  if (hasSurged(uses)) accessible.add('surge');
  return {
    turn: withTransitions(
      turn2024({ features }, { accessible, incapacitated, followed: { casting: { costs }, multiattack } }),
      input.added,
    ),
    reaction: followedReaction2024(incapacitated, features, input.amounts?.reaction),
  };
}

/**
 * Work out where a combatant's turn stands, by following on its charts what it was seen to do.
 * @param given - What is known
 * @returns The state of its turn
 */
export function followTurn(given: TurnInput): TurnState {
  const input: Followed = { ...given, charts: chartsFor(given) };
  const { current, now, multiattack: plan, incapacitated = false } = input;
  const { pass, uses: ordered } = bestOf(input);
  const { turn, reaction, unexplained } = pass;
  const waysTo = (use: RecordedUse): { ways?: AttackWay[] } => {
    const isAttack = use.kind === 'attack' && hasBudget(use);
    // Something else can be part of a Multiattack, such as a breath weapon.
    return isAttack || pass.origins.has(use.id) ? { ways: waysIn({ ...input, uses: ordered }, pass, use).ways } : {};
  };
  const latest = now && latestOf({ ...input, uses: ordered }, pass, given.uses.at(-1), now);
  const budgets = budgetsIn(pass, input);
  const accessible = accessibleIn(pass, input, budgets, latest);
  const active = activeIn(turn, input, accessible);

  const attacking = turn.possible.filter(standing => standing.active.includes('action.attacking'));
  const engaged = turn.possible.some(standing => count(standing, ROUTINE) >= 0);
  const left = attacking.map(standing => leftIn(standing, plan));
  const known = left.filter(attacks => attacks !== undefined);
  // Those that are over, or of which nothing more has to come, have nothing left.
  const isOpen = attacking.length === turn.possible.length;
  return {
    active,
    reaction: reaction.active,
    unexplained,
    budgets,
    incapacitated,
    accessible,
    slot: slotIn(active, input),
    extras: current ? extrasIn(active, input) : [],
    uses: given.uses.map(use => ({ ...use, ownTurn: inOwnTurn(use), ...waysTo(use) })),
    attacksUncounted: known.length < left.length,
    ...(known.length > 0 &&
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
 * Read from the charts what was spent.
 * @param pass - What came of following the turn
 * @param input - What is known of it
 * @returns The least and most of each budget
 */
function budgetsIn(pass: Pass, input: TurnInput): Record<Budget, Spent> {
  const { turn, reaction, unexplained } = pass;
  const { uses, recorded, amounts = {} } = input;
  // What there was nothing left for was spent all the same.
  const over = uses
    .filter(({ id, kind }) => kind === 'use' && unexplained.includes(id))
    .map(use => costOf(use))
    .filter(cost => cost !== undefined);
  return eachBudget((budget, usual) => {
    const amount = amounts[budget] ?? usual;
    const counter = dnd5e2024.budgets.find(({ id }) => id === budget)?.counter ?? budget;
    const of = budget === 'action' && hasSurged(uses) ? amount + 1 : amount;
    const left = (budget === 'reaction' ? reaction : turn).possible.map(standing => count(standing, counter));
    const more = over.filter(cost => cost === budget).length;
    const min = Math.max(of - Math.max(...left) + more, recorded[budget] ?? 0);
    return { min, max: Math.max(min, of - Math.min(...left) + more), of };
  });
}

/**
 * Find what the combatant can use. Whatever was seen to happen was possible, whatever the character sheet says.
 * @param pass - What came of following the turn
 * @param input - What is known of it
 * @param budgets - What was spent
 * @param latest - What it used last
 * @returns The conditional regions of the turn
 */
function accessibleIn(
  pass: Pass,
  input: TurnInput,
  budgets: Record<Budget, Spent>,
  latest: LatestUse | undefined,
): Set<string> {
  const { features, capabilities, uses } = input;
  const accessible = accessibleRegions({ features, capabilities });
  const host = latest?.machine === 'turn' ? latest.host : '';
  const seen = pass.turn.active;
  for (const { id } of conditionalRegions2024) {
    if (seen.has(`${id}.spent`) || host.startsWith(`${id}.`)) accessible.add(id);
  }
  // These show in another's turn too, in which the chart of the turn only waits.
  if (budgets.bonusAction.max > 0) accessible.add('bonus');
  if (uses.some(({ spellSlot }) => spellSlot)) accessible.add('slot');
  if (hasSurged(uses)) accessible.add('surge');
  return accessible;
}

/**
 * Find how the one spell with a slot stands.
 * @param active - The active nodes of the turn's machine
 * @param input - What is known of the turn
 * @returns That. In another's turn there is no more to it than what the combatant has
 */
function slotIn(active: ReadonlyMap<string, Activity>, input: TurnInput): TurnState['slot'] {
  const { uses, current, incapacitated, casting = ANY_CASTING } = input;
  if (uses.some(use => use.spellSlot && inOwnTurn(use))) return 'spent';
  if (!current) return incapacitated || !casting.slotsLeft ? 'unavailable' : 'available';
  if (!active.has('slot.available')) return 'unavailable';
  return active.get('slot.available') === 'certain' ? 'available' : 'possible';
}

/**
 * Find the extra attacks that could be made now, or have been.
 * @param active - The active nodes of the turn's machine
 * @param input - What is known of the turn
 * @returns Those that the combatant has
 */
function extrasIn(active: ReadonlyMap<string, Activity>, input: TurnInput): TurnState['extras'] {
  const held = new Set(grantOptions(RULES, input.features).map(({ grant }) => grant.id));
  return GRANTS.filter(({ id, unlockedBy }) => unlockedBy && held.has(id)).flatMap(({ id }) => {
    const state = (['spent', 'available'] as const).find(name => active.has(`grant.${id}.${name}`));
    const certainty = state && active.get(`grant.${id}.${state}`);
    return certainty ? [{ grant: id, state, certainty }] : [];
  });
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
 * @returns What came of it, and the order
 */
function bestOf(input: Followed): { pass: Pass; uses: readonly RecordedUse[] } {
  const { uses } = input;
  const pass = follow(input);
  const surge = uses.find(({ identifier }) => identifier === SURGE);
  if (!surge || pass.unexplained.length === 0) return { pass, uses };
  // Action Surge may only be clicked once its action is taken.
  const reordered = [surge, ...uses.filter(use => use !== surge)];
  const again = follow({ ...input, uses: reordered });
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
  const fitting = tried.length < 2 ? tried : tried.filter(assumed => fits(input, pass, use, assumed));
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
 * @param input - What is known, in the order in which it was followed
 * @param seen - What came of following it
 * @param last - What was used last
 * @param now - The turn being taken now
 * @returns The use, or `undefined` if it did nothing in that turn, or only began a Multiattack
 */
function latestOf(
  input: Followed,
  seen: Pass,
  last: RecordedUse | undefined,
  now: NonNullable<TurnInput['now']>,
): LatestUse | undefined {
  const { uses, multiattack: plan } = input;
  // A Multiattack is carried out in the attacks that follow, not in itself.
  if (!last || !sameTurn(last.turn, now) || (plan && isMultiattack(last))) return undefined;
  let done = last;
  let following = { pass: seen, uses };
  if (last.kind === 'begun') {
    // Nothing is known yet of an attack that has only begun, but it can be told what it could be made with.
    done = { ...last, kind: last.attack ? 'attack' : 'use' };
    following = bestOf({ ...input, uses: uses.map(use => (use === last ? done : use)) });
  }
  const { pass } = following;
  const { ways, parts } = waysIn({ ...input, uses: following.uses }, pass, done);
  if (!plan || parts.length === 0) return { use: last, ...hostOf(last, ways) };

  // It is made at the count that was left before it.
  const standings = pass.moments.get(done.id)?.turn.instances[0]?.possible ?? [];
  const before = standings.flatMap(standing => progressIn(standing, plan) ?? []);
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
  return { routine: number, left };
}

/**
 * Find the active nodes of the turn's machine.
 * @param turn - What followed the turn
 * @param input - What is known
 * @param accessible - The regions that the combatant can use
 * @returns The nodes. Object interactions and movement are missing: nothing in chat shows them
 */
function activeIn(turn: Follower, input: TurnInput, accessible: ReadonlySet<string>): Map<string, Activity> {
  const { current, multiattack: plan } = input;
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
  for (const { id } of conditionalRegions2024) {
    if (accessible.has(id)) continue;
    for (const node of active.keys()) if (node.startsWith(`${id}.`)) active.delete(node);
    active.set(`${id}.unavailable`, 'certain');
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

/** Follows a combatant's turn on its charts, one use after the other. */
class Following {
  readonly turn: Follower;
  readonly reaction: Follower;
  /** What was tried for each attack or part of a Multiattack that has an explanation, by the ID of its use. */
  readonly origins = new Map<string, Origin[]>();
  readonly #input: Followed;
  readonly #options: readonly GrantOption[];
  readonly #parts: readonly MultiattackPart[];
  #reactionsLeft = 1;

  constructor(input: Followed) {
    const { charts, features, multiattack } = input;
    this.#input = input;
    this.#options = grantOptions(RULES, features);
    this.#parts = multiattack ? multiattackParts(multiattack) : [];
    this.reaction = new Follower(charts.reaction, this.#surroundings(false));
    this.turn = new Follower(charts.turn, this.#surroundings(false));
  }

  get moment(): Moment {
    return { turn: this.turn.run, reaction: this.reaction.run };
  }

  set moment({ turn, reaction }: Moment) {
    this.turn.run = turn;
    this.reaction.run = reaction;
  }

  /** Begins the turn. */
  begin(): void {
    const { continued, events = [] } = this.#input;
    this.turn.see('turn.start');
    if (continued) this.#spend(continued);
    // What they lead to does not depend on what was used, nor the other way round.
    for (const event of events) this.turn.see(event);
  }

  /**
   * Let something be used.
   * @param position - Which use it is
   * @param pinned - What to take an attack to be made with. Whatever it can be, if left out
   * @returns Whether the charts explain it
   */
  see(position: number, pinned?: Origin): boolean {
    const { uses } = this.#input;
    const use = uses[position];
    if (!use) return true;
    const ownTurn = inOwnTurn(use);
    const before = uses[position - 1]?.turn;
    if (before && !sameTurn(before, use.turn)) this.reaction.see('turn.end', {}, [], OTHER);
    if (!ownTurn) this.turn.see('turn.end');
    if (use.kind === 'begun') return true;
    if (use.kind === 'attack') return this.#attack(use, pinned);
    return (ownTurn && this.#asMultiattack(use, pinned)) || this.#spend(costOf(use), use);
  }

  /** Takes account of what holds now, and of what else is known to be spent. */
  settle(): void {
    const { uses, recorded, current, amounts = {} } = this.#input;
    if (!current) this.turn.see('turn.end');
    const surged = hasSurged(uses);
    const left = dnd5e2024.budgets.flatMap(({ id, counter, amount: usual }) => {
      const spent = recorded[id];
      const amount = amounts[id] ?? usual;
      const total = id === 'action' && surged ? amount + 1 : amount;
      return spent === undefined ? [] : [[counter, Math.max(0, total - spent)] as const];
    });
    const most = Object.fromEntries(left);
    this.reaction.settle(this.#surroundings(true), most);
    this.#reactionsLeft = this.reaction.most('turn.reactions');
    this.turn.settle(this.#surroundings(true), most);
  }

  /**
   * Say what the charts can read besides what they count.
   * @param now - Whether to go by what holds now. Whatever was done could be done, if not
   * @returns The means to read it
   */
  #surroundings(now: boolean): Omit<Surroundings, 'definitions'> {
    const { incapacitated = false, casting = ANY_CASTING } = this.#input;
    return {
      hasStatus: () => now && incapacitated,
      read: (_actor, path) => {
        if (path === 'reaction') return this.#reactionsLeft;
        return path === 'spellSlots' ? Number(!now || casting.slotsLeft) : undefined;
      },
    };
  }

  #spend(budget: Budget | undefined, use?: RecordedUse): boolean {
    const data = {
      ...NOT_AN_ATTACK,
      activation: (budget && activationsFor(budget)[0]) ?? null,
      identifier: use?.identifier ?? '',
      spellSlotUsed: use?.spellSlot ?? false,
    };
    // Each of the two hears it, as something with a slot can cost a Reaction.
    const seen = [this.turn.see('activity.use', data), this.reaction.see('activity.use', data)];
    return budget === undefined || seen.includes(true);
  }

  #attack(use: RecordedUse, pinned: Origin | undefined): boolean {
    const { attack: seen } = use;
    if (!seen || !hasBudget(use)) return true;
    // What costs a monster a Bonus Action is not its Attack action, which would rule out its Multiattack.
    const isElse = this.#parts.length > 0 && use.activation === 'bonus';
    const fitting = waysOf(use, this.#options).filter(({ grant }) => !isElse || grant.id !== 'attack-action');
    const ways = fitting.map((option): Origin => {
      const { grant, modifier } = option;
      const { id, cost, partOfAttackAction } = grant;
      return {
        data: { grant: id, modifier: modifier?.id ?? 'none', cost, inAttackAction: partOfAttackAction },
        option,
      };
    });
    const data = { ...seen.data, ...NOT_AN_ATTACK };
    // Of all that it could be, it is taken to be part of a Multiattack before anything else.
    const inMultiattack = this.#partsOf(use);
    const ordinary = ways.filter(({ option }) => option?.grant.id === 'attack-action');
    const tries = [...(inMultiattack.length > 0 ? [[...inMultiattack, ...ordinary]] : []), ways];
    const reactions = (pinned ? [pinned] : ways).filter(({ option }) => option?.grant.cost === 'reaction');
    const before = this.reaction.run;
    if (reactions.length > 0 && this.#spend('reaction')) {
      for (const chart of [this.turn, this.reaction]) {
        chart.see('roll.attack', { ...data, grant: 'reaction', cost: 'reaction' });
      }
      const paid = this.reaction.run;
      // Even with a Reaction left, it may be an extra attack that the one before allowed.
      const free = pinned ? [] : ways.filter(({ option }) => option?.grant.cost !== 'reaction');
      this.reaction.run = before;
      const isEither = this.reaction.accept(
        'roll.attack',
        data,
        free.map(({ data: assumed }) => assumed),
      );
      this.reaction.run = isEither ? either(paid, this.reaction.run) : paid;
      this.origins.set(use.id, isEither ? [...reactions, ...free] : reactions);
      return true;
    }
    const machine = inOwnTurn(use) ? this.turn : this.reaction;
    for (const assumptions of pinned ? [[pinned]] : tries) {
      const alternatives = assumptions.map(({ data: assumed }) => assumed);
      if (!machine.accept('roll.attack', data, alternatives)) continue;
      this.origins.set(use.id, assumptions);
      return true;
    }
    return this.turn.see('roll.attack', data);
  }

  #partsOf(use: RecordedUse): Origin[] {
    const item = inOwnTurn(use) ? itemOf(use) : undefined;
    if (item === undefined) return [];
    return this.#parts
      .filter(({ items }) => (items ? items.some(({ ids }) => ids.includes(item ?? '')) : use.attack))
      .map(part => ({ data: { grant: 'multiattack', part: part.id, item }, part }));
  }

  #asMultiattack(use: RecordedUse, pinned: Origin | undefined): boolean {
    const { multiattack: plan } = this.#input;
    const { identifier, spellSlot: spellSlotUsed } = use;
    const data = { ...NOT_AN_ATTACK, activation: null, identifier, spellSlotUsed };
    if (plan && isMultiattack(use)) {
      const routines = plan.routines.map((_routine, position) => ({ part: `${position}` }));
      return this.turn.accept('activity.use', data, routines);
    }
    const found = pinned ? [pinned] : this.#partsOf(use);
    const alternatives = found.map(({ data: assumed }) => assumed);
    if (!this.turn.accept('activity.use', data, alternatives)) return false;
    this.origins.set(use.id, found);
    return true;
  }
}

/**
 * Follow a combatant's turn on its charts, in the order in which things were seen.
 * @param input - What is known
 * @returns What came of it
 */
function follow(input: Followed): Pass {
  const following = new Following(input);
  const moments = new Map<string, Moment>();
  following.begin();
  const unexplained = input.uses.filter(({ id }, position) => {
    moments.set(id, following.moment);
    return !following.see(position);
  });
  following.settle();
  const { turn, reaction, origins } = following;
  return { turn, reaction, unexplained: unexplained.map(({ id }) => id), origins, moments };
}

/**
 * Tell whether an attack can have been made with something, given everything else that was done.
 * @param input - What is known
 * @param pass - What came of following it
 * @param use - The attack
 * @param assumed - What it is taken to be made with
 * @returns Whether that leaves nothing else unexplained
 */
function fits(input: Followed, pass: Pass, use: RecordedUse, assumed: Origin): boolean {
  const moment = pass.moments.get(use.id);
  const following = new Following(input);
  // What was done before it is as it was.
  if (moment) following.moment = moment;
  const first = input.uses.indexOf(use);
  return input.uses.slice(first).every(({ id }, offset) => {
    const isExplained = following.see(first + offset, offset === 0 ? assumed : undefined);
    return isExplained !== pass.unexplained.includes(id);
  });
}
