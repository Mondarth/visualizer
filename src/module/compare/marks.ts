import type { Localize } from '@module/lib/localize';
import { LANG } from '@module/lib/localize';
import { nestedId } from '@module/model/compose';
import type { MachineDefinition } from '@module/model/definition';
import type { DamageFinding, EffectsFinding, Finding, OutcomeFinding, Reason } from './compare';

/** What was found at a state of a chart. */
export interface Mark {
  /** How many of them differ from what was expected. */
  differs: number;
  /** Both sides of each finding. */
  lines: { label: string; value: string }[];
}

/** Finds the words for what was found. */
export interface Words {
  text: Localize;
  /** Names an actor, by its UUID. */
  nameOf: (actor: string) => string;
  /** Names a type of damage. */
  typeOf: (type: string) => string;
}

const PREFIX = `${LANG}.Compare`;
/** Why less of the damage counts, which is part of the calculation. */
const SPARED: Reason[] = ['evasion', 'uncannyDodge'];
const SHARES: Record<number, string> = { 0: '0', 0.5: '½' };

/**
 * Say how the expected damage was worked out.
 * @param finding - What was found
 * @param words - Finds the words
 * @returns The calculation, or `undefined` if nothing had to be worked out
 */
function describeSum(finding: DamageFinding, words: Words): string | undefined {
  const { parts, share, reasons } = finding;
  const { text, typeOf } = words;
  if (share === 1 && parts.length === 1 && parts[0]?.traits.length === 0) return undefined;
  const terms = parts.map(({ amount, type = '', traits }) => {
    const known = traits.map(trait => text(`${PREFIX}.Trait.${trait}`)).join(', ');
    return [`${amount}`, typeOf(type), known && `(${known})`].filter(Boolean).join(' ');
  });
  const sum = terms.join(' + ');
  if (share === 1) return sum;
  const why = SPARED.filter(reason => reasons.includes(reason)).map(
    reason => ` (${text(`${PREFIX}.Reason.${reason}`)})`,
  );
  return `${terms.length > 1 ? `(${sum})` : sum} × ${SHARES[share] ?? share}${why.join('')}`;
}

/**
 * Say what was found of damage.
 * @param finding - What was found
 * @param words - Finds the words
 * @returns Both sides
 */
function describeDamage(finding: DamageFinding, words: Words): string[] {
  const sum = describeSum(finding, words);
  const expected = `${finding.expected}${sum === undefined ? '' : ` = ${sum}`}`;
  return [
    words.text(`${PREFIX}.Expected`, { value: expected }),
    words.text(`${PREFIX}.Applied`, { value: `${finding.actual}` }),
  ];
}

/**
 * Say what was found of an attack or a save.
 * @param finding - What was found
 * @param words - Finds the words
 * @returns Both sides
 */
function describeOutcome(finding: OutcomeFinding, words: Words): string[] {
  const { text } = words;
  const { step, expected, actual, total, against, otherDc } = finding;
  const outcome = (is: boolean): string => text(`${PREFIX}.Outcome.${step}.${is ? 'yes' : 'no'}`);
  const roll =
    total === undefined || against === undefined
      ? ''
      : ` (${text(`${PREFIX}.Roll.${step}`, { total: `${total}`, against: `${against}` })})`;
  return [
    ...(expected === undefined ? [] : [text(`${PREFIX}.Expected`, { value: `${outcome(expected)}${roll}` })]),
    text(`${PREFIX}.Actual`, { value: `${outcome(actual)}${expected === undefined ? roll : ''}` }),
    ...(otherDc === undefined ? [] : [text(`${PREFIX}.OtherDc`, { dc: `${otherDc}` })]),
  ];
}

/**
 * Say what was found of effects.
 * @param finding - What was found
 * @param words - Finds the words
 * @returns Both sides
 */
function describeEffects(finding: EffectsFinding, words: Words): string[] {
  const { expected, actual } = finding;
  const { text } = words;
  const list = (names: string[]): string => names.join(', ') || text(`${PREFIX}.NoEffects`);
  return [text(`${PREFIX}.Expected`, { value: list(expected) }), text(`${PREFIX}.Applied`, { value: list(actual) })];
}

/**
 * Say what was found.
 * @param finding - What was found
 * @param words - Finds the words
 * @returns Whom it is about, and both sides with the reasons
 */
export function describeFinding(finding: Finding, words: Words): Mark['lines'][number] {
  const { text, nameOf } = words;
  const { target, step, result, reasons } = finding;
  const sides =
    finding.step === 'damage'
      ? describeDamage(finding, words)
      : finding.step === 'effects'
        ? describeEffects(finding, words)
        : describeOutcome(finding, words);
  const why = reasons.filter(reason => !SPARED.includes(reason)).map(reason => text(`${PREFIX}.Reason.${reason}`));
  if (result === 'differs') why.push(text(`${PREFIX}.NoReason`));
  if (result === 'unknown') why.unshift(text(`${PREFIX}.Unknown`));
  return { label: text(`${PREFIX}.Step.${step}`, { name: nameOf(target) }), value: [...sides, ...why].join(' · ') };
}

/**
 * Put what was found at the states of an activity's charts that it belongs to.
 * @param findings - What was found
 * @param machines - The machines of the activity, the source's own first
 * @param words - Finds the words
 * @returns The marks, by the IDs that the states have when nested
 */
export function marksOf(
  findings: readonly Finding[],
  machines: readonly MachineDefinition[],
  words: Words,
): Map<string, Mark> {
  const chart = machines.find(({ id }) => id === `${machines[0]?.id ?? ''}.target`);
  const marks = new Map<string, Mark>();
  for (const finding of findings) {
    const node = finding.nodes.find(name => chart?.nodes.some(({ id }) => id === name));
    if (!chart || node === undefined) continue;
    const place = nestedId(chart.id, node);
    const mark = marks.get(place) ?? { differs: 0, lines: [] };
    marks.set(place, {
      differs: mark.differs + (finding.result === 'differs' ? 1 : 0),
      lines: [...mark.lines, describeFinding(finding, words)],
    });
  }
  return marks;
}
