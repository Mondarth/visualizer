import type { ChangeSet, EditionSet, RuleSet } from '@mondarth/visualizer-api';
import { MODULE_ID } from '@module/lib/constants';

/** The type of a journal page that holds a change set, as Foundry names it. */
export const SET_PAGE = `${MODULE_ID}.set` as const;

/** A change set as a page keeps it. The page's own name is what it is called. */
export type SetOnPage = Omit<ChangeSet, 'label'> & {
  kind: (EditionSet | RuleSet)['kind'];
} & Partial<Pick<EditionSet, 'version' | 'vocabularyOf'>>;

type Text<Options extends foundry.data.fields.StringField.Options> = foundry.data.fields.StringField<Options>;

/** What a page keeps of a change set, in Foundry's terms. */
interface SetSchema extends foundry.data.fields.DataSchema {
  id: Text<{ required: true }>;
  hint: Text<{ required: true }>;
  kind: Text<{ required: true; choices: SetOnPage['kind'][]; initial: 'homebrew' }>;
  system: Text<{ required: true }>;
  source: Text<{ required: true }>;
  version: foundry.data.fields.NumberField<{ required: false; integer: true; min: 1 }>;
  vocabularyOf: Text<{ required: false; blank: false }>;
  changes: foundry.data.fields.ArrayField<foundry.data.fields.ObjectField>;
}

/** The data of a journal page that holds a change set. */
export class SetData extends foundry.abstract.TypeDataModel<SetSchema, JournalEntryPage.Implementation> {
  static override defineSchema(): SetSchema {
    const { ArrayField, NumberField, ObjectField, StringField } = foundry.data.fields;
    return {
      id: new StringField({ required: true }),
      hint: new StringField({ required: true }),
      kind: new StringField({ required: true, choices: ['homebrew', 'correction', 'system'], initial: 'homebrew' }),
      system: new StringField({ required: true }),
      source: new StringField({ required: true }),
      version: new NumberField({ required: false, integer: true, min: 1 }),
      vocabularyOf: new StringField({ required: false, blank: false }),
      // Checked as a set is put in force, and not here: Foundry would hide a page that does not pass.
      changes: new ArrayField(new ObjectField()),
    };
  }
}
