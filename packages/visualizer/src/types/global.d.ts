/**
 * Local augmentations of the Foundry VTT types for Mondarth Visualizer.
 *
 * Declare the module's settings, flags, hooks and public API here by merging into the interfaces of
 * `fvtt-types/configuration` (`SettingConfig`, `FlagConfig`, `ModuleConfig`, `Hooks.HookConfig`).
 * @see https://github.com/League-of-Foundry-Developers/foundry-vtt-types
 */
import type { VisualizerApi } from '@module/api/api';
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
    }
  }

  interface ModuleConfig {
    'mondarth-visualizer': { api?: VisualizerApi };
  }

  interface SettingConfig {
    'mondarth-visualizer.outsideCombat': { record?: CombatRecord };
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
