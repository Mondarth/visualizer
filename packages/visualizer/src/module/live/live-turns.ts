import { createSubscriber } from 'svelte/reactivity';

import type { FactContext, Info } from '@module/api/documents';
import type { GameSystem } from '@module/api/game-system';
import { currentSystem, damageTypeName, machinesOf } from '@module/api/systems';
import type { AccessControl } from '@module/access/access';
import { accessControl, canView } from '@module/access/access';
import { localize } from '@module/lib/localize';
import { nameOfDocument } from '@module/lib/names';
import { log } from '@module/lib/logger';
import type { MachineDefinition } from '@module/model/definition';
import { reactionChart, turn2024 } from '@module/model/definitions/turn-2024';
import type { Progress } from '@module/model/definitions/long-action';
import { progressOf } from '@module/model/definitions/long-action';
import type { Fact } from '@module/model/facts';
import { activeRuleSets } from '@module/house-rules/settings';
import type { RuleSet } from '@module/model/rule-sets';
import { amountsUnder, transitionsUnder, withTransitions } from '@module/model/rule-sets';
import type { Budget } from '@module/model/definitions/vocabulary-5e';
import { eachBudget } from '@module/model/definitions/vocabulary-5e';
import type { Run } from '@module/model/runtime';
import type { OutsideRules } from '@module/outside/rules';
import { actionsSpent, spendingOf } from '@module/outside/rules';
import type { RulesControl } from '@module/outside/settings';
import { readOutsideRules, rulesControl } from '@module/outside/settings';
import type { Comparisons } from '@module/compare/comparisons';
import type { Mark, Words } from '@module/compare/marks';
import { marksOf } from '@module/compare/marks';
import type { RecordStore } from './ports';
import type { CombatRecord, RecordedSpending, RecordedUse } from './record';
import { emptyRecord, NO_TURN, OUTSIDE, sinceLatestTurn } from './record';
import { followTurn } from './follow-turn';
import type { LatestUse, TurnInput, TurnState } from './turn-state';

export interface CombatantView {
  id: string;
  /** The ID of its actor, which the tokens of one actor share. */
  actor: string;
  name: string;
  /** Whether it is this combatant's turn. */
  current: boolean;
  state: TurnState;
  /** The names of the targets of each use, by its ID. Only for a GM: players may not know them all. */
  targets: Map<string, string[]>;
  /** Who may see its turn, for a GM to decide. */
  access?: AccessControl;
  /** What it used last in the turn being taken now. */
  latest?: LatestUse & {
    /** The machines of the activity, the source's own first. The same promise each time. None, if it may not be shown. */
    machines: Promise<readonly MachineDefinition[]>;
    /** Where they stand, if somebody is there to run them. */
    run?: Run;
  };
  /** The action that it is taking several turns for. Without a name, if this user may not know it. */
  longAction?: Progress & { name?: string };
  /** The machine of its turn, with only what it can use. The same object for as long as that stays the same. */
  machine: MachineDefinition;
  /** That with what it cannot use, too. */
  wholeMachine: MachineDefinition;
  /** The machine of its Reaction. */
  reactionMachine: MachineDefinition;
  /** Say how something that matters to a state stands now. */
  inform: (fact: Fact) => Info[];
  /** Find what was unexpected about a use, by its card. Nothing for a player. */
  marksOn: MarksOn;
}

/** Finds the marks for the machines of something that was used, by its card. */
export type MarksOn = (card: string, machines: readonly MachineDefinition[]) => ReadonlyMap<string, Mark>;

/** Something that somebody used. */
export interface UseView {
  /** The name of whoever did it. */
  name: string;
  use: RecordedUse;
  /** The names of the targets. Only for a GM: players may not know them all. */
  targets: string[];
  /** The machines of the activity, the source's own first. The same promise each time. None, if it may not be shown. */
  machines: Promise<readonly MachineDefinition[]>;
  /** Where they stand, if somebody is there to run them. */
  run?: Run;
  /** Find what was unexpected about it. Nothing for a player. */
  marksOn: MarksOn;
}

