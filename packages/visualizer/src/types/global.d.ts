/**
 * Local augmentations of the Foundry VTT types for Mondarth Visualizer.
 *
 * Declare the module's settings, flags, hooks and public API here by merging into the interfaces of
 * `fvtt-types/configuration` (`SettingConfig`, `FlagConfig`, `ModuleConfig`, `Hooks.HookConfig`).
 * @see https://github.com/League-of-Foundry-Developers/foundry-vtt-types
 */
import type { VisualizerApi } from '@module/api/api';
import type { Casting } from '@module/dnd5e/hold-casting';
import type { KeptCase } from '@module/compare/differences';
import type { View } from '@module/live/preferences';
import type { CombatRecord } from '@module/live/record';
import type { OutsideRules, Ruling } from '@module/outside/rules';

declare module 'fvtt-types/configuration' {
  /** Everything the module runs is started from the `init` hook, so the parts of `game` set up by then can be assumed. */
  interface AssumeHookRan {
    init: never;
  }

  interface FlagConfig {
    ActiveEffect: { 'mondarth-visualizer': { casting?: Casting } };
    Actor: { 'mondarth-visualizer': { viewers?: string[] } };
    Item: { 'mondarth-visualizer': { viewers?: string[]; outsideCombat?: Ruling } };
    ChatMessage: { 'mondarth-visualizer': { areaSkipped?: boolean } };
    Combat: { 'mondarth-visualizer': { record?: CombatRecord } };
  }

  namespace Hooks {
    interface HookConfig {
      /** Sent by this module during `setup`, for others to register what they bring. */
      'mondarth-visualizer.ready': (api: VisualizerApi) => void;
      /** Sent by a module, with its ID, once it has registered all that it brings. Sent again, it is loaded again. */
      'mondarth-visualizer.moduleReady': (module: string) => void;
      /** Fired by dnd5e as the menu of an item in an actor's sheet opens. Entries can be added to `options`. */
      'dnd5e.getItemContextOptions': (
        item: Item.Implementation,
        options: foundry.applications.ux.ContextMenu.Entry<HTMLElement>[],
      ) => void;
      /**
       * Fired by dnd5e on the client that uses an activity, once its user has chosen how and before anything is spent. Returning
       * `false` cancels the use.
       */
      'dnd5e.preActivityConsumption': (activity: object, usage: object, message: object) => boolean;
      /**
       * Fired by dnd5e on the client that used an activity, once its areas are placed. `message` is only data, if no card
       * was made. Returning `false` would stop what follows.
       */
      'dnd5e.postUseActivity': (
        activity: object,
        usage: object,
        results: { message?: ChatMessage.Implementation | object; templates?: unknown[] | null },
      ) => void;
      /**
       * Fired by dnd5e and midi-qol on the client that applies damage, before the update. `amount` counts what the actor has not left to
       * lose, and is less than 0 for healing. `updates` are by path.
       */
      'dnd5e.preApplyDamage': (
        actor: Actor.Implementation,
        amount: number,
        updates: Record<string, unknown>,
        options: { originatingMessage?: object },
      ) => void;
      /** Fired by dnd5e and midi-qol on the client that applied damage, after the update. */
      'dnd5e.applyDamage': (actor: Actor.Implementation, amount: number, options: object) => void;
      /** Fired by dnd5e on every client, after an actor lost Hit Points. `total` is negative, and counts temporary ones. */
      'dnd5e.damageActor': (
        actor: Actor.Implementation,
        changes: { hp: number; temp: number; total: number },
        update: object,
        userId: string,
      ) => void;
      /** Fired by dnd5e on every client, after an actor regained Hit Points or got temporary ones. */
      'dnd5e.healActor': Hooks.HookConfig['dnd5e.damageActor'];
    }
  }

  interface ModuleConfig {
    'mondarth-visualizer': { api?: VisualizerApi };
  }

  interface SettingConfig {
    'mondarth-visualizer.outsideCombat': { record?: CombatRecord };
    'mondarth-visualizer.holdCasting': boolean;
    'mondarth-visualizer.outsideRules': Partial<OutsideRules>;
    'mondarth-visualizer.houseRules': string[];
    'mondarth-visualizer.show': View;
    'mondarth-visualizer.focusOnAction': boolean;
    'mondarth-visualizer.doNotFollow': boolean;
    'mondarth-visualizer.trackActivity': boolean;
    'mondarth-visualizer.holdTime': number;
    'mondarth-visualizer.hideInaccessible': boolean;
    'mondarth-visualizer.markDifferences': boolean;
    'mondarth-visualizer.keptCases': KeptCase[];
    'mondarth-visualizer.hiddenCharts': Record<string, string[]>;
  }
}

export {};
