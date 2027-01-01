import type { Ruleset } from '@module/model/definition';
import { CONCENTRATION_DC } from '@module/model/definitions/formulas-5e';
import { readOperand } from '@module/model/evaluate';
import type { Observation } from '@module/model/runtime';

/** An effect that outlasts the Concentration that sustained it. */
export interface Remnant {
  /** The UUID of the actor that has it. */
  target: string;
  name: string;
}

/** What was seen of one moment in which Concentration was at stake. */
export interface ConcentrationEvidence {
  /** Tells it from the others. Counts up. */
  id: number;
  /** The UUID of whoever concentrates. */
  actor: string;
  /** The UUIDs of the effects that show the Concentration. */
  effects: string[];
  /** The UUID of what is concentrated on, and the ID of the card it was used from. */
  item?: string;
  card?: string;
  /** Damage while concentrating. Missing if this is about its end. */
  damage?: {
    amount: number;
    /** Whether it left no Hit Points, which ends Concentration without a save. */
    dropped?: true;
    /** Whether whoever applied it said that no save is needed. */
    waived?: true;
    /** The rules that apply, `2024` if missing. */
    ruleset?: Ruleset;
  };
  /** The save that was asked for, or `null` if there was time to, and nobody did. */
  asked?: { dc?: number } | null;
  save?: { total?: number; dc?: number; success?: boolean };
  /** Whether Concentration ended. `false` only once there was time for it. */
  ended?: boolean;
  /** What it left behind. Missing until there was time to clear it away. */
  remnants?: Remnant[];
}

/** What is seen to without anybody having to do it. */
export interface Care {
  /** Asking for a save after damage. */
  asks: boolean;
  /** Ending Concentration after a failed save. */
  endsOnFailure: boolean;
  /** Ending Concentration at 0 Hit Points. */
  endsOnDrop: boolean;
  /** Ending the effects that Concentration sustained. */
  clears: boolean;
}

interface Found {
  /** The UUID of whoever concentrates. */
  target: string;
  chart: 'concentration';
  nodes: string[];
  result: 'expected' | 'explained' | 'differs' | 'unknown';
  reasons: ('waived' | 'legendaryResistance')[];
}

/** Whether a save was asked for after damage, and against which DC. */
export interface AskedFinding extends Found {
  step: 'asked';
  /** The rules that gave the DC. Missing in what was kept before they were noted. */
  ruleset?: Ruleset;
  amount: number;
  expected: number;
  /** Nothing, if no save was asked for. */
  actual?: number;
}

/** Whether Concentration ended when it should. */
export interface EndedFinding extends Found {
  step: 'ended';
  because: 'failed' | 'dropped';
  actual: boolean;
}

/** Whether the effects ended with it. */
export interface ClearedFinding extends Found {
  step: 'cleared';
  actual: Remnant[];
}

export type ConcentrationFinding = AskedFinding | EndedFinding | ClearedFinding;

/** Older ones are dropped. */
const KEPT = 50;

/**
 * Take in what an event shows of Concentration.
 * @param all - What was gathered so far, oldest first
 * @param observation - The event
 * @returns What is gathered now. The same array, if the event shows nothing of it
 */
