import type { Ruling } from '@mondarth/visualizer-api';

/**
 * Local augmentations of the Foundry VTT types for Mondarth Visualizer.
 *
 * Declare the module's settings, flags, hooks and public API here by merging into the interfaces of
 * `fvtt-types/configuration` (`SettingConfig`, `FlagConfig`, `ModuleConfig`, `Hooks.HookConfig`).
 * @see https://github.com/League-of-Foundry-Developers/foundry-vtt-types
 */
import type { KeptCase } from '@module/compare/differences';
import type { ChosenSet } from '@module/house-rules/chosen';
import type { Scope } from '@module/live/preferences';
import type { CombatRecord } from '@module/live/record';
import type { OutsideRules } from '@module/outside/rules';
import type { SetData } from '@module/set-page/data';

declare module 'fvtt-types/configuration' {
  interface DataModelConfig {
    JournalEntryPage: { 'mondarth-visualizer.set': typeof SetData };
  }

  interface FlagConfig {
    Actor: { 'mondarth-visualizer': { viewers?: string[] } };
    Item: { 'mondarth-visualizer': { viewers?: string[]; outsideCombat?: Ruling } };
    Combat: { 'mondarth-visualizer': { record?: CombatRecord } };
  }

  interface SettingConfig {
    'mondarth-visualizer.outsideCombat': { record?: CombatRecord };
    'mondarth-visualizer.outsideRules': Partial<OutsideRules>;
    'mondarth-visualizer.houseRules': ChosenSet[];
    'mondarth-visualizer.scope': Scope;
    'mondarth-visualizer.hiddenSections': string[];
    'mondarth-visualizer.show': string;
    'mondarth-visualizer.doNotFollow': boolean;
    'mondarth-visualizer.holdTime': number;
    'mondarth-visualizer.hideInaccessible': boolean;
    'mondarth-visualizer.markDifferences': boolean;
    'mondarth-visualizer.keptCases': KeptCase[];
    'mondarth-visualizer.hiddenCharts': Record<string, string[]>;
  }
}

export {};
