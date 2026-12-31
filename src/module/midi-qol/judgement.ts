import type { JudgedTarget, Judgement } from '@module/compare/compare';
import type { Dnd5eMessage } from '@module/dnd5e/types';
import type { MidiCard } from './card-refiner';

/** What is used of midi-qol's own interface. */
interface MidiApi {
  configSettings?: () => { autoApplyDamage?: string; optionalRules?: { activeDefence?: boolean } };
}

/**
 * Read what midi-qol decided about each target, which it keeps on the card of the activity.
 * @param card - The ID of the card
 * @returns What it decided, or `undefined` if the card is not one that it works through
 */
export function midiJudgement(card: string): Judgement | undefined {
  const message = game.messages?.get(card) as unknown as Dnd5eMessage | undefined;
  const { midi } = (message?.system ?? {}) as { midi?: MidiCard };
  if (!message || !midi) return undefined;
  const { state = {}, progress = {}, attackRollCount } = midi;
  const { otherDamageMatched, ammunitionDamageMatched } = state;

  const { MidiQOL } = globalThis as { MidiQOL?: MidiApi };
  const settings = MidiQOL?.configSettings?.() ?? {};
  const targets: Record<string, JudgedTarget> = {};
  for (const result of Object.values(midi.records ?? {}).flatMap(scene => Object.values(scene))) {
    const token = fromUuidSync(result.uuid ?? '') as { actor?: { uuid?: string } | null } | null;
    const actor = token?.actor?.uuid;
    if (!actor || !result.targets) continue;
    const { hit, saved, saveTotal, uncannyDodge, superSaver, semiSuperSaver, otherDamage, ammunitionDamage } = result;
    const { acDisplay } = result;
    // With Active Defence the target rolls, which is another rule. Total cover has no number.
    const ac = settings.optionalRules?.activeDefence || !/^-?\d+$/.test(acDisplay ?? '') ? null : Number(acDisplay);
    const isMatched = otherDamageMatched ?? ammunitionDamageMatched ?? false;
    targets[actor] = {
      // Whoever is missed is only left out.
      ...((hit ?? (attackRollCount && progress.finished ? false : undefined)) !== undefined && { hit: hit === true }),
      ...(saved !== undefined && { saved }),
      ...(typeof saveTotal === 'number' && { saveTotal }),
      ...(acDisplay && { ac }),
      ...((superSaver || semiSuperSaver) && { evasion: superSaver ? ('whole' as const) : ('saved' as const) }),
      ...(uncannyDodge && { uncannyDodge }),
      ...(isMatched && { apart: otherDamage === true || ammunitionDamage === true }),
    };
  }
  const total = attackRollCount ? message.rolls[0]?.total : undefined;
  return {
    finished: progress.finished === true,
    applied: progress.finished === true && settings.autoApplyDamage?.includes('yes') === true,
    ...(total !== undefined && { attackTotal: total }),
    targets,
  };
}
