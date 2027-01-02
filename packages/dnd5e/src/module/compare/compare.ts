import { calculate, parseFormula } from '@mondarth/visualizer-api';
import type { ConcentrationFinding } from './concentration';
import type { DamagePart, DamageTrait, Defences, Evidence, HouseHealing } from './evidence';

/** What a module that automates play decided about one target. What it did not decide is left out. */
export interface JudgedTarget {
  hit?: boolean;
  saved?: boolean;
  /** The save's total, with what the module added to it, such as for cover. */
  saveTotal?: number;
  /** The Armor Class that the attack was held against, or `null` if it cannot be told. */
  ac?: number | null;
  /** `whole` for Evasion: no damage after a save, and half otherwise. `saved` if only a save helps. */
  evasion?: 'whole' | 'saved';
  uncannyDodge?: boolean;
  /** Whether damage with a condition of its own is meant for it. */
  apart?: boolean;
}

/** What a module that automates play decided. */
export interface Judgement {
  /** Whether it has done all that it does by itself, and that includes applying damage. */
  applied: boolean;
  /** Whether it has applied all effects that it does by itself. */
  gaveEffects?: true;
  /** Whether something that it asks or works out first decides which effects it applies. */
  choosesEffects?: true;
  /** Whether it is done with the activity, whoever applies the damage. */
  finished: boolean;
  /** The attack roll, with what was added to it later. */
  attackTotal?: number;
  /** By the UUID of the actor. */
  targets: Record<string, JudgedTarget>;
}

/** What can explain a difference, or keeps it from being certain. */
export type Reason =
  | 'evasion'
  | 'uncannyDodge'
  | 'legendaryResistance'
  | 'graze'
  | 'apart'
  | 'rules'
  | 'traits'
  | 'modifier'
  | 'autoHit'
  | 'choice'
  | 'full'
  | 'houseRule'
  | 'houseRuleUnpaid';

/** `explained`, if they differ from what the chart says for a known reason. `unknown`, if that cannot be told. */
export type Result = 'expected' | 'explained' | 'differs' | 'unknown';

interface Found {
  /** The UUID of the actor. */
  target: string;
  /** The states of the target's chart that this belongs to. The first that the chart has counts. */
  nodes: string[];
  result: Result;
  reasons: Reason[];
}

/** An attack that hit or missed, or a save that succeeded or failed. */
export interface OutcomeFinding extends Found {
  step: 'hit' | 'save';
  expected?: boolean;
  actual: boolean;
  /** The roll, and what it had to reach. */
  total?: number;
  against?: number;
  /** The DC that was used instead of the activity's. */
  otherDc?: number;
}

/** A part of the damage, and what the target has against it. */
export interface PartTaken extends DamagePart {
  traits: ('immunity' | 'resistance' | 'vulnerability' | 'modifier')[];
}

export interface DamageFinding extends Found {
  /** `healing` if it gives Hit Points back. Then the amounts say how many. */
  step: 'damage' | 'healing';
  expected: number;
  actual: number;
  parts: PartTaken[];
  /** How much of the damage counts, from 0 to 1. */
  share: number;
  /** The change set that it agrees with, if it is one of the reasons. */
  house?: HouseHealing;
}

/** The effects that a target was given, by name. */
export interface EffectsFinding extends Found {
  step: 'effects';
  expected: string[];
  actual: string[];
}

export type Finding = OutcomeFinding | DamageFinding | EffectsFinding | ConcentrationFinding;

const PHYSICAL = ['bludgeoning', 'piercing', 'slashing'];
const HEALING = ['healing', 'temphp', 'maximum'];

/**
 * Tell whether damage is of a type that a trait names.
 * @param type - What the trait names: a type of damage, `ALL`, or `falling` for damage from a fall
 * @param part - The damage
 * @returns Whether it is
 */
const isOf = (type: string, part: DamagePart): boolean =>
  (type === 'ALL' && !HEALING.includes(part.type ?? '')) ||
  type === part.type ||
  (type === 'falling' && part.properties.includes('falling'));

const getsAround = (bypasses: readonly string[], { type = '', properties }: DamagePart): boolean =>
  PHYSICAL.includes(type) && properties.some(property => bypasses.includes(property));

const applies = ({ types, bypasses }: DamageTrait, part: DamagePart): boolean =>
  !getsAround(bypasses, part) && types.some(type => isOf(type, part));

/**
 * Find what a target has against each part of the damage.
 * @param parts - The damage
 * @param defences - What the target has
 * @returns The parts, with the traits that count
 */
