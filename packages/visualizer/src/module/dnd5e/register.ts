import type { GameSystem } from '@module/api/game-system';
import { catCardRefiner } from '@module/cat/card-refiner';
import { midiCardRefiner } from '@module/midi-qol/card-refiner';
import { careOf } from '@module/midi-qol/concentration';
import { midiEvents } from '@module/midi-qol/events';
import { midiJudgement } from '@module/midi-qol/judgement';
import { midiSpendingSource } from '@module/midi-qol/spending-source';
import { houseRules5e } from '@module/model/definitions/house-rules-5e';
import { blocks5e } from './blocks';
import { createCardSource } from './card-source';
import { remnantsOf } from './concentration';
import { defencesOf, ruleOf } from './defences';
import { dnd5eEvents } from './events';
import { castings, registerHoldCasting, startHoldingCasting } from './hold-casting';

/** The ID of the module that this is going to be. Until then it is part of Visualizer, but gets in through the API alone. */
export const DND5E_MODULE = 'mondarth-visualizer-dnd5e';

const isActive = ({ id }: { id: string }): boolean => game.modules.get(id)?.active ?? false;

/**
 * Describe dnd5e, as it is played in this world. Every module that automates it is optional.
 * @returns The description
 */
export const describeDnd5e = (): GameSystem => ({
  system: 'dnd5e',
  blocks: blocks5e,
  sets: houseRules5e,
  events: [dnd5eEvents, ...[midiEvents].filter(isActive)],
  sources: [
    createCardSource([midiCardRefiner, catCardRefiner].filter(isActive)),
    ...[midiSpendingSource].filter(isActive),
  ],
  comparison: { defencesOf, ruleOf, judge: midiJudgement, careOf, remnantsOf },
  castings,
  start: startHoldingCasting,
});

/** Register with Visualizer as soon as it is ready. To be called once, as the code loads. */
export function registerDnd5e(): void {
  Hooks.once('init', registerHoldCasting);
  Hooks.once('mondarth-visualizer.ready', api => {
    api.registerSystem(DND5E_MODULE, describeDnd5e());
    Hooks.callAll('mondarth-visualizer.moduleReady', DND5E_MODULE);
  });
}
