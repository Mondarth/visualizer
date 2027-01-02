import { connect } from './visualizer';
import type { GameSystem, Listen, VisualizerApi } from '@mondarth/visualizer-api';
import { nameOfDocument } from '@mondarth/visualizer-api';
import { catCardRefiner } from '@module/dnd5e/cat/card-refiner';
import { midiCardRefiner } from '@module/dnd5e/midi-qol/card-refiner';
import { careOf } from '@module/dnd5e/midi-qol/concentration';
import { midiEvents } from '@module/dnd5e/midi-qol/events';
import { midiJudgement } from '@module/dnd5e/midi-qol/judgement';
import { midiSpendingSource } from '@module/dnd5e/midi-qol/spending-source';
import { houseRules5e } from '@module/dnd5e/definitions/house-rules-5e';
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
    connect(api);
    api.registerSystem(DND5E_MODULE, describeDnd5e(api));
    Hooks.callAll('mondarth-visualizer.moduleReady', DND5E_MODULE);
  });
}
