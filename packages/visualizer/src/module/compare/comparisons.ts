import { createSubscriber } from 'svelte/reactivity';

import type { ComparisonReaders } from '@module/api/game-system';
import type { Listen } from '@module/api/listeners';
import { log } from '@module/lib/logger';
import type { Observation } from '@module/model/runtime';
import type { Finding, Judgement } from './compare';
import { compare } from './compare';
import type { Care } from './concentration';
import type { ConcentrationCase } from './concentrations';
import { Concentrations } from './concentrations';
import type { Evidence, Notes } from './evidence';
import { cardFor, gather } from './evidence';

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

/** Without anything that says so, nobody sees to Concentration. */
const UNATTENDED: Care = { asks: false, endsOnFailure: false, endsOnDrop: false, clears: false };

/** How many events are kept in case they turn out to belong to something that does damage. */
const RECENT = 200;

/**
 * Compares the damage that is done, and the effects that are given, with what the rules lead one to expect. It tells of Armor Class and hidden rolls, so it works for a GM
 * only, and nothing of it leaves the GM's client.
 */
export class Comparisons {
  readonly #readers: () => ComparisonReaders | undefined;
  readonly #notes: Notes;
  readonly #nameOf: (uuid: string) => string;
  readonly #concentrations: Concentrations;
  #evidence: readonly Evidence[] = [];
  /** By the ID of the evidence. */
  readonly #noted = new Map<number, Noted>();
  #events: Observation[] = [];
  readonly #listeners = new Set<() => void>();
  readonly #subscribe = createSubscriber(update => {
    this.#listeners.add(update);
    return () => this.#listeners.delete(update);
  });

  /**
   * Create the comparisons.
   * @param readers - Finds what reads how things are at the moment, if anything does
   * @param nameOf - Names a document, by its UUID
   */
  constructor(readers: () => ComparisonReaders | undefined, nameOf: (uuid: string) => string) {
    this.#readers = readers;
    this.#notes = {
      defencesOf: actor => readers()?.defencesOf(actor),
      ruleOf: activity => readers()?.ruleOf(activity),
    };
    this.#nameOf = nameOf;
    const concentration = {
      careOf: () => readers()?.careOf() ?? UNATTENDED,
      remnantsOf: (effects: readonly string[]) => readers()?.remnantsOf(effects) ?? [],
      canResist: (actor: string) => readers()?.defencesOf(actor)?.legendaryResistance === true,
      nameOf,
    };
    this.#concentrations = new Concentrations(concentration, () => {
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
    if (!game.user?.isGM) return;
    this.#concentrations.hear(observation);
    const card = cardFor(this.#evidence, observation);
    if (card === undefined) return;
    this.#events.push({ ...observation, card });
    const gathered = gather(this.#evidence, observation, this.#notes);
    if (gathered === this.#evidence) return;
    this.#evidence = gathered;
    const cards = new Set(gathered.map(known => known.card));
    const recent = this.#events.length - RECENT;
    this.#events = this.#events.filter((event, index) => index >= recent || cards.has(event.card ?? ''));
    for (const id of this.#noted.keys()) if (!gathered.some(known => known.id === id)) this.#noted.delete(id);
    this.#review(card);
  }

  /**
   * Compare what came of a card. Whatever does so in a Svelte component or effect is told when it changes.
   * @param card - The ID of the card
   * @returns What was found, for the latest attack made from it. Nothing for a player
   */
  of(card: string): Finding[] {
    this.#subscribe();
    if (!game.user?.isGM) return [];
    const evidence = this.#evidence.findLast(known => known.card === card);
    return [...(evidence ? this.#compare(evidence) : []), ...this.#concentrations.of(card)];
  }

  /**
   * Find all that differs from what was expected. Whatever does so in a Svelte component or effect is told when it changes.
   * @returns The cases, the most recent first. None for a player
   */
  differing(): Case[] {
    this.#subscribe();
    if (!game.user?.isGM) return [];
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
    const judgement = this.#readers()?.judge?.(card);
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
