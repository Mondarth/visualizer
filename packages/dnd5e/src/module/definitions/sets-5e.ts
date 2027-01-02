import type { Blocks, EditionSet, RuleSet } from '@mondarth/visualizer-api';
import { blocksOf } from '@mondarth/visualizer-api';

import disengageOnce from '../../sets/disengage-once.json';
import edition2014 from '../../sets/dnd5e-2014.json';
import edition2024 from '../../sets/dnd5e-2024.json';
import potionAsAction from '../../sets/potion-as-action.json';
import twoReactions from '../../sets/two-reactions.json';

/*
 * The sets are plain data, in the files of `src/sets`. TypeScript does not know the exact types of what it reads from those, so the
 * tests check them, as Visualizer does when it loads them.
 */

/** The editions of D&D that dnd5e supports. 2014 has the same names as 2024, as far as they are used here. */
export const editions5e = [edition2024, edition2014] as readonly EditionSet[];

/** The homebrew that comes with the module, as examples. All of it is off until a GM turns it on. */
export const houseRules5e = [twoReactions, potionAsAction, disengageOnce] as readonly RuleSet[];

/** What the editions come to, without any change set. */
export const blocks5e = blocksOf(editions5e) as [in2024: Blocks, in2014: Blocks];
