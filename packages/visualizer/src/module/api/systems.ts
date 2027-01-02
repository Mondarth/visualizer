import type {
  ActivityAddress,
  Circumstances,
  GameSystem,
  MachineDefinition,
  Progress,
  RuleSet,
  Run,
  Standing,
  Vocabulary,
  Wait,
} from '@mondarth/visualizer-api';
import { chosenSets } from '@module/house-rules/chosen';
import { LANG } from '@module/lib/localize';
import { log } from '@module/lib/logger';
import { putInForce } from '@module/model/blocks';
import { blocksOf, localize } from '@mondarth/visualizer-api';
import { vocabularyOf } from '@module/model/vocabulary';

/** What modules registered, by their IDs. Nothing of it is used before it is loaded. */
const offered = new Map<string, GameSystem>();
let loaded: { module: string; system: GameSystem } | undefined;
let inForce: readonly RuleSet[] = [];

/**
 * Put the change sets in force that a GM turned on. A set that does not fit the game system is left out, and the GM is told.
 * @param system - What describes the game system
 * @param system.editions - Its editions
 * @param system.needs - What the code of its module relies on
 * @param system.sets - The sets there are for it
 * @throws {Error} If something is wrong with that itself. Then what was there before stays
 */
function putSetsInForce({ editions, needs, sets }: GameSystem): void {
  const chosen = chosenSets().flatMap(one =>
    typeof one === 'string' ? (sets.find(({ id }) => id === one) ?? []) : one,
  );
  const applied = putInForce(blocksOf(editions), chosen, needs);
  inForce = applied.sets;
  for (const { set, error } of applied.unfit) {
    log.warn(`The change set ${set.id} does not fit.`, error);
    if (game.user?.isGM) {
      ui.notifications?.warn(`${LANG}.HouseRules.Unfit`, { format: { set: localize(set.label) } });
    }
  }
}

/** Put the change sets in force again. To be called whenever a GM turned one on or off. */
export function applySets(): void {
  if (loaded) putSetsInForce(loaded.system);
}

/**
 * Find the change sets that are in force.
 * @returns The sets, the one that decides first
 */
export const activeRuleSets = (): RuleSet[] => [...inForce];

/**
 * Take in what a module describes of a game system, until the module says that it is ready.
 * @param id - The ID of the module
 * @param system - What it describes. It replaces what the module registered before
 */
export function offerSystem(id: string, system: GameSystem): void {
  offered.set(id, system);
}

/**
 * Load what a module registered, in the place of what was loaded of it before.
 * @param id - The ID of the module
 * @returns What was loaded, or `undefined` if there is nothing for the game system of this world
 * @throws {Error} If something is wrong with it, or another module describes the game system. What was loaded before stays
 */
export function loadSystem(id: string): GameSystem | undefined {
  const system = offered.get(id);
  if (system?.system !== game.system.id) return undefined;
  if (loaded && loaded.module !== id) {
    throw new Error(`${loaded.module} describes ${system.system} already, so ${id} cannot`);
  }
  putSetsInForce(system);
  loaded = { module: id, system };
  return system;
}

/**
 * Find what describes the game system of this world.
 * @returns What was loaded, or `undefined` if no module described it yet
 */
export const currentSystem = (): GameSystem | undefined => loaded?.system;

/**
 * Find the vocabulary that the game system of this world is described in.
 * @returns That of its turn, or `undefined` if no module described it yet
 */
export const currentVocabulary = (): Vocabulary | undefined => {
  const system = loaded?.system;
  return vocabularyOf(system?.turns.charts[0]?.ruleset) ?? vocabularyOf(system?.editions[0]?.id);
};

/**
 * Make the charts of an activity that is used.
 * @param activity - Where to find it
 * @param circumstances - How it is used
 * @returns The charts, the source's own first. None, if it is no longer there, or nothing describes the game system
 */
export const machinesOf = async (
  activity: ActivityAddress,
  circumstances?: Circumstances,
): Promise<readonly MachineDefinition[]> => (await loaded?.system.documents.machinesOf(activity, circumstances)) ?? [];

/**
 * Read how far an action that takes several turns has got.
 * @param run - The run that it is part of
 * @returns Its progress, or `undefined` if there is no such action in it
 */
export const progressOf = (run: Run): Progress | undefined => loaded?.system.uses.progressOf(run);

/**
 * Work out where the charts of a use stand without a run of them.
 * @param machines - The charts, the source's own first
 * @param waitsFor - What it is waiting for. Nothing, once it is done
 * @returns Where they stand
 */
export const standingOf = (machines: readonly MachineDefinition[], waitsFor: Wait | undefined): Standing =>
  loaded?.system.uses.standingOf(machines, waitsFor) ?? { active: new Map() };