/** What came of something that was used, and lasts beyond it, such as Concentration. */
export interface LastingView {
  /** Identifies the use. */
  id: string;
  /** The name of whoever used it. */
  name: string;
  /** What was used. */
  title: string;
  /** The names of whoever it lasts on. Only for a GM: players may not know them all. */
  targets: string[];
  /** The machines of the activity, the source's own first. The same promise each time. */
  machines: Promise<readonly MachineDefinition[]>;
  /** Where they stand. */
  run: Run;
  /** How far it has got, if it takes several turns. */
  longAction?: Progress;
  /** Whether it is made to wait for the last of them. */
  held: boolean;
  /** Whether all of it has ended. */
  over: boolean;
  /** Finds what was unexpected about it. Nothing for a player. */
  marks: (machines: readonly MachineDefinition[]) => ReadonlyMap<string, Mark>;
}

/** What the GM allows outside combat. */
export interface OutsideRulesView {
  rules: OutsideRules;
  /** How many Actions actors spent of a limit, as far as this user may see it. */
  spent: { actor: string; name: string; actions: number }[];
  /** For a GM to change the rules. */
  control?: RulesControl;
}

export interface LiveView {
  /** The round, or 0 if no combat has started. */
  round: number;
  /** Whether somebody is there to keep the record. */
  recording: boolean;
  /** Whether what happens is compared with what was expected, for this user. */
  comparing: boolean;
  /** The change sets that are on. */
  houseRules: RuleSet[];
  /** Whether uses from before the record began may be missing. */
  partial: boolean;
  /** The combatants this user may see, in turn order. */
  combatants: CombatantView[];
  /** What those who take no part in the combat did last, as far as this user may see it. */
  outside: UseView[];
  outsideRules: OutsideRulesView;
  /** What each actor used last, in combat or outside it, as far as this user may see it. The most recent first. */
  tracked: UseView[];
  /** What lasts of what was used, or did until recently, as far as this user may see it. The most recent first. */
  lasting: LastingView[];
}

const NOTHING: Promise<readonly MachineDefinition[]> = Promise.resolve([]);

const SHOWN_BY = [
  'createCombat',
  'updateCombat',
  'deleteCombat',
  'createCombatant',
  'updateCombatant',
  'deleteCombatant',
  'updateActor',
  'createActiveEffect',
  'updateActiveEffect',
  'deleteActiveEffect',
  'createItem',
  'updateItem',
  'deleteItem',
  'userConnected',
  'createSetting',
  'updateSetting',
  'deleteChatMessage',
] as const;

/**
 * Add up what several sources know to be spent. They count the same things, so the highest applies.
 * @param spending - What each knows
 * @returns The most of each budget
 */
function highest(spending: RecordedSpending[]): Partial<Record<Budget, number>> {
  return eachBudget(budget => Math.max(0, ...spending.map(({ budgets }) => budgets[budget] ?? 0)));
}

/**
 * Find the names of tokens.
 * @param uuids - Their UUIDs
 * @returns The names of those that exist, for a GM. Players may not know them all
 */
const namesOf = (uuids: readonly string[]): string[] =>
  game.user?.isGM ? uuids.flatMap(uuid => (fromUuidSync(uuid) as { name?: string } | null)?.name ?? []) : [];

/**
 * Find the action that a combatant is taking several turns for.
 * @param record - The record of the combat
 * @param combatant - The ID of the combatant
 * @param actor - The UUID of its actor
 * @returns What to show of it, and whether it took the Action of the latest turn after having begun in an earlier one. Nothing,
 * if there is none, or it was over before that turn
 */
function longActionIn(
  record: CombatRecord,
  combatant: string,
  actor: string | null,
): { view: Progress & { name?: string }; continued: boolean } | undefined {
  const latest = record.turns.findLast(turn => turn.combatant === combatant)?.round;
  for (const { actor: owner, round, run, activity, card, casting } of record.runs.toReversed()) {
    const progress = owner === actor ? progressOf(run) : undefined;
    if (!progress) continue;
    const { taken, underway, abandoned } = progress;
    // It takes the Action of one turn each round.
    const paid = round + taken - 1 === latest && !abandoned;
    if (!underway && !paid) continue;
    // The turn it is used in shows that by itself: the first, or the last if it was made to wait for that.
    const isUsed = casting === undefined ? taken === 1 : record.uses.some(use => use.card === card);
    const item = fromUuidSync(activity.item) as { name?: string } | null;
    const name = canView(item) ? item?.name : undefined;
    return { view: { ...progress, ...(name !== undefined && { name }) }, continued: paid && !isUsed };
  }
  return undefined;
}

const WORDS: Words = { text: localize, nameOf: nameOfDocument, typeOf: damageTypeName };

