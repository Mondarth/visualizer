import { createSubscriber } from 'svelte/reactivity';

import { MODULE_ID } from '@module/lib/constants';

/** Why somebody may see what a visualization shows of a document. */
export type AccessReason =
  /** They may observe or own the document itself. */
  | 'ownership'
  /** A GM granted it for the actor that the document belongs to. */
  | 'inherited'
  /** A GM granted it for this document. */
  | 'granted';

/** The part of a user that matters here. */
interface Viewer {
  id: string | null;
  name: string;
  isGM: boolean;
}

/** An actor or item, as far as it matters here. */
export interface Guarded {
  parent?: unknown;
  inCompendium: boolean;
  testUserPermission: (user: never, permission: 'OBSERVER') => boolean;
  getFlag: (scope: typeof MODULE_ID, key: 'viewers') => string[] | undefined;
  setFlag: (scope: typeof MODULE_ID, key: 'viewers', value: string[]) => Promise<unknown>;
}

/** A player, and why they may see something, if they may. */
export interface PlayerAccess {
  id: string;
  name: string;
  reason?: AccessReason;
}

/** What a GM uses to see and change who may see something. */
export interface AccessControl {
  /** The players. Whatever reads it in a Svelte component is told when it changes. */
  read: () => PlayerAccess[];
  /** Grant a player access, or take it back. */
  set: (player: string, granted: boolean) => Promise<void>;
}

const SHOWN_BY = ['updateActor', 'updateItem', 'createUser', 'updateUser', 'deleteUser'] as const;

const isGuarded = (document: unknown): document is Guarded =>
  typeof document === 'object' && document !== null && 'testUserPermission' in document && 'getFlag' in document;

/**
 * Find out why a user may see what the visualizations show of an actor or item. This is the only place that decides it.
 * @param document - The actor or item
 * @param user - The user
 * @returns The reason, or `undefined` if they may not
 */
export function accessReason(document: Guarded, user: Viewer): AccessReason | undefined {
  // Foundry counts a GM as the owner of everything, and an item in an actor's possession as owned like the actor.
  if (document.testUserPermission(user as never, 'OBSERVER')) return 'ownership';
  if (user.id !== null && document.getFlag(MODULE_ID, 'viewers')?.includes(user.id)) return 'granted';
  return isGuarded(document.parent) && accessReason(document.parent, user) ? 'inherited' : undefined;
}

/**
 * Whether the current user may see what the visualizations show of an actor or item.
 * @param document - The actor or item
 * @returns Whether they may
 */
export function canView(document: unknown): boolean {
  return Boolean(isGuarded(document) && game.user && accessReason(document, game.user));
}

/**
 * Let a GM decide who may see what the visualizations show of an actor or item.
 * @param document - The actor or item
 * @returns The control, or `undefined` if there is nothing for the current user to decide. What is in a compendium
 * goes by the ownership of the compendium alone
 */
export function accessControl(document: unknown): AccessControl | undefined {
  if (!game.user?.isGM || !isGuarded(document) || document.inCompendium) return undefined;
  const subscribe = createSubscriber(update => {
    const hooks = SHOWN_BY.map(hook => [hook, Hooks.on(hook, update)] as const);
    return () => {
      for (const [hook, id] of hooks) Hooks.off(hook, id);
    };
  });
  return {
    read: () => {
      subscribe();
      return [...(game.users ?? [])].flatMap(user => {
        if (user.isGM || !user.id) return [];
        const reason = accessReason(document, user);
        return [{ id: user.id, name: user.name, ...(reason && { reason }) }];
      });
    },
    set: async (player, granted) => {
      const others = (document.getFlag(MODULE_ID, 'viewers') ?? []).filter(id => id !== player);
      await document.setFlag(MODULE_ID, 'viewers', granted ? [...others, player] : others);
    },
  };
}