export function gatherConcentration(
  all: readonly ConcentrationEvidence[],
  observation: Observation,
): readonly ConcentrationEvidence[] {
  const { event, subject, data, provenance } = observation;
  const add = (more: Omit<ConcentrationEvidence, 'id' | 'actor'>): readonly ConcentrationEvidence[] =>
    [...all, { id: (all.at(-1)?.id ?? 0) + 1, actor: subject, ...more }].slice(-KEPT);
  /**
   * Add to the first that waits for something. Damage that comes quickly is saved against in turn.
   * @param waits - Whether one does
   * @param more - What to add
   * @returns What is gathered now
   */
  const complete = (
    waits: (known: ConcentrationEvidence) => boolean,
    more: Partial<ConcentrationEvidence>,
  ): readonly ConcentrationEvidence[] => {
    const index = all.findIndex(one => one.actor === subject && one.damage && !one.ended && waits(one));
    const known = all[index];
    return known ? all.with(index, { ...known, ...more }) : all;
  };

  if (event === 'concentration.damaged') return add(data as Omit<ConcentrationEvidence, 'id' | 'actor'>);
  if (event === 'save.requested') return complete(({ asked }) => !asked, { asked: data });
  if (event === 'roll.save' && data['kind'] === 'concentration') {
    const { dc } = data;
    const isDue = ({ damage, save }: ConcentrationEvidence): boolean => !save && !damage?.dropped;
    // Several can be open, and be saved against in any order.
    const matches = all.some(known => known.actor === subject && isDue(known) && known.asked?.dc === dc);
    return complete(known => isDue(known) && (!matches || known.asked?.dc === dc), { save: data });
  }
  if (event !== 'effect.removed' || !((data['statuses'] ?? []) as string[]).includes('concentrating')) return all;

  const effect = data['effect'] as string;
  const told = all.map(known => (known.effects.includes(effect) && !known.ended ? { ...known, ended: true } : known));
  // Turning it off leaves everything else as it is.
  if (provenance.ref !== 'deleteActiveEffect') return told;
  const before = all.findLast(known => known.effects.includes(effect));
  const [item = before?.item] = (data['sources'] ?? []) as string[];
  return [
    ...told,
    {
      id: (all.at(-1)?.id ?? 0) + 1,
      actor: subject,
      effects: [effect],
      ...(item !== undefined && { item }),
      ...(before?.card !== undefined && { card: before.card }),
    },
  ].slice(-KEPT);
}

/**
 * Note what has not happened, once there was enough time for it.
 * @param evidence - What was seen
 * @param remnantsOf - Finds what an effect that is gone left behind
 * @returns What is known now. The same, if there is nothing to wait for, or if it takes a person
 */
export function settle(
  evidence: ConcentrationEvidence,
  remnantsOf: (effects: readonly string[]) => Remnant[],
): ConcentrationEvidence {
  const { damage, asked, save, ended, effects } = evidence;
  if (!damage) return evidence.remnants ? evidence : { ...evidence, remnants: remnantsOf(effects) };
  if (ended !== undefined) return evidence;
  if (damage.dropped || save?.success === false) return { ...evidence, ended: false };
  return asked === undefined && !save ? { ...evidence, asked: null } : evidence;
}

/**
 * Compare what became of Concentration with what the rules lead one to expect.
 * @param evidence - What was seen
 * @param care - What is seen to without anybody having to do it
 * @param canResist - Whether whoever concentrates can turn a failed save into a success
 * @returns What was found. What somebody can still do is left out
 */
export function compareConcentration(
  evidence: ConcentrationEvidence,
  care: Care,
  canResist: boolean,
): ConcentrationFinding[] {
  const { actor, damage, asked, save, ended, remnants } = evidence;
  const found = { target: actor, chart: 'concentration', reasons: [] } as const;
  if (!damage) {
    if (!remnants || (remnants.length > 0 && !care.clears)) return [];
    const result = remnants.length > 0 ? 'differs' : 'expected';
    return [{ ...found, reasons: [], step: 'cleared', nodes: ['concentrating'], actual: remnants, result }];
  }

  const findings: ConcentrationFinding[] = [];
  const { amount, dropped, waived, ruleset = '2024' } = damage;
  const dc = asked?.dc ?? save?.dc;
  const isLeftOut = asked === null && !save;
  const expected = readOperand({ calculated: CONCENTRATION_DC }, { ruleset, event: { amount } });
  if (typeof expected === 'number' && !dropped && (dc !== undefined || (isLeftOut && (waived === true || care.asks)))) {
    findings.push({
      ...found,
      step: 'asked',
      nodes: ['tested'],
      ruleset,
      amount,
      expected,
      ...(dc !== undefined && { actual: dc }),
      result: dc === expected ? 'expected' : dc === undefined && waived ? 'explained' : 'differs',
      reasons: dc === undefined && waived ? ['waived'] : [],
    });
  }
  const because = dropped ? 'dropped' : save?.success === false ? 'failed' : undefined;
  const isSeenTo = dropped ? care.endsOnDrop : care.endsOnFailure;
  if (because && (ended || (ended === false && isSeenTo))) {
    const isDoubtful = !ended && because === 'failed' && canResist;
    findings.push({
      ...found,
      step: 'ended',
      nodes: ['tested'],
      because,
      actual: ended,
      result: ended ? 'expected' : isDoubtful ? 'unknown' : 'differs',
      reasons: isDoubtful ? ['legendaryResistance'] : [],
    });
  }
  return findings;
}