function traitsOf(parts: readonly DamagePart[], defences: Defences): PartTaken[] {
  return parts.map(part => ({
    ...part,
    traits: [
      ...(['immunity', 'resistance', 'vulnerability'] as const).filter(trait => applies(defences[trait], part)),
      ...(!getsAround(defences.modifierBypasses, part) &&
      Object.keys(defences.modifiers).some(type => defences.modifiers[type] !== 0 && isOf(type, part))
        ? (['modifier'] as const)
        : []),
    ],
  }));
}

/**
 * Work out the damage that a target takes, in the order of dnd5e's rules.
 * @param parts - The damage
 * @param defences - What the target has against it
 * @param share - How much of it counts
 * @param options - Where the order is not the same everywhere
 * @param options.shareLast - Whether the share is taken after what the target has against it
 * @param options.exact - Whether resistance leaves half points, until the end
 * @returns The damage
 */
function amountOf(
  parts: readonly PartTaken[],
  defences: Defences,
  share: number,
  { shareLast, exact }: { shareLast: boolean; exact: boolean },
): number {
  // What reduces damage counts once, also if several parts are of its type.
  const left = new Map(Object.entries(defences.modifiers));
  let sum = 0;
  for (const part of parts) {
    const { traits } = part;
    if (traits.includes('immunity')) continue;
    let value = part.amount;
    for (const [type, modifier] of traits.includes('modifier') ? left : []) {
      if (!modifier || !isOf(type, part)) continue;
      const changed = Math.max(0, value + modifier);
      left.set(type, modifier + value - changed);
      value = changed;
    }
    if (!shareLast) value *= share;
    if (traits.includes('resistance')) value = exact ? value / 2 : Math.trunc(value / 2);
    if (traits.includes('vulnerability')) value *= 2;
    sum += shareLast ? value * share : value;
  }
  const amount = Math.trunc(sum);
  return amount < (defences.threshold ?? 0) ? 0 : amount;
}

/**
 * Work out the damage in every order that is in use, as each rounds in its own way.
 * @param parts - The damage
 * @param defences - What the target has against it
 * @param share - How much of it counts
 * @returns The amounts, dnd5e's own first
 */
const amountsOf = (parts: readonly PartTaken[], defences: Defences, share: number): number[] =>
  [false, true].flatMap(shareLast =>
    [false, true].map(exact => amountOf(parts, defences, share, { shareLast, exact })),
  );

const isJudged = ({ targets }: Judgement, target: string): boolean => target in targets;

/** What is known of one target. */
interface Case {
  target: string;
  evidence: Evidence;
  known: Evidence['targets'][string];
  judged: JudgedTarget;
  judgement: Judgement | undefined;
}

/**
 * Compare whether an attack hit.
 * @param found - What is known
 * @returns What was found, unless nobody decided it, or there was no attack
 */
function compareHit(found: Case): OutcomeFinding | undefined {
  const { target, evidence, known, judged, judgement } = found;
  const { attack } = evidence;
  // With several targets, the roll does not say which were hit.
  const actual = judged.hit ?? (Object.keys(evidence.targets).length === 1 ? attack?.hit : undefined);
  if (!attack || actual === undefined) return undefined;
  const total = judgement?.attackTotal ?? attack.total;
  const against = judged.ac === null ? undefined : (judged.ac ?? known.defences?.ac);
  const reaches = total === undefined || against === undefined ? undefined : total >= against;
  // A 20 always hits. Other rolls can be critical too, so then it is not certain.
  const lucky = attack.critical === true && reaches === false;
  const expected = attack.fumble ? false : lucky ? undefined : reaches;
  return {
    target,
    step: 'hit',
    nodes: ['attacking'],
    actual,
    ...(expected !== undefined && { expected }),
    ...(total !== undefined && { total }),
    ...(against !== undefined && { against }),
    result: expected === undefined ? 'unknown' : expected === actual ? 'expected' : 'differs',
    reasons: lucky ? ['autoHit'] : [],
  };
}

/**
 * Compare whether a save succeeded.
 * @param found - What is known
 * @returns What was found, unless nobody rolled it
 */
function compareSave(found: Case): OutcomeFinding | undefined {
  const { target, evidence, known, judged, judgement } = found;
  const { save, defences } = known;
  const actual = judged.saved ?? (judgement?.applied && isJudged(judgement, target) ? false : save?.success);
  if (!save || actual === undefined) return undefined;
  const total = judged.saveTotal ?? save.total;
  const against = evidence.rule?.dc;
  const expected = total === undefined || against === undefined ? undefined : total >= against;
  const otherDc = save.dc !== undefined && against !== undefined && save.dc !== against ? save.dc : undefined;
  const same = expected === actual && otherDc === undefined;
  // It turns a failure into a success, which no roll shows.
  const resisted = !same && actual && defences?.legendaryResistance === true;
  return {
    target,
    step: 'save',
    nodes: ['resisting'],
    actual,
    ...(expected !== undefined && { expected }),
    ...(total !== undefined && { total }),
    ...(against !== undefined && { against }),
    ...(otherDc !== undefined && { otherDc }),
    result: expected === undefined || resisted ? 'unknown' : same ? 'expected' : 'differs',
    reasons: resisted ? ['legendaryResistance'] : [],
  };
}

