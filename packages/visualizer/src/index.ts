import { Comparisons } from '@module/compare/comparisons';
import { Differences, registerKeptCases } from '@module/compare/differences';
import { registerHouseRules } from '@module/house-rules/settings';
import { nameOfDocument } from '@module/lib/names';
import { registerHouseRulesMenu } from '@module/apps/house-rules-app';
import { registerMenuEntries, registerTurnsButton } from '@module/apps/menu-entries';
import { remnantsOf } from '@module/dnd5e/concentration';
import { defencesOf, ruleOf } from '@module/dnd5e/defences';
import { castings, registerHoldCasting, startHoldingCasting } from '@module/dnd5e/hold-casting';
import { availablePlaySources } from '@module/events/sources';
import { log } from '@module/lib/logger';
import { foundryStore, gmChannel, registerRecords } from '@module/live/foundry-ports';
import { LiveTurns } from '@module/live/live-turns';
import { carryOverPreferences, registerPreferences } from '@module/live/preferences';
import { availableSources } from '@module/live/sources';
import { startLive } from '@module/live/start';
import { careOf } from '@module/midi-qol/concentration';
import { midiJudgement } from '@module/midi-qol/judgement';
import { registerOutsideRules } from '@module/outside/settings';

const comparisons = new Comparisons({ defencesOf, ruleOf }, midiJudgement, nameOfDocument, {
  careOf,
  remnantsOf,
});
const differences = new Differences(comparisons);

Hooks.once('init', () => {
  log.info('Initializing');
  registerRecords();
  registerOutsideRules();
  registerHouseRules();
  registerHouseRulesMenu();
  registerHoldCasting();
  registerKeptCases();
  registerMenuEntries();
  registerTurnsButton(new LiveTurns(foundryStore, comparisons), registerPreferences(), differences);
});

Hooks.once('ready', () => {
  if (game.system.id !== 'dnd5e') return;
  carryOverPreferences().catch((error: unknown) => {
    log.error('The former display options could not be carried over.', error);
  });
  startLive({
    channel: gmChannel,
    store: foundryStore,
    sources: availableSources(),
    events: availablePlaySources(),
    castings,
    comparisons,
  });
  startHoldingCasting();
});
