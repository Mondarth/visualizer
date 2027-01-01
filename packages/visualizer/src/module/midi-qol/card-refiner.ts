import type { CardRefiner } from '@module/dnd5e/card-reading';
import { awaitsApplication } from '@module/dnd5e/card-reading';
import type { Dnd5eMessage } from '@module/dnd5e/types';
import { MODULE_ID } from '@module/lib/constants';
import type { Wait } from '@module/model/definition';

interface MidiResult {
  /** The UUID of the token. */
  uuid?: string;
  targets?: boolean;
  hit?: boolean;
  saved?: boolean;
  saveTotal?: number | null;
  /** The Armor Class, as text. */
  acDisplay?: string | null;
  superSaver?: boolean;
  semiSuperSaver?: boolean;
  uncannyDodge?: boolean;
  /** Whether the damage of an activity's extra effect, or of ammunition, is meant for it. */
  otherDamage?: boolean;
  ammunitionDamage?: boolean;
}

/** What midi-qol keeps on a card while it works through the activity. Read from its 14.7 source. */
export interface MidiCard {
  attackRollCount?: number;
  damageRollCount?: number;
  progress?: { savesResolved?: boolean; finished?: boolean };
  /** Absent until midi-qol knows the targets. */
  state?: {
    isCritical?: boolean;
    isFumble?: boolean;
    otherDamageMatched?: boolean;
    ammunitionDamageMatched?: boolean;
    /** What of the target's traits the attacker ignores or weakens. */
    damageRules?: { downgrade?: string[]; ignore?: Partial<Record<string, string[]>> } | null;
  };
  /** By scene, then token. */
  records?: Record<string, Record<string, MidiResult>>;
}

/**
 * Work out who midi-qol is waiting for, where dnd5e's own card does not show it.
 * @param midi - midi-qol's part of the card
 * @param results - Every target's result
 * @param message - The card
 * @returns Who has to do what, or `undefined` if nobody
 */
function findWait(midi: MidiCard, results: MidiResult[], message: Dnd5eMessage): Wait | undefined {
  const area = message.getAssociatedActivity()?.target;
  const skipped = message.flags?.[MODULE_ID]?.areaSkipped;
  if (!midi.state && !skipped && area?.prompt && area.template.type) return { role: 'source', for: 'placement' };
  const type = message.system.activity?.type;
  if (type === 'save' && !midi.progress?.savesResolved && !midi.progress?.finished)
    return { role: 'target', for: 'roll' };
  if (type !== 'attack') return undefined;
  if (!midi.attackRollCount) return { role: 'source', for: 'roll' };
  // It stops here for the damage roll, and for whatever features ask before it.
  const undecided = !midi.progress?.finished && !midi.damageRollCount && results.some(({ hit }) => hit);
  return undecided ? { role: 'source', for: 'choice' } : undefined;
}

/** midi-qol rolls attacks and saves on the activity's own card, instead of in messages of their own. */
export const midiCardRefiner: CardRefiner = {
  id: 'midi-qol',
  refine: (reading, message, context) => {
    const { midi, activity } = message.system as { midi?: MidiCard; activity?: { type: string } };
    if (!midi) return reading;
    const results = Object.values(midi.records ?? {}).flatMap(scene => Object.values(scene));
    const { waitsFor: plainWait, ...rest } = reading;

    const affected = results.some(result =>
      activity?.type === 'attack' ? result.hit : result.targets && !result.saved,
    );
    const unapplied =
      (activity?.type === 'attack' || activity?.type === 'save') &&
      midi.progress?.finished === true &&
      affected &&
      awaitsApplication(message, context);
    const waitsFor =
      findWait(midi, results, message) ??
      (unapplied ? ({ role: 'target', for: 'application' } as const) : undefined) ??
      (plainWait?.for === 'application' ||
      (plainWait?.for === 'damage' && !midi.damageRollCount && !midi.progress?.finished)
        ? plainWait
        : undefined);
    const refined = { ...rest, ...(waitsFor && { waitsFor }) };
    if (!refined.attack || !midi.attackRollCount) return refined;

    const hit = results.length > 0 ? results.some(result => result.hit) : undefined;
    const { data } = refined.attack;
    return {
      ...refined,
      kind: 'attack',
      attack: {
        ...refined.attack,
        data: {
          ...data,
          hit,
          critical: midi.state?.isCritical === true,
          killed: data.killed === true ? hit !== false : data.killed,
        },
      },
    };
  },
};