/**
 * Find how much of the damage counts, going by what was decided before.
 * @param found - What is known
 * @param hit - Whether the attack hit
 * @param save - Whether the save succeeded
 * @returns The share by the chart, the share by what is known of the target, why, and the states that the damage belongs to.
 * Nothing, if it was not decided
 */
function shareOf(
  found: Case,
  hit: boolean | undefined,
  save: boolean | undefined,
): { plain: number; share: number; reasons: Reason[]; nodes: string[] } | undefined {
  const {
    evidence: { rule },
    judged,
  } = found;
  if (rule?.kind === 'attack') {
    if (hit === undefined) return undefined;
    if (!hit) return { plain: 0, share: 0, reasons: [], nodes: ['attacking'] };
    const dodged = judged.uncannyDodge === true;
    return {
      plain: 1,
      share: dodged ? 0.5 : 1,
      reasons: dodged ? ['uncannyDodge'] : [],
      nodes: ['hit.apply', 'attacking'],
    };
  }
  if (rule?.kind === 'save') {
    if (save === undefined) return undefined;
    const plain = save ? { half: 0.5, full: 1, none: 0 }[rule.onSave] : 1;
    const { evasion } = judged;
    const isSpared = rule.onSave === 'half' && evasion !== undefined && (save || evasion === 'whole');
    return {
      plain,
      share: isSpared ? (save ? 0 : 0.5) : plain,
      reasons: isSpared ? ['evasion'] : [],
      nodes: [save ? 'saved.apply' : 'failed.apply', 'resisting'],
    };
  }
  return { plain: 1, share: 1, reasons: [], nodes: ['apply'] };
}

/**
 * Compare the damage that was applied.
 * @param found - What is known
 * @param hit - Whether the attack hit
 * @param save - Whether the save succeeded
 * @returns What was found, unless it was not applied yet, or was taken back
 */
function compareDamage(found: Case, hit?: boolean, save?: boolean): DamageFinding | undefined {
  const { target, evidence, known, judged, judgement } = found;
  const { defences } = known;
  const actual = known.applied ?? (judgement?.applied && isJudged(judgement, target) ? 0 : undefined);
  const rolled = Object.values(evidence.damage)
    .flat()
    .filter(({ type = '', apart }) => !HEALING.includes(type) && !(apart && judged.apart === false));
  const counted = shareOf(found, hit, save);
  // Damage that was applied and adds up to nothing was taken back.
  if (!defences || !counted || rolled.length === 0 || actual === undefined || known.applied === 0) return undefined;

  const { plain, share, nodes } = counted;
  const parts = traitsOf(rolled, defences);
  const byChart = amountsOf(parts, defences, plain);
  const [expected = 0, ...others] = amountsOf(parts, defences, share);
  const same = expected === actual || others.includes(actual);
  const doubts: Reason[] = [
    ...(rolled.some(({ apart }) => apart) ? (['apart'] as const) : []),
    ...(evidence.attack?.mastery === 'graze' && hit === false ? (['graze'] as const) : []),
    ...(evidence.special ? (['rules'] as const) : []),
    ...(defences.special ? (['traits'] as const) : []),
    ...(parts.some(({ traits }) => traits.includes('modifier')) && Object.values(defences.modifiers).includes(null)
      ? (['modifier'] as const)
      : []),
  ];
  const result = same
    ? byChart.includes(actual)
      ? 'expected'
      : 'explained'
    : doubts.length > 0
      ? 'unknown'
      : 'differs';
  return {
    target,
    step: 'damage',
    nodes,
    expected: same ? actual : expected,
    actual,
    parts,
    share,
    result,
    reasons: [...counted.reasons, ...(result === 'unknown' ? doubts : [])],
  };
}

/**
 * Compare the Hit Points that were given back. Temporary Hit Points are kept apart from them, and not compared.
 * @param found - What is known
 * @returns What was found, unless they were not given yet, or were taken back
 */
