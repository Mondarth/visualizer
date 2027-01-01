import { expect, test } from 'vitest';

import { watchDisengage } from '@module/dnd5e/disengage';
import type { Announcement } from '@module/events/catalogue';
import { installFoundryMocks } from '../../mocks/foundry';
import { listen } from '../../mocks/game-system';
import { createMessage } from '../../mocks/live';

const hear = (hook: 'createChatMessage' | 'createActiveEffect', document: object): Announcement[] => {
  const { hooks } = installFoundryMocks();
  const heard: Announcement[] = [];
  watchDisengage(announcement => heard.push(announcement), listen);
  hooks.run(hook, document);
  return heard;
};
const used = (activity: object | undefined, identifier = 'cunning-action', message: object = {}): object =>
  createMessage({
    getAssociatedActivity: () => activity as never,
    getAssociatedItem: () => ({ system: { identifier } }) as never,
    ...message,
  });
const ICON = 'systems/dnd5e/icons/svg/action/disengage.svg';

test.each([
  ['an activity of that name', used({ name: 'Disengage' })],
  ['an activity of a longer name', used({ name: 'Step of the Wind: Disengage' })],
  ["dnd5e's icon for it, in any language", used({ name: 'Rückzug', img: ICON })],
  ['an item for it', used({ name: '' }, 'disengage')],
])('is taken with %s', (_name, message) => {
  expect(hear('createChatMessage', message)).toMatchObject([
    { event: 'disengage', subject: 'Actor.merric', card: 'card', ref: 'ChatMessage.card' },
  ]);
});

test.each([
  ['another action', used({ name: 'Dash', img: 'dash.svg' })],
  ['something that is gone', used(undefined, '', { getAssociatedItem: () => undefined })],
  ['a roll', used({ name: 'Disengage' }, '', { type: 'damage' })],
  ['something that nobody used', used({ name: 'Disengage' }, '', { getAssociatedActor: () => undefined })],
])('is not taken with %s', (_name, message) => {
  expect(hear('createChatMessage', message)).toEqual([]);
});

test.each([
  ['by its name', {}, 1],
  ['by its icon', { name: 'Zurückgezogen', img: ICON }, 1],
  ['unless it is another', { name: 'Dashing', img: null }, 0],
  ['unless it is off', { active: false }, 0],
  ['unless it is on an item', { parent: { documentName: 'Item', uuid: 'Item.cloak' } }, 0],
  ['unless it is on nothing', { parent: null }, 0],
])('is told from its effect %s', (_name, more, times) => {
  const parent = { documentName: 'Actor', uuid: 'Actor.merric' };
  const heard = hear('createActiveEffect', { name: 'Disengaged', active: true, uuid: 'effect', parent, ...more });
  expect(heard.map(({ event, subject, ref }) => [event, subject, ref])).toEqual(
    Array.from({ length: times }, () => ['disengage', 'Actor.merric', 'effect']),
  );
});
