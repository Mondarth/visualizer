import { createSubscriber } from 'svelte/reactivity';

import type { AccessControl } from '@module/access/access';
import { accessControl, canView } from '@module/access/access';
import { capabilitiesOf } from '@module/dnd5e/capabilities';
import { castingOf } from '@module/dnd5e/casting';
import { incapacityOf } from '@module/dnd5e/incapacity';
import { multiattackOf } from '@module/dnd5e/read-multiattack';
import type { FactContext, Info } from '@module/dnd5e/read-fact';
import { readFact } from '@module/dnd5e/read-fact';
import { translateActivity } from '@module/dnd5e/translate-activity';
import type { Dnd5eActor, Dnd5eItem } from '@module/dnd5e/types';
import { featuresOf } from '@module/dnd5e/types';
import { localize } from '@module/lib/localize';
import { log } from '@module/lib/logger';
import type { MachineDefinition } from '@module/model/definition';
import { reaction2024, reactionIncapacitated2024, turn2024 } from '@module/model/definitions/turn-2024';
import type { Fact } from '@module/model/facts';
import type { Budget } from '@module/model/grants';
import type { RecordStore } from './ports';
import type { RecordedSpending, RecordedUse } from './record';
import { emptyRecord, sinceLatestTurn } from './record';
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

export interface LiveView {
  /** The round, or 0 if no combat has started. */
  round: number;
  /** Whether somebody is there to keep the record. */
  recording: boolean;
  /** Whether uses from before the record began may be missing. */
  partial: boolean;
  /** The combatants this user may see, in turn order. */
  combatants: CombatantView[];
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

/** Shows the turns of the combat being viewed, from its record and nothing else. */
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
    if (!combat?.started) return { round: 0, recording, partial: false, combatants: [] };

    const record = this.#store.read(combat.id ?? '') ?? emptyRecord();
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
      const targets = new Map(
        game.user?.isGM
          ? since.uses.map(use => [
              use.id,
              use.targets.flatMap(uuid => (fromUuidSync(uuid) as { name?: string } | null)?.name ?? []),
            ])
          : [],
      );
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
          ...(latest && { latest: { ...latest, machines: this.#machinesOf(latest.use) } }),
          ...(access && { access }),
        },
      ];
    });
    return { round: combat.round, recording, partial, combatants };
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

    const { system } = item as unknown as Dnd5eItem;
    const found = [...(system.activities ?? [])].find(({ id }) => id === activity.id);
    if (!found) return NOTHING;
    const ruleset = system.source?.rules === '2014' ? '2014' : '2024';
    const machines = translateActivity(found, { ruleset, text: localize }).catch((error: unknown) => {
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
