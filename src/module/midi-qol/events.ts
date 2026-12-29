import { isHidden } from '@module/dnd5e/card-reading';
import { activityData, known } from '@module/dnd5e/events';
import type { Dnd5eMessage } from '@module/dnd5e/types';
import type { PlaySource } from '@module/events/catalogue';
import type { MidiCard } from './card-refiner';

/**
 * What midi-qol shows differently from dnd5e: it writes attack rolls on the activity's own card, together with whether
 * they hit. Its saves are messages of dnd5e's, and so is everything else.
 */
export const midiEvents: PlaySource = {
  id: 'midi-qol',
  start: announce => {
    Hooks.on('updateChatMessage', (document, changed) => {
      const { midi: news } = (changed.system ?? {}) as { midi?: MidiCard };
      const message = document as unknown as Dnd5eMessage;
      const subject = news?.attackRollCount ? message.getAssociatedActor()?.uuid : undefined;
      if (!subject) return;

      const { midi } = message.system as { midi?: MidiCard };
      const hits = Object.values(midi?.records ?? {}).flatMap(scene => Object.values(scene).map(result => result.hit));
      // Several targets can fare differently, which one answer cannot say.
      const [hit] = new Set(hits).size === 1 ? hits : [];
      announce({
        event: 'roll.attack',
        subject,
        targets: (message.system.targets ?? []).map(({ actor }) => actor),
        card: message.id,
        ...(isHidden(message) && { hidden: true }),
        certainty: 'recorded',
        ref: message.uuid,
        data: known({
          ...activityData(message),
          total: message.rolls[0]?.total,
          critical: midi?.state?.isCritical === true,
          hit,
        }),
      });
    });
  },
};