function compareHealing(found: Case): DamageFinding | undefined {
  const { target, evidence, known } = found;
  const { rule } = evidence;
  const all = Object.values(evidence.damage).flat();
  const rolled = all.filter(({ type }) => type === 'healing');
  // Anything else but temporary Hit Points would count towards the same sum.
  const isMixed = all.some(({ type = '', apart }) => apart || !['healing', 'temphp'].includes(type));
  if (!known.defences || !known.applied || rolled.length === 0 || isMixed || rule?.kind !== 'other') return undefined;

  // Less than a certain amount of damage does nothing. That does not hold for healing.
  const defences = { ...known.defences, threshold: 0 };
  const actual = -known.applied;
  const parts = traitsOf(rolled, defences);
  const amounts = amountsOf(parts, defences, 1);
  const [expected = 0] = amounts;
  // Some modules pass on only what was missing.
  const isCapped = (amount: number): boolean => known.full === true && actual > 0 && actual < amount;
  const finding = { target, step: 'healing', nodes: ['apply'], expected, actual, parts, share: 1 } as const;
  const become = (result: Result, ...reasons: Reason[]): DamageFinding => ({
    ...finding,
    nodes: [...finding.nodes],
    result,
    reasons,
  });
  if (amounts.includes(actual)) return { ...become('expected'), expected: actual };
  if (amounts.some(isCapped)) return become('explained', 'full');

  const { house } = rule;
  const formula = house && parseFormula(house.formula);
  const changed = parts.flatMap(part => {
    const amount = formula && calculate(formula, id => (id === 'healing.most' ? part.most : undefined));
    return amount === undefined ? [] : { ...part, amount };
  });
  if (house && changed.length === parts.length) {
    const byHouse = amountsOf(changed, defences, 1);
    if (byHouse.includes(actual) || byHouse.some(isCapped)) {
      return { ...(house.paid ? become('explained', 'houseRule') : become('unknown', 'houseRuleUnpaid')), house };
    }
  }
  const doubts: Reason[] = [
    ...(defences.special ? (['traits'] as const) : []),
    ...(parts.some(({ traits }) => traits.includes('modifier')) && Object.values(defences.modifiers).includes(null)
      ? (['modifier'] as const)
      : []),
  ];
  return become(doubts.length > 0 ? 'unknown' : 'differs', ...doubts);
}

/**
 * Compare the effects that a target was given.
 * @param found - What is known
 * @param hit - Whether the attack hit
 * @param save - Whether the save succeeded
 * @returns What was found, unless some can still be applied, or there are none
 */
function compareEffects(found: Case, hit?: boolean, save?: boolean): EffectsFinding | undefined {
  const { target, evidence, known, judged, judgement } = found;
  const { kind, effects = [] } = evidence.rule ?? {};
  const counted = shareOf(found, hit, save);
  if (!counted) return undefined;
  const expected = effects.filter(({ onSave }) => (kind === 'attack' ? hit : onSave === true || save !== true));
  const actual = effects.filter(({ id }) => known.effects?.includes(id));
  if (expected.length + actual.length === 0) return undefined;

  const isMissing = expected.some(effect => !actual.includes(effect));
  const isExtra = actual.some(effect => !expected.includes(effect));
  const isOver = judgement?.gaveEffects === true && isJudged(judgement, target);
  // Until then, somebody can still apply it.
  if (isMissing && !isExtra && !isOver) return undefined;
  // An attack can have a save of its own, which the activity does not tell of.
  const isChosen = judgement?.choosesEffects === true || (kind === 'attack' && judged.saved !== undefined);
  const isDoubtful = isMissing && !isExtra && isChosen;
  return {
    target,
    step: 'effects',
    nodes: counted.nodes,
    expected: expected.map(({ name }) => name),
    actual: actual.map(({ name }) => name),
    result: isDoubtful ? 'unknown' : isMissing || isExtra ? 'differs' : 'expected',
    reasons: isDoubtful ? ['choice'] : [],
  };
}

/**
 * Compare what became of damage and effects with what the rules lead one to expect. Each step goes by what was decided in the one before,
 * right or not, so that a mistake is found once, where it was made.
 * @param evidence - What was seen of it
 * @param judgement - What a module that automates play decided, if there is one
 * @returns What was found for each target, in the order of the steps. What has not happened yet is left out
 */
export function compare(evidence: Evidence, judgement?: Judgement): Finding[] {
  if (!evidence.rule) return [];
  const { kind } = evidence.rule;
  // What works on everybody is not rolled for each, so only the module may know the targets.
  const aimedAt = kind === 'other' ? Object.keys(judgement?.targets ?? {}) : [];
  const targets = { ...Object.fromEntries(aimedAt.map(target => [target, {}])), ...evidence.targets };
  return Object.entries(targets).flatMap(([target, known]): Finding[] => {
    const found: Case = { target, evidence, known, judged: judgement?.targets[target] ?? {}, judgement };
    const hit = kind === 'attack' ? compareHit(found) : undefined;
    const save = kind === 'save' ? compareSave(found) : undefined;
    const damage = compareDamage(found, hit?.actual, save?.actual);
    const effects = compareEffects(found, hit?.actual, save?.actual);
    return [hit, save, damage, compareHealing(found), effects].filter(finding => finding !== undefined);
  });
}
