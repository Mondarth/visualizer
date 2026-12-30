import { createSubscriber } from 'svelte/reactivity';

import type { AccessControl } from '@module/access/access';
import { accessControl, canView } from '@module/access/access';
import { capabilitiesOf } from '@module/dnd5e/capabilities';
import { castingOf } from '@module/dnd5e/casting';
import { incapacityOf } from '@module/dnd5e/incapacity';
import { multiattackOf } from '@module/dnd5e/read-multiattack';
import type { FactContext, Info } from '@module/dnd5e/read-fact';
import { readFact } from '@module/dnd5e/read-fact';
import { findMachines } from '@module/dnd5e/find-machines';
import type { Dnd5eActor } from '@module/dnd5e/types';
import { featuresOf } from '@module/dnd5e/types';
import { localize } from '@module/lib/localize';
import { log } from '@module/lib/logger';
import type { MachineDefinition } from '@module/model/definition';
import { reaction2024, reactionIncapacitated2024, turn2024 } from '@module/model/definitions/turn-2024';
import type { Fact } from '@module/model/facts';
import type { Budget } from '@module/model/grants';
import type { Run } from '@module/model/runtime';
import type { OutsideRules } from '@module/outside/rules';
import { actionsSpent, spendingOf } from '@module/outside/rules';
import type { RulesControl } from '@module/outside/settings';
import { readOutsideRules, rulesControl } from '@module/outside/settings';
import type { RecordStore } from './ports';
import type { CombatRecord, RecordedSpending, RecordedUse } from './record';
import { emptyRecord, OUTSIDE, sinceLatestTurn } from './record';
import type { LatestUse, TurnState } from './turn-state';
import { computeTurnState } from './turn-state';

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
  /** The machine of its turn, with only what it can use. The same object for as long as that stays the same. */
  machine: MachineDefinition;
  /** That with what it cannot use, too. */
  wholeMachine: MachineDefinition;
  /** The machine of its Reaction. */
  reactionMachine: MachineDefinition;
  /** Say how something that matters to a state stands now. */
  inform: (fact: Fact) => Info[];
}

/** What somebody did last outside combat. */
export interface OutsideView {
  /** The name of whoever did it. */
  name: string;
  use: RecordedUse;
  /** The names of the targets. Only for a GM: players may not know them all. */
  targets: string[];
  /** The machines of the activity, the source's own first. The same promise each time. None, if it may not be shown. */
  machines: Promise<readonly MachineDefinition[]>;
  /** Where they stand, if somebody is there to run them. */
  run?: Run;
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
  /** Whether uses from before the record began may be missing. */
  partial: boolean;
  /** The combatants this user may see, in turn order. */
  combatants: CombatantView[];
  /** What those who take no part in the combat did last, as far as this user may see it. */
  outside: OutsideView[];
  outsideRules: OutsideRulesView;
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
  const most: Partial<Record<Budget, number>> = {};
  for (const { budgets } of spending) {
    for (const budget of ['action', 'bonusAction', 'reaction'] as const) {
      most[budget] = Math.max(most[budget] ?? 0, budgets[budget] ?? 0);
    }
  }
  return most;
}

/**
 * Find the names of tokens.
 * @param uuids - Their UUIDs
 * @returns The names of those that exist, for a GM. Players may not know them all
 */
const namesOf = (uuids: readonly string[]): string[] =>
  game.user?.isGM ? uuids.flatMap(uuid => (fromUuidSync(uuid) as { name?: string } | null)?.name ?? []) : [];

