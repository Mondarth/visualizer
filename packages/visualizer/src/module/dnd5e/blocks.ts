import type { Blocks } from '@mondarth/visualizer-api';
import { formulas2014, formulas2024 } from '@module/dnd5e/definitions/formulas-5e';
import { rules2024 } from '@module/dnd5e/definitions/rules-2024';
import { dnd5e2014, dnd5e2024 } from '@module/dnd5e/definitions/vocabulary-5e';

/** What describes both editions of 5e that dnd5e supports. */
export const blocks5e: readonly Blocks[] = [
  { vocabulary: dnd5e2024, formulas: formulas2024, rules: rules2024 },
  { vocabulary: dnd5e2014, formulas: formulas2014 },
];
