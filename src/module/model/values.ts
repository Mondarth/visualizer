import type { Role } from './definition';

/**
 * Name a value that a machine keeps count of itself. Without dots: Foundry takes one in a key of what it stores for an object
 * within another.
 * @param role - The participant that it is about
 * @param path - Its path, such as `turn.attacks`
 * @returns The key that it has among the machine's values
 */
export const valueKey = (role: Role, path: string): string => `${role}/${path.replaceAll('.', '/')}`;
