import type { Expression } from '@mondarth/visualizer-api';

/** Whether whoever a chart is about can act at all. */
export const canAct = {
  op: 'not',
  of: { op: 'hasStatus', role: 'self', status: 'incapacitated' },
} as const satisfies Expression;
