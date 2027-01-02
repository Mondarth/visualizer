import { MODULE_ID } from '@dnd5e/lib';
import { connect } from './visualizer';
import type { GameSystem, Listen, VisualizerApi } from '@mondarth/visualizer-api';
import { nameOfDocument } from '@mondarth/visualizer-api';
import { catCardRefiner } from '@dnd5e/cat/card-refiner';
import { midiCardRefiner } from '@dnd5e/midi-qol/card-refiner';
import { careOf } from '@dnd5e/midi-qol/concentration';
import { midiEvents } from '@dnd5e/midi-qol/events';
import { midiJudgement } from '@dnd5e/midi-qol/judgement';
import { midiSpendingSource } from '@dnd5e/midi-qol/spending-source';
import { needs5e } from '@dnd5e/definitions/needs-5e';
import { editions5e, houseRules5e } from '@dnd5e/definitions/sets-5e';
import { createCardSource } from './card-source';
import { Comparison5e } from './compare/comparison';
import { remnantsOf } from './concentration';
import { damageTypeName, defencesOf, ruleOf } from './defences';
import { documents5e } from './documents';
import { dnd5eEvents } from './events';
import { createTurnReader } from './turns';
import { uses5e } from './uses';
import { castings, registerHoldCasting, startHoldingCasting } from './hold-casting';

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
    editions: editions5e,
    needs: needs5e,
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
    api.registerSystem(MODULE_ID, describeDnd5e(api));
    Hooks.callAll('mondarth-visualizer.moduleReady', MODULE_ID);
  });
}
