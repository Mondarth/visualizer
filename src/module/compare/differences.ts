import { createSubscriber, SvelteSet } from 'svelte/reactivity';

import { damageTypeName } from '@module/dnd5e/defences';
import { MODULE_ID } from '@module/lib/constants';
import type { Localize } from '@module/lib/localize';
import { LANG, localize } from '@module/lib/localize';
import { log } from '@module/lib/logger';
import type { Case, Comparisons } from './comparisons';
import type { Mark } from './marks';
import { describeFinding } from './marks';

/** A case that the GM saved, to look into later. */
export type KeptCase = Case & {
  /** The versions of what it happened with, by name. */
  versions: Record<string, string>;
};

/** A case in words. */
export interface Difference {
  id: string;
  /** What was used, and by whom. */
  title: string;
  /** Both sides of all that differs. */
  lines: Mark['lines'];
}

/** The oldest are dropped. */
export const KEPT_CASES = 50;

const PREFIX = `${LANG}.Differences`;
/** Those that take part in what is compared. */
const MODULES = [MODULE_ID, 'midi-qol', 'cat', 'chris-premades', 'dae'];

const listeners = new Set<() => void>();
const subscribe = createSubscriber(update => {
  listeners.add(update);
  return () => listeners.delete(update);
});

/** Register where cases are kept: in this browser alone, as everybody can read what is kept in the world. To be called once, during `init`. */
export function registerKeptCases(): void {
  game.settings.register(MODULE_ID, 'keptCases', {
    scope: 'client',
    config: false,
    type: Array,
    default: [],
    onChange: () => {
      for (const listener of listeners) listener();
    },
  });
}

/**
 * Find the versions of all that takes part in what is compared.
 * @returns The versions, by name
 */
function versionsNow(): Record<string, string> {
  const active: [string, string][] = MODULES.flatMap(id => {
    const known = game.modules.get(id);
    return known?.active ? [[known.title, known.version]] : [];
  });
  return { Foundry: game.version, [game.system.title]: game.system.version, ...Object.fromEntries(active) };
}

/**
 * Write a case down for a bug report, without the names of characters.
 * @param known - The case
 * @param text - Provides localized text
 * @returns The report
 */
export function reportOf(known: KeptCase, text: Localize): string {
  const { item, findings, versions } = known;
  const targets = [
    ...new Set(
      findings.flatMap(finding => [
        finding.target,
        ...(finding.step === 'cleared' ? finding.actual.map(({ target }) => target) : []),
      ]),
    ),
  ];
  const nameOf = (uuid: string): string => text(`${PREFIX}.Report.Target`, { number: `${targets.indexOf(uuid) + 1}` });
  const lines = findings.map(finding => describeFinding(finding, { text, nameOf, typeOf: damageTypeName }));
  return [
    text(`${PREFIX}.Report.Title`, { item: item || text(`${PREFIX}.Unnamed`) }),
    '',
    ...lines.map(({ label, value }) => `- ${label}: ${value}`),
    '',
    Object.entries(versions)
      .map(([name, version]) => `${name} ${version}`)
      .join(' · '),
  ].join('\n');
}

/**
 * Put a case into words.
 * @param known - The case
 * @returns What it is about, and what differs
 */
function describeCase(known: Case): Difference {
  const { id, item, source, names, findings } = known;
  const words = { text: localize, nameOf: (uuid: string) => names[uuid] ?? '', typeOf: damageTypeName };
  const used = item || localize(`${PREFIX}.Unnamed`);
  return {
    id,
    title: source ? localize(`${PREFIX}.Use`, { item: used, source }) : used,
    lines: findings.filter(({ result }) => result === 'differs').map(finding => describeFinding(finding, words)),
  };
}

/** What differed from the rules, until the GM dismisses it, and what the GM kept of it. */
export class Differences {
  readonly #comparisons: Pick<Comparisons, 'differing'>;
  /** The IDs of what is not to be shown any more. */
  readonly #dismissed = new SvelteSet<string>();

  /**
   * Create the list.
   * @param comparisons - Find what differs
   */
  constructor(comparisons: Pick<Comparisons, 'differing'>) {
    this.#comparisons = comparisons;
  }

  /**
   * Read the list. Whatever does so in a Svelte component is told when it changes.
   * @returns What is new, and what was kept, each with the most recent first
   */
  read(): { current: Difference[]; kept: Difference[] } {
    return { current: this.#current().map(describeCase), kept: this.#kept().map(describeCase) };
  }

  /**
   * Take a difference off the list, or all of them.
   * @param id - Its ID
   */
  dismiss(id?: string): void {
    for (const known of this.#current()) if (id === undefined || known.id === id) this.#dismissed.add(known.id);
  }

  /**
   * Save a case in this browser, and take it off the list.
   * @param id - Its ID
   */
  async keep(id: string): Promise<void> {
    const known = this.#current().find(one => one.id === id);
    if (!known) return;
    try {
      // A copy, as what is noted goes on changing.
      const kept = structuredClone({ ...known, versions: versionsNow() });
      await game.settings.set(MODULE_ID, 'keptCases', [kept, ...this.#kept()].slice(0, KEPT_CASES));
      this.#dismissed.add(id);
    } catch (error) {
      log.error('A case could not be kept.', error);
      ui.notifications?.error(`${PREFIX}.KeepFailed`, { localize: true });
    }
  }

  /**
   * Delete a case that was kept.
   * @param id - Its ID
   */
  async forget(id: string): Promise<void> {
    await game.settings.set(
      MODULE_ID,
      'keptCases',
      this.#kept().filter(known => known.id !== id),
    );
  }

  /**
   * Copy a report of a case to the clipboard.
   * @param id - Its ID
   */
  async copy(id: string): Promise<void> {
    const kept = this.#kept().find(one => one.id === id);
    const current = this.#current().find(one => one.id === id);
    const known = kept ?? (current && { ...current, versions: versionsNow() });
    if (!known) return;
    try {
      await game.clipboard.copyPlainText(reportOf(known, localize));
      ui.notifications?.info(`${PREFIX}.Copied`, { localize: true });
    } catch (error) {
      log.error('A report could not be copied.', error);
      ui.notifications?.error(`${PREFIX}.CopyFailed`, { localize: true });
    }
  }

  /** Save all that was kept as a file. */
  exportKept(): void {
    const data = JSON.stringify({ format: 1, cases: this.#kept() }, undefined, 2);
    foundry.utils.saveDataToFile(data, 'application/json', `${MODULE_ID}-cases.json`);
  }

  #current(): Case[] {
    return this.#comparisons.differing().filter(({ id }) => !this.#dismissed.has(id));
  }

  #kept(): KeptCase[] {
    subscribe();
    return game.settings.get(MODULE_ID, 'keptCases');
  }
}