/** Shows the turns of the combat being viewed and what is done outside it, from their records and nothing else. */
export class LiveTurns {
  readonly #store: RecordStore;
  readonly #access = new WeakMap<object, AccessControl>();
  /** By combatant. */
  readonly #activities = new Map<string, { used: string; machines: Promise<readonly MachineDefinition[]> }>();
  readonly #machines = new Map<string, MachineDefinition>();
  readonly #subscribe = createSubscriber(update => {
    const hooks = SHOWN_BY.map(hook => [hook, Hooks.on(hook, update)] as const);
    return () => {
      for (const [hook, id] of hooks) Hooks.off(hook, id);
    };
  });

  /**
   * Create the view.
   * @param store - Holds the records
   */
  constructor(store: RecordStore) {
    this.#store = store;
  }

  /**
   * Read the current state. Whatever does so in a Svelte component or effect is told when it changes.
   * @returns What to show
   */
  read(): LiveView {
    this.#subscribe();
    const { combat } = game;
    const recording = Boolean(game.users?.activeGM);
    const record = this.#store.read(combat?.id ?? '') ?? emptyRecord();
    const outside = this.#readOutside(record);
    const outsideRules = this.#readRules();
    if (!combat?.started) return { round: 0, recording, partial: false, combatants: [], outside, outsideRules };

    let partial = false;
    const combatants = combat.turns.flatMap((combatant): CombatantView[] => {
      const { id, name, actor } = combatant;
      if (!id || !actor || !canView(actor)) return [];
      const since = sinceLatestTurn(record, id);
      partial ||= since.partial;

      const features = featuresOf(actor);
      const capabilities = capabilitiesOf(actor as unknown as Dnd5eActor);
      const plan = multiattackOf(actor as unknown as Dnd5eActor);
      const incapacitated = incapacityOf(actor as unknown as Dnd5eActor) !== undefined;
      const current = combat.combatant?.id === id;
      const state = computeTurnState({
        uses: since.uses,
        features,
        recorded: highest(record.spending.filter(spending => spending.combatant === id)),
        capabilities,
        multiattack: plan,
        incapacitated,
        casting: castingOf(actor as unknown as Dnd5eActor),
        current,
        now: record.turns.at(-1),
      });
      const { latest } = state;
      const targets = new Map(since.uses.map(use => [use.id, namesOf(use.targets)]));
      const run = latest && record.runs.find(({ card }) => card === latest.use.card)?.run;
      const abilities = { features, capabilities };
      const { accessible } = state;
      const cannotCast = state.slot === 'unavailable' || state.slot === 'possible';
      const multiattack = plan && { plan, engaged: state.multiattackEngaged, text: localize };
      // A player is not told what an enemy's data says.
      const aims = game.user?.isGM ? (latest?.use.targets ?? []) : [];
      const context: FactContext = {
        actor: actor as unknown as Dnd5eActor,
        state,
        targets: aims.flatMap(uuid => {
          const token = fromUuidSync(uuid) as { name?: string; actor?: Dnd5eActor | null } | null;
          return token?.actor ? [{ name: token.name ?? '', actor: token.actor }] : [];
        }),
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
          machine: this.#remember(turn2024(abilities, { accessible, incapacitated, cannotCast, multiattack })),
          wholeMachine: this.#remember(
            turn2024(abilities, { accessible, showInaccessible: true, incapacitated, cannotCast, multiattack }),
          ),
          reactionMachine: incapacitated ? reactionIncapacitated2024 : reaction2024,
          inform: fact => readFact(fact, context),
          ...(latest && { latest: { ...latest, machines: this.#machinesOf(latest.use), ...(run && { run }) } }),
          ...(access && { access }),
        },
      ];
    });
    return { round: combat.round, recording, partial, combatants, outside, outsideRules };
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
  #readOutside(combat: CombatRecord): OutsideView[] {
    const { uses, runs } = this.#store.read(OUTSIDE) ?? emptyRecord();
    return uses.flatMap((use): OutsideView[] => {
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
          machines: this.#machinesOf(use),
          ...(run && { run }),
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
   * @param use - The use
   * @returns The machines, none if the user may not see them or they cannot be found
   */
  #machinesOf(use: RecordedUse): Promise<readonly MachineDefinition[]> {
    const { id: used, combatant, activity } = use;
    const item = activity && fromUuidSync(activity.item);
    if (!activity || !canView(item)) return NOTHING;
    const known = this.#activities.get(combatant);
    if (known?.used === used) return known.machines;

    const machines = findMachines(activity).catch((error: unknown) => {
      log.warn('An activity could not be shown.', error);
      return [];
    });
    this.#activities.set(combatant, { used, machines });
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
