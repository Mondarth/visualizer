import { expect, test, vi } from 'vitest';

test('what Visualizer offers cannot be used before it is ready', async () => {
  vi.resetModules();
  const { connect, rulesOf } = await import('@module/dnd5e/visualizer');
  expect(() => rulesOf('2024')).toThrow('Visualizer is not ready yet');
  const offered = { rulesOf: vi.fn(() => []) };
  connect(offered as never);
  expect(rulesOf('2024')).toEqual([]);
  expect(offered.rulesOf).toHaveBeenCalledExactlyOnceWith('2024');
});
