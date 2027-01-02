import { replaceBlocks } from '@module/model/blocks';
import type { MachineDefinition, Wait } from '@module/model/definition';
import type { Run } from '@module/model/runtime';
import type { Vocabulary } from '@module/model/vocabulary';
import { vocabularyOf } from '@module/model/vocabulary';
import type { ActivityAddress, Circumstances } from './documents';
import type { GameSystem } from './game-system';
import type { Progress, Standing } from './uses';

/** What modules registered, by their IDs. Nothing of it is used before it is loaded. */
const offered = new Map<string, GameSystem>();
let loaded: { module: string; system: GameSystem } | undefined;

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
  replaceBlocks(system.blocks, loaded?.system.blocks);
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
  return vocabularyOf(system?.turns.charts[0]?.ruleset) ?? system?.blocks[0]?.vocabulary;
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
