import type { DescribedFinding, Finding } from '@module/api/comparison';
import { nestedId } from '@module/model/compose';
import type { MachineDefinition } from '@module/model/definition';

/** What was found at a state of a chart. */
export interface Mark {
  /** How many of them differ from what was expected. */
  differs: number;
  /** Both sides of each finding. */
  lines: DescribedFinding[];
}

/**
 * Put what was found at the states of an activity's charts that it belongs to.
 * @param findings - What was found
 * @param machines - The machines of the activity, the source's own first
 * @param describe - Puts a finding into words
 * @returns The marks, by the IDs that the states have when nested
 */
export function marksOf(
  findings: readonly Finding[],
  machines: readonly MachineDefinition[],
  describe: (finding: Finding) => DescribedFinding,
): Map<string, Mark> {
  const marks = new Map<string, Mark>();
  for (const finding of findings) {
    const each = `${machines[0]?.id ?? ''}.target`;
    const chart = machines.find(({ id, single }) => (finding.chart !== undefined ? single : id === each));
    const node = finding.nodes.find(name => chart?.nodes.some(({ id }) => id === name));
    if (!chart || node === undefined) continue;
    const place = nestedId(chart.id, node);
    const mark = marks.get(place) ?? { differs: 0, lines: [] };
    marks.set(place, {
      differs: mark.differs + (finding.result === 'differs' ? 1 : 0),
      lines: [...mark.lines, describe(finding)],
    });
  }
  return marks;
}
