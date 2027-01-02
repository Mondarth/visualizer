import type { Observation } from '@mondarth/visualizer-api';
import type { Care, ConcentrationEvidence, ConcentrationFinding, Remnant } from './concentration';
import { compareConcentration, gatherConcentration, settle } from './concentration';

/** What this needs to know of the game. */
export interface ConcentrationNotes {
  /** What is seen to at the moment without anybody having to do it. */
  careOf: () => Care;
  /** Finds what effects that are gone left behind. */
  remnantsOf: (effects: readonly string[]) => Remnant[];
  /** Whether an actor can turn a failed save into a success. */
  canResist: (actor: string) => boolean;
  /** Names a document, by its UUID. */
  nameOf: (uuid: string) => string;
}

/** What was found about one moment. */
export interface ConcentrationCase {
  id: string;
  at: string;
  item: string;
  source: string;
  names: Record<string, string>;
  findings: ConcentrationFinding[];
  evidence: ConcentrationEvidence;
  care: Care;
  events: Observation[];
}

interface Noted extends Pick<ConcentrationCase, 'at' | 'item' | 'source' | 'names' | 'care' | 'events'> {
  canResist: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

/** How long something that needs nobody can take, in ms. It passes through several clients. */
const ENOUGH = 5000;

/** Follows whether Concentration is tested and ends as the rules have it. */
export class Concentrations {
  readonly #notes: ConcentrationNotes;
  readonly #changed: () => void;
  #evidence: readonly ConcentrationEvidence[] = [];
  /** By the ID of the evidence. */
  readonly #noted = new Map<number, Noted>();

  /**
   * Create it.
   * @param notes - What it needs to know of the game
   * @param changed - Told when there is something new
   */
  constructor(notes: ConcentrationNotes, changed: () => void) {
    this.#notes = notes;
    this.#changed = changed;
  }

  /**
   * Take in something that happened.
   * @param observation - What happened
   */
  hear(observation: Observation): void {
    const before = this.#evidence;
    this.#take(gatherConcentration(before, observation), observation);
  }

  /**
   * Find what came of the Concentration on something that was used.
   * @param card - The ID of its card
   * @returns What was found about the latest damage, and about its end
   */
  of(card: string): ConcentrationFinding[] {
    const known = this.#evidence.filter(evidence => evidence.card === card);
    return [known.findLast(({ damage }) => damage), known.findLast(({ damage }) => !damage)].flatMap(evidence =>
      evidence ? this.#find(evidence) : [],
    );
  }

  /**
   * Find all that differs from what was expected.
   * @returns The cases, the oldest first
   */
  differing(): ConcentrationCase[] {
    return this.#evidence.flatMap(evidence => {
      const findings = this.#find(evidence);
      const noted = this.#noted.get(evidence.id);
      if (!noted || !findings.some(({ result }) => result === 'differs')) return [];
      const { at, item, source, names, care, events } = noted;
      const id = `${at} concentration ${evidence.id}`;
      return [{ id, at, item, source, names, care, events, findings, evidence }];
    });
  }

  #find(evidence: ConcentrationEvidence): ConcentrationFinding[] {
    const noted = this.#noted.get(evidence.id);
    return noted ? compareConcentration(evidence, noted.care, noted.canResist) : [];
  }

  /**
   * Replace what was gathered, and note what goes with whatever is new.
   * @param evidence - What is gathered now
   * @param observation - What showed it. Nothing, if it was time that passed
   */
  #take(evidence: readonly ConcentrationEvidence[], observation?: Observation): void {
    const before = this.#evidence;
    if (evidence === before) return;
    this.#evidence = evidence;
    const { nameOf, careOf, canResist } = this.#notes;
    for (const known of evidence) {
      if (before.includes(known)) continue;
      const { id, actor, item, remnants = [] } = known;
      const noted = this.#noted.get(id) ?? {
        at: new Date().toISOString(),
        item: item === undefined ? '' : nameOf(item),
        source: nameOf(actor),
        names: { [actor]: nameOf(actor) },
        care: careOf(),
        canResist: canResist(actor),
        events: [],
      };
      for (const { target } of remnants) noted.names[target] = nameOf(target);
      if (observation) noted.events.push(observation);
      clearTimeout(noted.timer);
      noted.timer = setTimeout(() => {
        this.#settle(id);
      }, ENOUGH);
      this.#noted.set(id, noted);
    }
    for (const [id, { timer }] of this.#noted) {
      if (evidence.some(known => known.id === id)) continue;
      clearTimeout(timer);
      this.#noted.delete(id);
    }
    this.#changed();
  }

  #settle(id: number): void {
    const { remnantsOf } = this.#notes;
    const settled = this.#evidence.map(known => (known.id === id ? settle(known, remnantsOf) : known));
    if (settled.some((known, index) => known !== this.#evidence[index])) this.#take(settled);
  }
}
