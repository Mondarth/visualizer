import type { RecordedUse } from '@mondarth/visualizer-api';
import type { Dnd5eActor, Dnd5eMessage } from '@module/dnd5e/types';

const HALBERD = {
  id: 'halberd',
  name: 'Halberd',
  type: 'weapon',
  uuid: 'Actor.merric.Item.halberd',
  properties: new Set(['hvy', 'rch', 'two']),
};

/** The bear that gets attacked, as dnd5e lists it on a card. */
export const BEAR = { actor: 'Actor.bear', ac: 11, name: 'Black Bear', token: 'Scene.scene.Token.bear' };

const document = {
  halberd: {
    getFlag: () => undefined,
    system: { identifier: 'halberd', attackType: 'melee', type: { baseItem: 'halberd' } },
  },
  bless: { getFlag: () => undefined, system: { identifier: 'bless' } },
};

/**
 * Create a chat message as dnd5e makes it.
 * @param message - What differs from the card of a Halberd attack
 * @param system - What differs in its system data
 * @returns The message
 */
export function createMessage(message: Partial<Dnd5eMessage> = {}, system: object = {}): Dnd5eMessage {
  return {
    id: 'card',
    uuid: 'ChatMessage.card',
    type: 'usage',
    whisper: [],
    blind: false,
    speaker: { actor: 'merric', token: 'merric-token' },
    rolls: [],
    system: {
      activity: { id: 'attack', type: 'attack' },
      item: HALBERD,
      activation: { type: 'action' },
      targets: [BEAR],
      effects: [],
      ...system,
    },
    getAssociatedActor: () => ({ uuid: 'Actor.merric' }),
    getAssociatedActivity: () => undefined,
    getAssociatedItem: () => document.halberd as never,
    ...message,
  };
}

/**
 * Create the card of Bless.
 * @param system - What differs in its system data
 * @returns The message
 */
export function createBlessCard(system: object = {}): Dnd5eMessage {
  return createMessage(
    { id: 'bless', uuid: 'ChatMessage.bless', getAssociatedItem: () => document.bless as never },
    {
      activity: { id: 'cast', type: 'utility' },
      item: { id: 'bless', name: 'Bless', type: 'spell', uuid: 'Actor.merric.Item.bless' },
      effects: ['.ActiveEffect.blessed'],
      concentration: 'concentrating',
      deltas: { actor: [{ keyPath: 'system.spells.spell1.value' }] },
      ...system,
    },
  );
}

/**
 * Create an actor.
 * @param actor - What differs from one with nothing
 * @returns The actor
 */
export function createActor(actor: Partial<Dnd5eActor> = {}): Dnd5eActor {
  return { uuid: 'Actor.merric', items: [], effects: [], system: {}, ...actor };
}

/**
 * Create an effect on an actor.
 * @param effect - What differs from one of unknown origin
 * @returns The effect
 */
export function createActorEffect(effect: object = {}): never {
  return { id: 'effect', origin: null, system: {}, _stats: {}, ...effect } as never;
}

/**
 * Create a recorded use.
 * @param use - What differs from an action that Merric used in its own turn
 * @returns The use
 */
export function createUse(use: Partial<RecordedUse> = {}): RecordedUse {
  return {
    id: 'use',
    card: use.id ?? 'use',
    source: 'dnd5e',
    combatant: 'merric',
    turn: { round: 1, combatant: 'merric' },
    name: 'Something',
    targets: [],
    kind: 'use',
    activation: 'action',
    identifier: '',
    spellSlot: false,
    ...use,
  };
}

/**
 * Create a recorded attack that hit the bear with a Halberd.
 * @param use - What differs
 * @param data - What differs in what is known of the attack
 * @returns The use
 */
export function createAttack(use: Partial<RecordedUse> = {}, data: Record<string, unknown> = {}): RecordedUse {
  return createUse({
    name: 'Halberd',
    kind: 'attack',
    identifier: 'halberd',
    attack: {
      data: {
        weapon: 'halberd',
        baseItem: 'halberd',
        properties: ['hvy', 'rch', 'two'],
        mastery: 'cleave',
        melee: true,
        target: BEAR.token,
        hit: true,
        critical: false,
        killed: false,
        activation: 'action',
        ...data,
      },
    },
    ...use,
  });
}

/** A damage roll, as dnd5e makes them. Tests install it as `CONFIG.Dice.DamageRoll`. */
export class FakeDamageRoll {
  readonly total?: number;

  constructor(
    total: number | undefined,
    readonly options: NonNullable<Dnd5eMessage['rolls'][number]['options']> = {},
    readonly formula = '',
  ) {
    if (total !== undefined) this.total = total;
  }
}

/** Foundry's rolls, as far as the most that `2d4 + 2` and the like can give. Tests install it as `Roll`. */
export const FakeRoll = {
  create: (formula: string) => ({
    evaluateSync: ({ maximize }: { maximize?: boolean }): { total: number } => {
      const [, count, faces, bonus = 0] = /^(\d+)d(\d+)(?: \+ (\d+))?$/.exec(formula) ?? [];
      if (!maximize || count === undefined) throw new Error(`Cannot roll ${formula}`);
      return { total: Number(count) * Number(faces) + Number(bonus) };
    },
  }),
};
