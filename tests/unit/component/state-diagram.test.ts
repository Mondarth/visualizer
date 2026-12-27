import { render, screen } from '@testing-library/svelte';
import { expect, test, vi } from 'vitest';

import StateDiagram from '@component/StateDiagram.svelte';
import { createDescriber } from '@module/diagram/describe';
import { layoutMachine } from '@module/diagram/layout';
import { concentration2024 } from '@module/model/definitions/hold-person-2024';
import { english } from '../mocks/dnd5e';

vi.mock(import('@module/diagram/layout'), { spy: true });

test('measures text in the font it is shown in', async () => {
  const measureText = vi.fn((line: string) => ({ width: line.length * 10 }));
  const context = { font: '', measureText } as unknown as CanvasRenderingContext2D;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);

  const describer = createDescriber([concentration2024], english);
  render(StateDiagram, { definition: concentration2024, describer, text: english, expanded: true });
  expect(await screen.findByText('Concentrating')).toBeInTheDocument();
  expect(measureText).toHaveBeenCalledWith('Concentrating');
  expect(context.font).toContain('bold 13px');
});

test('says so when a diagram cannot be drawn', async () => {
  vi.mocked(layoutMachine).mockRejectedValue(new Error('No layout'));
  const describer = createDescriber([concentration2024], english);
  render(StateDiagram, { definition: concentration2024, describer, text: english, expanded: true });
  expect(await screen.findByRole('alert')).toHaveTextContent('The diagram could not be drawn.');
});
