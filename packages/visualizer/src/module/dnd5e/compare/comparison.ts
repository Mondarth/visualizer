import type { Comparison, DescribedFinding, Finding as AnyFinding, Words } from '@module/api/comparison';
import type { Listen } from '@module/api/listeners';
import { log } from '@module/lib/logger';
import type { Observation } from '@module/model/runtime';
import type { Finding, Judgement } from './compare';
import { compare } from './compare';
import type { Care, Remnant } from './concentration';
import type { ConcentrationCase } from './concentrations';
import { Concentrations } from './concentrations';
import type { Evidence, Notes } from './evidence';
import { cardFor, gather } from './evidence';
import { actorsIn, describeFinding } from './describe';

/** Reads what the comparison needs to know of the game at the moment. */
export interface ComparisonReaders extends Notes {
  /** What a module that automates play decided about a card, if there is one. */
  judge?: (card: string) => Judgement | undefined;
  /** What is seen to about Concentration without anybody having to do it. */
  careOf: () => Care;
  /** Finds what effects that are gone left behind. */
  remnantsOf: (effects: readonly string[]) => Remnant[];
  /** Names a type of damage. */
  damageTypeName: (type: string) => string;
}

/** What was used, and what was found about it. Plain data, so it can be stored. */
export interface ActivityCase {
  id: string;
  /** When it was first noticed, in ISO 8601. */
  at: string;
  /** The name of what was used, or nothing if that is not known. */
  item: string;
  /** The name of whoever used it, or nothing if that is not known. */
  source: string;
  /** The names of the targets, by the UUIDs of the actors. */
  names: Record<string, string>;
  findings: Finding[];
  evidence: Evidence;
  judgement?: Judgement;
  /** All that was seen of the card. */
  events: Observation[];
}

/** What differed, in one use or in one moment of Concentration. */
export type Case = ActivityCase | ConcentrationCase;

/** What is noted about evidence as it comes in, as documents can be deleted later. */
interface Noted {
  at: string;
  judgement?: Judgement;
  item: string;
  source: string;
  names: Record<string, string>;
}

/** How many events are kept in case they turn out to belong to something that does damage. */
const RECENT = 200;

/** Compares the damage that is done, and the effects that are given, with what the rules lead one to expect. */
export class Comparison5e implements Comparison {
  readonly modules = ['midi-qol', 'cat', 'chris-premades', 'dae'];
  readonly #readers: ComparisonReaders;
  readonly #nameOf: (uuid: string) => string;
  readonly #concentrations: Concentrations;
  #evidence: readonly Evidence[] = [];
  /** By the ID of the evidence. */
  readonly #noted = new Map<number, Noted>();
  #events: Observation[] = [];
  readonly #listeners = new Set<() => void>();

