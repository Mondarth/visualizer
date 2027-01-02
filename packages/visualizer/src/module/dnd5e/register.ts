import type { VisualizerApi } from '@module/api/api';
import type { GameSystem } from '@module/api/game-system';
import type { Listen } from '@module/api/listeners';
import { catCardRefiner } from '@module/cat/card-refiner';
import { midiCardRefiner } from '@module/midi-qol/card-refiner';
import { careOf } from '@module/midi-qol/concentration';
import { midiEvents } from '@module/midi-qol/events';
import { midiJudgement } from '@module/midi-qol/judgement';
import { midiSpendingSource } from '@module/midi-qol/spending-source';
import { nameOfDocument } from '@module/lib/names';
import { houseRules5e } from '@module/model/definitions/house-rules-5e';
import { blocks5e } from './blocks';
import { createCardSource } from './card-source';
import { Comparison5e } from './compare/comparison';
import { remnantsOf } from './concentration';
import { damageTypeName, defencesOf, ruleOf } from './defences';
import { documents5e } from './documents';
import { dnd5eEvents } from './events';
import { createTurnReader } from './turns';
import { uses5e } from './uses';
import { castings, registerHoldCasting, startHoldingCasting } from './hold-casting';

/** The ID of the module that this is going to be. Until then it is part of Visualizer, but gets in through the API alone. */
export const DND5E_MODULE = 'mondarth-visualizer-dnd5e';

const isActive = ({ id }: { id: string }): boolean => game.modules.get(id)?.active ?? false;

/**
 * Offer the diagrams of an item in the menu that dnd5e gives it in an actor's sheet.
 * @param api - Makes the entry
 * @param listen - Listens for the menu
 */
export function offerDiagrams(api: Pick<VisualizerApi, 'itemMenuEntry'>, listen: Listen): void {
  listen('dnd5e.getItemContextOptions', (item, options) => {
    const entry = api.itemMenuEntry(item);
    if (entry) options.push({ group: 'action', ...entry });
  });
}

/**
 * Describe dnd5e, as it is played in this world. Every module that automates it is optional.
 * @param api - What Visualizer offers to it
 * @returns The description
 */
export function describeDnd5e(api: Pick<VisualizerApi, 'itemMenuEntry'>): GameSystem {
  const readers = { defencesOf, ruleOf, judge: midiJudgement, careOf, remnantsOf, damageTypeName };
  const comparison = new Comparison5e(readers, nameOfDocument);
  return {
    system: 'dnd5e',
    blocks: blocks5e,
    sets: houseRules5e,
    events: [dnd5eEvents, ...[midiEvents].filter(isActive)],
    sources: [
      createCardSource([midiCardRefiner, catCardRefiner].filter(isActive)),
      ...[midiSpendingSource].filter(isActive),
    ],
    documents: documents5e,
    turns: createTurnReader(),
    uses: uses5e,
    comparison,
    castings,
    start: listen => {
      comparison.start(listen);
      startHoldingCasting(listen);
      offerDiagrams(api, listen);
    },
  };
}

/** Register with Visualizer as soon as it is ready. To be called once, as the code loads. */
export function registerDnd5e(): void {
  Hooks.once('init', registerHoldCasting);
  Hooks.once('mondarth-visualizer.ready', api => {
    api.registerSystem(DND5E_MODULE, describeDnd5e(api));
    Hooks.callAll('mondarth-visualizer.moduleReady', DND5E_MODULE);
  });
}