/** Shows the turns of the combat being viewed and what is done outside it, from their records and nothing else. */
export class LiveTurns {
  readonly #store: RecordStore;
  readonly #marksOn: MarksOn;
  readonly #access = new WeakMap<object, AccessControl>();
  /** By where they are shown. */
  readonly #activities = new Map<string, { used: string; machines: Promise<readonly MachineDefinition[]> }>();
  readonly #machines = new Map<string, MachineDefinition>();
  /** Where each combatant's turn stands, by its ID, with what that was worked out from. */
  readonly #turns = new Map<string, { from: string; state: TurnState }>();
  /** What all of that was worked out with. */
  #system: GameSystem | undefined;
  readonly #subscribe = createSubscriber(update => {
    const hooks = SHOWN_BY.map(hook => [hook, Hooks.on(hook, update)] as const);
    return () => {
      for (const [hook, id] of hooks) Hooks.off(hook, id);
    };
  });

  /**
   * Create the view.
   * @param store - Holds the records
   * @param comparisons - Compare what happens with what was expected
   */
  constructor(store: RecordStore, comparisons: Pick<Comparisons, 'of'>) {
    this.#store = store;
    this.#marksOn = (card, machines) => marksOf(comparisons.of(card), machines, WORDS);
  }

  /**
   * Read the current state. Whatever does so in a Svelte component or effect is told when it changes.
   * @returns What to show
   */
  read(): LiveView {
    this.#subscribe();
    const system = this.#systemNow();
    const { combat } = game;
    const recording = Boolean(game.users?.activeGM);
    const record = this.#store.read(combat?.id ?? '') ?? emptyRecord();
    const outside = this.#readOutside(record);
    const outsideRules = this.#readRules();
    const tracked = this.#readTracked(record, outside);
    const lasting = this.#readLasting(record);
    const houseRules = activeRuleSets();
    const changed = amountsUnder(houseRules);
    const added = transitionsUnder(houseRules, 'turn-2024');
    const amounts = Object.fromEntries(Object.entries(changed).map(([id, { amount }]) => [id, amount])) as Partial<
      Record<Budget, number>
    >;
    const always = {
      houseRules,
      recording,
      comparing: game.user?.isGM === true,
      outside,
      outsideRules,
      tracked,
      lasting,
    };
    if (!combat?.started || !system) return { ...always, round: 0, partial: false, combatants: [] };

    let partial = false;
    const combatants = combat.turns.flatMap((combatant): CombatantView[] => {
      const { id, name, actor } = combatant;
      if (!id || !actor || !canView(actor)) return [];
      const since = sinceLatestTurn(record, id);
      partial ||= since.partial;

      const { features, capabilities, incapacitated, ...reading } = system.documents.readActor(actor);
      const plan = reading.multiattack;
      const current = combat.combatant?.id === id;
      const longAction = longActionIn(record, id, actor.uuid);
      const state = this.#follow(id, {
        uses: since.uses,
        events: since.events,
        added,
        continued: longAction?.continued ? 'action' : undefined,
        features,
        amounts,
        recorded: highest(record.spending.filter(spending => spending.combatant === id)),
        capabilities,
        multiattack: plan,
        incapacitated,
        casting: reading.casting,
        current,
        now: record.turns.at(-1),
      });
      const { latest } = state;
      const targets = new Map(since.uses.map(use => [use.id, namesOf(use.targets)]));
      const { run, casting } = (latest && record.runs.find(({ card }) => card === latest.use.card)) ?? {};
      const abilities = { features, capabilities };
      const { accessible } = state;
      const cannotCast = state.slot === 'unavailable' || state.slot === 'possible';
      const multiattack = plan && { plan, engaged: state.multiattackEngaged, text: localize };
      // A player is not told what an enemy's data says.
      const aims = game.user?.isGM ? (latest?.use.targets ?? []) : [];
      const context: FactContext = {
        actor,
        state,
        targets: aims.flatMap(uuid => {
          const token = fromUuidSync(uuid) as { name?: string; actor?: Actor.Implementation | null } | null;
          return token?.actor ? [{ name: token.name ?? '', actor: token.actor }] : [];
        }),
        changed,
        text: localize,
      };
      const access = this.#accessTo(actor);
      return [
        {
          id,
          actor: actor.id ?? '',
          name: name ?? '',
          current,
          state,
          targets,
          machine: this.#remember(
            withTransitions(turn2024(abilities, { accessible, incapacitated, cannotCast, multiattack }), added),
          ),
          wholeMachine: this.#remember(
            withTransitions(
              turn2024(abilities, { accessible, showInaccessible: true, incapacitated, cannotCast, multiattack }),
              added,
            ),
          ),
          reactionMachine: this.#remember(reactionChart(amounts.reaction, incapacitated)),
          inform: fact => system.documents.readFact(fact, context),
          marksOn: this.#marksOn,
          ...(longAction && { longAction: longAction.view }),
          ...(latest && {
            latest: {
              ...latest,
              machines: this.#machinesOf(latest.use.combatant, latest.use, { held: casting !== undefined }),
              ...(run && { run }),
            },
          }),
          ...(access && { access }),
        },
      ];
    });
    return { ...always, round: combat.round, partial, combatants };
  }

  /**
   * Find what describes the game system. Once it is loaded again, nothing that was worked out with the former one is used any more.
   * @returns The description, if there is one
   */
  #systemNow(): GameSystem | undefined {
    const system = currentSystem();
    if (system !== this.#system) for (const known of [this.#activities, this.#machines, this.#turns]) known.clear();
    this.#system = system;
    return system;
  }

  /**
   * Find where a combatant's turn stands. Most of what happens concerns one of them, so the others are not worked out again.
   * @param id - The ID of the combatant
   * @param input - What is known of its turn
   * @returns The state of its turn
   */
  #follow(id: string, input: TurnInput): TurnState {
    const from = JSON.stringify(input, (_key, value: unknown) =>
      value instanceof Set ? [...(value as Set<unknown>)] : value,
    );
    const known = this.#turns.get(id);
    if (known?.from === from) return known.state;
    const state = followTurn(input);
    this.#turns.set(id, { from, state });
    return state;
  }

  /**
   * Read what the GM allows outside combat.
   * @returns The rules, and what was spent of them
   */
  #readRules(): OutsideRulesView {
    const rules = readOutsideRules();
    const { spent = [] } = this.#store.read(OUTSIDE) ?? emptyRecord();
    const control = rulesControl();
    return {
      rules,
      spent: spent.flatMap(({ actor: uuid }) => {
        const actor = fromUuidSync(uuid) as { name?: string } | null;
        const spending = canView(actor) ? spendingOf(rules, spent, uuid) : undefined;
        return spending ? [{ actor: uuid, name: actor?.name ?? '', actions: actionsSpent(spending) }] : [];
      }),
      ...(control && { control }),
    };
  }

  /**
   * Read what was done outside combat.
   * @param combat - The record of the combat
   * @returns What each actor did last that this user may see, for as long as its chat card exists
   */
  #readOutside(combat: CombatRecord): UseView[] {
    const { uses, runs } = this.#store.read(OUTSIDE) ?? emptyRecord();
    return uses.flatMap((use): UseView[] => {
      const actor = fromUuidSync(use.combatant) as { name?: string } | null;
      if (use.refused || !canView(actor) || !game.messages?.get(use.id)) return [];
      // One token of an actor can be in the combat while another is not.
      const run = [...runs, ...combat.runs].find(({ card }) => card === use.card)?.run;
      const { targets } = use;
      return [
        {
          name: actor?.name ?? '',
          use,
          targets: namesOf(targets),
          machines: this.#machinesOf(use.combatant, use, { inTurns: false }),
          marksOn: this.#marksOn,
          ...(run && { run }),
        },
      ];
    });
  }

  /**
   * Read what each actor used last, whoever's turn that was in.
   * @param combat - The record of the combat
   * @param outside - What was used outside it
   * @returns What this user may see of both, the most recent first
   */
  #readTracked(combat: CombatRecord, outside: readonly UseView[]): UseView[] {
    const combatants = game.combat?.started ? [...game.combat.combatants] : [];
    const inside = combatants.flatMap(({ id, name, actor }): UseView[] => {
      const use = combat.uses.findLast(({ combatant }) => combatant === id);
      if (!use || !canView(actor)) return [];
      const { run, casting } = combat.runs.find(({ card }) => card === use.card) ?? {};
      const machines = this.#machinesOf(`tracked ${use.combatant}`, use, { held: casting !== undefined });
      return [
        { name: name ?? '', use, targets: namesOf(use.targets), machines, marksOn: this.#marksOn, ...(run && { run }) },
      ];
    });
    const made = ({ use }: UseView): number =>
      (game.messages?.get(use.id) as { timestamp?: number } | undefined)?.timestamp ?? 0;
    return [...inside, ...outside].sort((one, other) => made(other) - made(one));
  }

  /**
   * Read what lasts of what was used.
   * @param combat - The record of the combat
   * @returns What this user may see of it, the most recent first. Not while the use itself still goes on
   */
  #readLasting(combat: CombatRecord): LastingView[] {
    const outside = this.#store.read(OUTSIDE) ?? emptyRecord();
    // Something can still be waited for that belongs to it, and then it is shown with what is being used.
    const going = [...combat.uses, ...outside.uses].filter(({ waitsFor }) => waitsFor).map(({ card }) => card);
    const refused = outside.uses.filter(use => use.refused).map(({ card }) => card);
    return [...outside.runs, ...combat.runs].reverse().flatMap((recorded): LastingView[] => {
      const { actor: uuid, card, activity, round, run, lasting, casting } = recorded;
      if (!lasting || going.includes(card) || refused.includes(card)) return [];
      const actor = fromUuidSync(uuid) as { name?: string } | null;
      const item = fromUuidSync(activity.item) as { name?: string } | null;
      if (!canView(actor) || !canView(item)) return [];
      // The activity's own machines are the first, and the one for each target. Who resisted is only in the latter.
      const [first] = run.instances;
      const own = [first?.definition, `${first?.definition ?? ''}.target`];
      const affected = run.instances
        .filter(({ definition }) => !own.includes(definition))
        .flatMap(({ participants }) => participants['target'] ?? []);
      const id = `${uuid} ${card}`;
      const longAction = round === NO_TURN.round ? undefined : progressOf(run);
      return [
        {
          id,
          name: actor?.name ?? '',
          title: item?.name ?? '',
          targets: namesOf([...new Set(affected)]),
          machines: this.#machinesOf(
            `lasting ${id}`,
            { id: card, activity },
            {
              inTurns: round !== NO_TURN.round,
              held: casting !== undefined,
            },
          ),
          run,
          ...(longAction && { longAction }),
          held: casting !== undefined,
          over: lasting === 'over',
          marks: machines => this.#marksOn(card, machines),
        },
      ];
    });
  }

  /**
   * The control of who may see an actor's turn. The same object each time, so that its panel is not made anew.
   * @param actor - The actor
   * @returns The control, for a GM
   */
  #accessTo(actor: Actor.Implementation): AccessControl | undefined {
    const known = this.#access.get(actor) ?? accessControl(actor);
    if (known) this.#access.set(actor, known);
    return known;
  }

  /**
   * The machines of the activity that was used. Translated once for each use, so that the next one shows what was changed
   * about the item in the meantime.
   * @param place - Where they are shown, which only the machines of one use are at a time
   * @param use - The use
   * @param use.id - Its ID
   * @param use.activity - What was used
   * @param when - How it was used
   * @param when.inTurns - Whether that was in combat
   * @param when.held - Whether it was made to wait for the last of its turns
   * @returns The machines, none if the user may not see them or they cannot be found
   */
  #machinesOf(
    place: string,
    { id: used, activity }: Pick<RecordedUse, 'id' | 'activity'>,
    { inTurns = true, held = false }: { inTurns?: boolean; held?: boolean } = {},
  ): Promise<readonly MachineDefinition[]> {
    const item = activity && fromUuidSync(activity.item);
    if (!activity || !canView(item)) return NOTHING;
    // The charts of what waited for its last turn are others.
    const key = held ? `${used} held` : used;
    const known = this.#activities.get(place);
    if (known?.used === key) return known.machines;

    const machines = machinesOf(activity, { inTurns, held }).catch((error: unknown) => {
      log.warn('An activity could not be shown.', error);
      return [];
    });
    this.#activities.set(place, { used: key, machines });
    return machines;
  }

  /**
   * Find the machine made before that is the same as another, so that a diagram is not drawn anew for nothing.
   * @param machine - The machine
   * @returns The one made first
   */
  #remember(machine: MachineDefinition): MachineDefinition {
    const key = JSON.stringify(machine);
    const known = this.#machines.get(key);
    if (known) return known;
    this.#machines.set(key, machine);
    return machine;
  }
}