  /**
   * Create the comparison.
   * @param readers - Read how things are at the moment
   * @param nameOf - Names a document, by its UUID
   */
  constructor(readers: ComparisonReaders, nameOf: (uuid: string) => string) {
    this.#readers = readers;
    this.#nameOf = nameOf;
    const { careOf, remnantsOf, defencesOf } = readers;
    const canResist = (actor: string): boolean => defencesOf(actor)?.legendaryResistance === true;
    this.#concentrations = new Concentrations({ careOf, remnantsOf, canResist, nameOf }, () => {
      this.#tell();
    });
  }

  /**
   * Begin to notice what is decided about a card later. To be called after the events are listened to: an update that brings
   * another attack has to be known as such first.
   * @param listen - Listens to Foundry's hooks
   */
  start(listen: Listen): void {
    listen('updateChatMessage', ({ id }) => {
      if (id && this.#evidence.some(({ card }) => card === id)) this.#review(id);
    });
  }

  /**
   * Take in something that happened.
   * @param observation - What happened
   */
  hear(observation: Observation): void {
    this.#concentrations.hear(observation);
    const card = cardFor(this.#evidence, observation);
    if (card === undefined) return;
    this.#events.push({ ...observation, card });
    const gathered = gather(this.#evidence, observation, this.#readers);
    if (gathered === this.#evidence) return;
    this.#evidence = gathered;
    const cards = new Set(gathered.map(known => known.card));
    const recent = this.#events.length - RECENT;
    this.#events = this.#events.filter((event, index) => index >= recent || cards.has(event.card ?? ''));
    for (const id of this.#noted.keys()) if (!gathered.some(known => known.id === id)) this.#noted.delete(id);
    this.#review(card);
  }

  /**
   * Compare what came of a card.
   * @param card - The ID of the card
   * @returns What was found, for the latest attack made from it.
   */
  of(card: string): Finding[] {
    const evidence = this.#evidence.findLast(known => known.card === card);
    return [...(evidence ? this.#compare(evidence) : []), ...this.#concentrations.of(card)];
  }

  /**
   * Find all that differs from what was expected.
   * @returns The cases, the most recent first.
   */
  differing(): Case[] {
    const uses = this.#evidence.flatMap((evidence): Case[] => {
      const findings = this.#compare(evidence);
      const noted = this.#noted.get(evidence.id);
      if (!noted || !findings.some(({ result }) => result === 'differs')) return [];
      const events = this.#events.filter(({ card }) => card === evidence.card);
      return [{ ...noted, id: `${noted.at} ${evidence.card} ${evidence.id}`, findings, evidence, events }];
    });
    const cases = [...uses, ...this.#concentrations.differing()].reverse();
    return cases.sort((one, other) => other.at.localeCompare(one.at));
  }

  /**
   * Have a function called each time that something was found.
   * @param changed - The function
   * @returns What stops that
   */
  watch(changed: () => void): () => void {
    this.#listeners.add(changed);
    return () => this.#listeners.delete(changed);
  }

  /**
   * Put a finding into words.
   * @param finding - What was found
   * @param words - Finds the words
   * @returns The words
   */
  describe(finding: AnyFinding, words: Words): DescribedFinding {
    return describeFinding(finding as Finding, { ...words, typeOf: this.#readers.damageTypeName });
  }

  /**
   * Find whom a finding names.
   * @param finding - What was found
   * @returns The UUIDs of the actors
   */
  actorsIn(finding: AnyFinding): string[] {
    return actorsIn(finding as Finding);
  }

  #compare(evidence: Evidence): Finding[] {
    return compare(evidence, this.#noted.get(evidence.id)?.judgement);
  }

  #review(card: string): void {
    const evidence = this.#evidence.findLast(known => known.card === card);
    if (!evidence) return;
    const before = this.#noted.get(evidence.id);
    const events = this.#events.filter(event => event.card === card);
    // The others have the target as their subject.
    const use = events.find(({ event }) => !['roll.save', 'damage.applied', 'effect.applied'].includes(event));
    const item = events.map(({ data }) => data['item']).find(uuid => typeof uuid === 'string');
    const judgement = this.#readers.judge?.(card);
    const targets = Object.keys({ ...evidence.targets, ...judgement?.targets });
    const names = Object.fromEntries(targets.map(uuid => [uuid, this.#nameOf(uuid)]));
    // The card is cleared before another attack is made from it, which says nothing of this one.
    const isCleared = before?.judgement?.finished && !judgement?.finished;
    const latest = isCleared ? before.judgement : (judgement ?? before?.judgement);
    this.#noted.set(evidence.id, {
      at: before?.at ?? new Date().toISOString(),
      item: before?.item || (item === undefined ? '' : this.#nameOf(item)),
      source: before?.source || (use ? this.#nameOf(use.subject) : ''),
      names: { ...before?.names, ...names },
      ...(latest && { judgement: latest }),
    });
    log.debug('compared', this.#compare(evidence));
    this.#tell();
  }

  #tell(): void {
    for (const listener of this.#listeners) listener();
  }
}
