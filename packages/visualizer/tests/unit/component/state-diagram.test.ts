import type { MachineDefinition } from '@mondarth/visualizer-api';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, test, vi } from 'vitest';

import StateDiagram from '@component/StateDiagram.svelte';
import { createDescriber } from '@module/diagram/describe';
import { layoutMachine } from '@module/diagram/layout';
import { concentration2024 } from '@module/dnd5e/definitions/hold-person-2024';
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

describe('pointing at a diagram', () => {
  const definition: MachineDefinition = {
    ...concentration2024,
    nodes: [
      { id: 'start', type: 'initial', label: '' },
      { id: 'on', type: 'state', label: 'On' },
      { id: 'off', type: 'state', label: 'Off' },
    ],
    transitions: [
      { id: 'begin', from: 'start', to: 'on' },
      { id: 'again', from: 'on', to: 'on', trigger: { event: 'turn.start', role: 'self' } },
      { id: 'stop', from: 'on', to: 'off', trigger: { event: 'turn.end', role: 'self' } },
    ],
  };
  const draw = async (): Promise<HTMLElement> => {
    const describer = createDescriber([definition], english);
    const { container } = render(StateDiagram, {
      definition,
      describer,
      text: english,
      expanded: true,
      chartOf: (node: string) => `chart of ${node}`,
    });
    await screen.findByText('Off');
    return container;
  };
  const part = (container: HTMLElement, selector: string): Element => {
    const found = container.querySelector(selector);
    if (!found) throw new Error(`No ${selector}`);
    return found;
  };
  /**
   * Read which transitions stand out, and which state.
   * @param container - What was drawn
   * @returns How each stands out, and the kind of its arrowhead
   */
  const standingOut = (container: HTMLElement): Record<string, string> => {
    const kinds = ['pointed', 'incoming', 'outgoing', 'returning'];
    const edges = [...container.querySelectorAll<SVGElement>('[data-edge]')].flatMap(edge => {
      const kind = kinds.find(name => edge.classList.contains(name));
      const arrow = part(container, `[data-edge="${edge.dataset['edge'] ?? ''}"] .line`).getAttribute('marker-end');
      expect(arrow).toMatch(new RegExp(`-${kind ?? 'plain'}\\)$`));
      return kind ? [[edge.dataset['edge'] ?? '', kind]] : [];
    });
    const nodes = [...container.querySelectorAll<SVGElement>('.highlighted')].map(({ dataset }) => [
      dataset['node'] ?? '',
      'highlighted',
    ]);
    return Object.fromEntries([...edges, ...nodes]) as Record<string, string>;
  };

  test.each(['.line', '.reach', 'text'])('highlights a whole transition from its %s', async selector => {
    const container = await draw();
    expect(standingOut(container)).toEqual({});
    await fireEvent.pointerMove(part(container, `[data-edge="stop"] ${selector}`));
    expect(standingOut(container)).toEqual({ stop: 'pointed' });
    await fireEvent.pointerLeave(part(container, '.scroll'));
    expect(standingOut(container)).toEqual({});
  });

  test('highlights a state, and tells what leads into it from what leads out of it', async () => {
    const container = await draw();
    await fireEvent.pointerMove(part(container, '[data-node="on"] rect'));
    expect(standingOut(container)).toEqual({
      on: 'highlighted',
      begin: 'incoming',
      again: 'returning',
      stop: 'outgoing',
    });
    await fireEvent.pointerMove(part(container, '[data-node="off"] rect'));
    expect(standingOut(container)).toEqual({ off: 'highlighted', stop: 'incoming' });
    await fireEvent.pointerMove(part(container, '[data-node="start"] circle'));
    expect(standingOut(container)).toEqual({ begin: 'outgoing' });
    await fireEvent.pointerMove(part(container, 'svg'));
    expect(standingOut(container)).toEqual({});
  });

  test('a transition stands for the chart it covers, for the menu that hides it', async () => {
    const container = await draw();
    expect(part(container, '[data-edge="stop"]')).toHaveAttribute('data-chart', 'chart of on');
  });
});

test('says so when a diagram cannot be drawn', async () => {
  vi.mocked(layoutMachine).mockRejectedValue(new Error('No layout'));
  const describer = createDescriber([concentration2024], english);
  render(StateDiagram, { definition: concentration2024, describer, text: english, expanded: true });
  expect(await screen.findByRole('alert')).toHaveTextContent('The diagram could not be drawn.');
});
