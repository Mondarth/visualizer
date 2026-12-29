import type { MultiattackPlan, PlannedUse, Progress } from '@module/model/multiattack';
import { attacksLeftIn, beginMultiattack, stepMultiattack } from '@module/model/multiattack';
import { poolState } from '@module/model/definitions/multiattack';
import type { RecordedUse } from './record';

/** The identifier dnd5e gives the feature. */
const IDENTIFIER = 'multiattack';

/** A Multiattack under way, or carried out. */
export interface MultiattackRun {
  plan: MultiattackPlan;
  /** Whether the feature itself was used, rather than only the attacks it allows. */
  declared: boolean;
  /** Every way to explain how far it has got. */
  progress: Progress[];
  /** The state that each use belonging to it was made in, by the use's ID. */
  hosts: Map<string, string>;
  /** The attacks left. Absent, if not known. */
  left?: { min: number; max: number };
}

export const isMultiattack = ({ identifier, kind }: RecordedUse): boolean =>
  identifier === IDENTIFIER && kind === 'use';

/**
 * Say what a plan has to know of a use.
 * @param use - The use
 * @returns That, or `undefined` if it cannot be part of a Multiattack, such as a Bonus Action
 */
function planned(use: RecordedUse): PlannedUse | undefined {
  const { activity, attack, activation } = use;
  if (activation && activation !== 'action') return undefined;
  const weapon = attack?.data['weapon'];
  const item = activity?.item.split('.').at(-1) ?? (typeof weapon === 'string' ? weapon : undefined);
  return { item, isAttack: attack !== undefined };
}

/**
 * Take a Multiattack a step further.
 * @param plan - What it allows
 * @param progress - Every way to explain how far it has got
 * @param use - What is used
 * @returns Every way to explain it then, and the state it is made in. Nothing, if it is not part of the Multiattack
 */
function advance(
  plan: MultiattackPlan,
  progress: readonly Progress[],
  use: RecordedUse,
): { progress: Progress[]; host: string } | undefined {
  const wanted = planned(use);
  if (!wanted) return undefined;
  const steps = progress.flatMap(from => stepMultiattack(plan, from, wanted).map(step => ({ from, ...step })));
  const [first] = steps;
  if (!first) return undefined;
  const next = new Map(steps.map(({ to }) => [JSON.stringify(to), to]));
  const host = poolState(first.from.routine, first.pool, first.from.left[first.pool] ?? null);
  return { progress: [...next.values()], host };
}

/**
 * Follow the Multiattack of a combatant's own turn. One that was not declared is recognized by its first attack.
 * @param plan - What it allows
 * @param uses - What the combatant did in its turn, in order
 * @returns The Multiattack, or `undefined` if there was none
 */
export function followMultiattack(plan: MultiattackPlan, uses: readonly RecordedUse[]): MultiattackRun | undefined {
  const declared = uses.some(isMultiattack);
  const hosts = new Map<string, string>();
  let progress = beginMultiattack(plan);
  for (const use of uses) {
    const opens = declared || hosts.size > 0 || use.kind === 'attack';
    if (!opens || use.kind === 'begun' || isMultiattack(use)) continue;
    const step = advance(plan, progress, use);
    if (!step) continue;
    ({ progress } = step);
    hosts.set(use.id, step.host);
  }
  if (!declared && hosts.size === 0) return undefined;

  const counts = progress.map(state => attacksLeftIn(plan, state));
  const known = counts.filter(count => count !== null);
  return {
    plan,
    declared,
    progress,
    hosts,
    ...(known.length === counts.length && {
      left: {
        // A single attack may just as well have been made with the Attack action.
        min: declared || hosts.size > 1 ? Math.min(...known.map(({ min }) => min)) : 0,
        max: Math.max(...known.map(({ max }) => max)),
      },
    }),
  };
}

/**
 * Find the state that something that has only begun would be made in, as part of a Multiattack.
 * @param plan - What the Multiattack allows
 * @param run - The Multiattack so far, if there is one
 * @param use - What has begun
 * @returns The state, or `undefined` if it cannot be part of it
 */
export function hostInMultiattack(
  plan: MultiattackPlan,
  run: MultiattackRun | undefined,
  use: RecordedUse,
): string | undefined {
  return advance(plan, run?.progress ?? beginMultiattack(plan), use)?.host;
}
