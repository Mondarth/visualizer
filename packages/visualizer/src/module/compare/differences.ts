import type { Case, DescribedFinding, Localize } from '@mondarth/visualizer-api';
import { localize } from '@mondarth/visualizer-api';
import { createSubscriber, SvelteSet } from 'svelte/reactivity';

import { MODULE_ID } from '@module/lib/constants';
import { LANG } from '@module/lib/localize';
import { log } from '@module/lib/logger';
import type { Comparisons } from './comparisons';

/** A case that the GM saved, to look into later. */
export type KeptCase = Case & {
  /** The ID of the game system that it is of, which alone can put it into words. */
  system: string;
  /** The versions of what it happened with, by name. */
  versions: Record<string, string>;
};

/** A case in words. */
export interface Difference {
  id: string;
  /** What was used, and by whom. */
  title: string;
  /** Both sides of all that differs. */
  lines: DescribedFinding[];
}

/** The oldest are dropped. */
export const KEPT_CASES = 50;

const PREFIX = `${LANG}.Differences`;

/** What is needed of the comparisons. */
export type Compared = Pick<Comparisons, 'differing' | 'describe' | 'actorsIn' | 'modules'>;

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
 * @param modules - The IDs of the modules
 * @returns The versions, by name
 */
function versionsOf(modules: readonly string[]): Record<string, string> {
  const active: [string, string][] = modules.flatMap(id => {
    const known = game.modules.get(id);
    return known?.active ? [[known.title, known.version]] : [];
  });
  return { Foundry: game.version, [game.system.title]: game.system.version, ...Object.fromEntries(active) };
}

/**
 * Write a case down for a bug report, without the names of characters.
 * @param known - The case
 * @param text - Provides localized text
 * @param compared - Puts it into words
 * @returns The report
 */
export function reportOf(known: KeptCase, text: Localize, compared: Pick<Compared, 'describe' | 'actorsIn'>): string {
  const { item, findings, versions } = known;
  const targets = [...new Set(findings.flatMap(finding => compared.actorsIn(finding)))];
  const nameOf = (uuid: string): string => text(`${PREFIX}.Report.Target`, { number: `${targets.indexOf(uuid) + 1}` });
  const lines = findings.map(finding => compared.describe(finding, { text, nameOf }));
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

/** What differed from the rules, until the GM dismisses it, and what the GM kept of it. */
export class Differences {
  readonly #comparisons: Compared;
  /** The IDs of what is not to be shown any more. */
  readonly #dismissed = new SvelteSet<string>();

  /**
   * Create the list.
   * @param comparisons - Find what differs
   */
  constructor(comparisons: Compared) {
    this.#comparisons = comparisons;
  }

  /**
   * Read the list. Whatever does so in a Svelte component is told when it changes.
   * @returns What is new, and what was kept, each with the most recent first
   */
  read(): { current: Difference[]; kept: Difference[] } {
    return {
      current: this.#current().map(known => this.#describe(known)),
      kept: this.#ours().map(known => this.#describe(known)),
    };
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
      const kept = structuredClone(this.#complete(known));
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
    const kept = this.#ours().find(one => one.id === id);
    const current = this.#current().find(one => one.id === id);
    const known = kept ?? (current && this.#complete(current));
    if (!known) return;
    try {
      await game.clipboard.copyPlainText(reportOf(known, localize, this.#comparisons));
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

  /**
   * Put a case into words.
   * @param known - The case
   * @returns What it is about, and what differs
   */
  #describe(known: Case): Difference {
    const { id, item, source, names, findings } = known;
    const words = { text: localize, nameOf: (uuid: string) => names[uuid] ?? '' };
    const used = item || localize(`${PREFIX}.Unnamed`);
    return {
      id,
      title: source ? localize(`${PREFIX}.Use`, { item: used, source }) : used,
      lines: findings
        .filter(({ result }) => result === 'differs')
        .map(finding => this.#comparisons.describe(finding, words)),
    };
  }

  #complete(known: Case): KeptCase {
    return { ...known, system: game.system.id, versions: versionsOf([MODULE_ID, ...this.#comparisons.modules]) };
  }

  /**
   * Find the cases that were kept of this game system. They are kept in the browser, and so for all of its worlds.
   * @returns The cases
   */
  #ours(): KeptCase[] {
    // What was kept before the game system was noted is of the only one there was.
    return this.#kept().filter(({ system = 'dnd5e' }: Partial<KeptCase>) => system === game.system.id);
  }

  #current(): Case[] {
    return this.#comparisons.differing().filter(({ id }) => !this.#dismissed.has(id));
  }

  #kept(): KeptCase[] {
    subscribe();
    return game.settings.get(MODULE_ID, 'keptCases');
  }
}
