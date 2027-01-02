import { localize } from '@mondarth/visualizer-api';
import { mount } from 'svelte';

import SetPage from '@component/SetPage.svelte';
import { currentSystem, currentVocabulary } from '@module/api/systems';
import type { Mount } from '@module/apps/svelte-app';
import { Content } from '@module/apps/svelte-app';
import { MODULE_ID } from '@module/lib/constants';
import { LANG } from '@module/lib/localize';
import { rulesOf } from '@module/model/rules';
import { vocabularyOf } from '@module/model/vocabulary';
import type { SetOnPage } from './data';
import { SetData } from './data';

/** The type of a journal page that holds a change set, as Foundry names it. */
export const SET_PAGE = `${MODULE_ID}.set` as const;

/** Shows a change set, within its journal or by itself. It is not edited here. */
export class SetPageSheet extends foundry.applications.sheets.journal.JournalEntryPageSheet {
  readonly #content = new Content();

  protected override _renderHTML(): Promise<Mount> {
    const { name, title, system } = this.document;
    const edition = currentVocabulary()?.id;
    const known = {
      terms: vocabularyOf(edition, 'expected'),
      rules: rulesOf(edition ?? '', 'expected'),
      charts: currentSystem()?.turns.charts ?? [],
      text: localize,
    };
    const set = system as unknown as SetOnPage;
    return Promise.resolve(target =>
      mount(SetPage, { target, props: { name: title.show ? name : undefined, set, known } }),
    );
  }

  protected override _replaceHTML(mountContent: Mount, content: HTMLElement): void {
    this.#content.replace(mountContent, content);
  }

  protected override _tearDown(options: foundry.applications.api.ApplicationV2.ClosingOptions): void {
    this.#content.remove();
    super._tearDown(options);
  }
}

/** Have Foundry know the pages that hold change sets. To be called once, during `init`. */
export function registerSetPages(): void {
  Object.assign(CONFIG.JournalEntryPage.dataModels, { [SET_PAGE]: SetData });
  foundry.applications.apps.DocumentSheetConfig.registerSheet(JournalEntryPage, MODULE_ID, SetPageSheet, {
    types: [SET_PAGE],
    makeDefault: true,
    label: `${LANG}.SetPage.Sheet`,
  });
}
