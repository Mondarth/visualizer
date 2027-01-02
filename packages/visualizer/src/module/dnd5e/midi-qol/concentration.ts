import type { Care } from '@module/dnd5e/compare/concentration';
import { dnd5eCare } from '@module/dnd5e/concentration';

interface MidiSettings {
  /** How it asks for saves: `chat`, `chatOnly` for dnd5e's own way, `item`, or `none`. */
  doConcentrationCheck?: string;
  /** Whether it ends Concentration. */
  removeConcentration?: boolean;
}

/**
 * Tell what is seen to about Concentration at the moment.
 * @returns What dnd5e does, and midi-qol with its settings, if it is active
 */
export function careOf(): Care {
  const care = dnd5eCare();
  const { MidiQOL } = globalThis as { MidiQOL?: { configSettings?: () => MidiSettings } };
  const settings = MidiQOL?.configSettings?.();
  if (!settings) return care;
  const { doConcentrationCheck = 'none', removeConcentration = false } = settings;
  // With `item`, it makes up something to use, which cannot be told from a use of the player's own.
  const isSeen = ['chat', 'chatOnly'].includes(doConcentrationCheck);
  return {
    ...care,
    asks: care.asks && isSeen,
    endsOnFailure: removeConcentration && isSeen,
    endsOnDrop: removeConcentration,
  };
}

/**
 * Read a request for a save for Concentration, which midi-qol writes as text.
 * @param content - The content of a message
 * @returns The DC, or `undefined` if the message is not a request
 */
export function requestedDc(content: string): number | undefined {
  const [, dc] = /data-dc="(\d+)" data-type="midi-concentration"/.exec(content) ?? [];
  return dc === undefined ? undefined : Number(dc);
}
