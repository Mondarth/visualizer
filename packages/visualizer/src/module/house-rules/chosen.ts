import { MODULE_ID } from '@module/lib/constants';

/**
 * Find the change sets that a GM turned on.
 * @returns Their IDs, the one that decides first
 */
export const chosenSets = (): string[] => game.settings.get(MODULE_ID, 'houseRules');
