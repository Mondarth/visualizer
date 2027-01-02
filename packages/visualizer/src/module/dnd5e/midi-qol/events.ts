import type { PlaySource } from '@mondarth/visualizer-api';
import { isHidden } from '@module/dnd5e/card-reading';
import { activityData, damageParts, known } from '@module/dnd5e/events';
import { announceRequest } from '@module/dnd5e/concentration';
import type { Dnd5eMessage } from '@module/dnd5e/types';
import type { DomainEvent } from '@module/dnd5e/definitions/vocabulary-5e';
import type { MidiCard } from '@module/dnd5e/midi-qol/card-refiner';
import { requestedDc } from '@module/dnd5e/midi-qol/concentration';

/**
 * What midi-qol shows differently from dnd5e: it writes attack and damage rolls on the activity's own card, attacks together
 * with whether they hit. Its saves are messages of dnd5e's, and so is everything else.
 */
export const midiEvents: PlaySource<DomainEvent> = {
  id: 'midi-qol',
  start: (announce, listen) => {
    listen('createChatMessage', document => {
      const dc = requestedDc(document.content);
      const message = document as unknown as Dnd5eMessage;
      const subject = dc === undefined ? undefined : message.getAssociatedActor()?.uuid;
      if (subject) announceRequest(announce, message, subject, dc);
    });
    listen('updateChatMessage', (document, changed) => {
      const { midi: news } = (changed.system ?? {}) as { midi?: MidiCard };
      const message = document as unknown as Dnd5eMessage;
      const { midi } = message.system as { midi?: MidiCard };
      const subject = midi && message.getAssociatedActor()?.uuid;
      if (!subject) return;
      const common = {
        subject,
        targets: (message.system.targets ?? []).map(({ actor }) => actor),
        card: message.id,
        ...(isHidden(message) && { hidden: true as const }),
        certainty: 'recorded' as const,
        ref: message.uuid,
      };
      // Features can add to the damage, or roll it again, so the latest rolls on the card count.
      const parts = changed.rolls ? damageParts(message.rolls) : [];
      if (parts.length > 0) {
        const critical = midi.state?.isCritical === true;
        const { downgrade = [], ignore = {} } = midi.state?.damageRules ?? {};
        const special = [downgrade, ...Object.values(ignore)].some(types => (types?.length ?? 0) > 0);
        const data = { ...activityData(message), parts, critical, ...(special && { special }) };
        announce({ ...common, event: 'roll.damage', data });
      }
      if (!news?.attackRollCount) return;

      const hits = Object.values(midi.records ?? {}).flatMap(scene => Object.values(scene).map(result => result.hit));
      // Several targets can fare differently, which one answer cannot say.
      const [hit] = new Set(hits).size === 1 ? hits : [];
      announce({
        ...common,
        event: 'roll.attack',
        data: known({
          ...activityData(message),
          total: message.rolls[0]?.total,
          critical: midi.state?.isCritical === true,
          fumble: midi.state?.isFumble === true,
          hit,
          mastery: message.rolls[0]?.options?.mastery,
        }),
      });
    });
  },
};
