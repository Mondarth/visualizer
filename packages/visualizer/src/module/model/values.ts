import type { Role } from './definition';

/** Those named before. They are asked for all the time, and there are only as many as charts have paths. */
const keys = new Map<Role, Map<string, string>>();

/**
 * Name a value that a machine keeps count of itself. Without dots: Foundry takes one in a key of what it stores for an object
 * within another.
 * @param role - The participant that it is about
 * @param path - Its path, such as `turn.attacks`
 * @returns The key that it has among the machine's values
 */
export function valueKey(role: Role, path: string): string {
  const ofRole = keys.get(role) ?? new Map<string, string>();
  keys.set(role, ofRole);
  const key = ofRole.get(path) ?? `${role}/${path.replaceAll('.', '/')}`;
  ofRole.set(path, key);
  return key;
}
