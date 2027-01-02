/**
 * Local augmentations of the Foundry VTT types for what describes dnd5e: the hooks of dnd5e, and its own settings and flags.
 */
import type { Casting } from '@dnd5e/hold-casting';

declare module 'fvtt-types/configuration' {
  interface FlagConfig {
    ChatMessage: { 'mondarth-visualizer-dnd5e': { areaSkipped?: boolean } };
    ActiveEffect: { 'mondarth-visualizer-dnd5e': { casting?: Casting } };
  }

  namespace Hooks {
    interface HookConfig {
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

  interface SettingConfig {
    'mondarth-visualizer-dnd5e.holdCasting': boolean;
  }
}

export {};
