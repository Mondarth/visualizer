<script lang="ts">
  import type { Localize } from '@module/lib/localize';
  import { LANG } from '@module/lib/localize';
  import type { MachineDefinition } from '@module/model/definition';
  import type { ActiveNodes } from '@module/model/compose';
  import { NESTED } from '@module/model/compose';
  import type { Mark } from '@module/compare/marks';
  import type { Describer } from '@module/diagram/describe';
  import type { Layout, Measure, PlacedEdge, PlacedNode } from '@module/diagram/layout';
  import { FONT_SIZE, layoutMachine, LINE_HEIGHT } from '@module/diagram/layout';

  interface Props {
    definition: MachineDefinition;
    describer: Describer;
    text: Localize;
    /** Whether the diagram is shown, or only its name. */
    expanded: boolean;
    /** The nodes active now, and how sure that is, where the diagram follows play. */
    active?: ActiveNodes;
    /** The node to keep in view. */
    follow?: string | undefined;
    /** Whose states these are. */
    subject?: string;
    /** What to show about them while the pointer is on an active node. */
    inform?: (node: string) => { label: string; value: string }[];
    /** What was found at its nodes, compared with what was expected. */
    marks?: ReadonlyMap<string, Mark> | undefined;
    /** The chart that this diagram is as a whole, for the menu that hides it. */
    chart?: string;
    /** Finds the chart that a node belongs to, where the diagram consists of several. */
    chartOf?: (node: string) => string | undefined;
    /** Removes what is nested in the diagram. Absent while that cannot be dismissed. */
    ondismiss?: (() => void) | undefined;
  }

  let {
    definition,
    describer,
    text,
    active,
    follow,
    subject,
    inform,
    marks,
    chart,
    chartOf,
    ondismiss,
    expanded = $bindable(),
  }: Props = $props();

  const uid = $props.id();
  let panel = $state<HTMLElement>();
  let scroller = $state<HTMLElement>();
  let layout = $state.raw<Layout & { label: string }>();
  let failed = $state(false);
  const label = $derived(text(definition.label));

  /**
   * Measure text in the font an element is shown in, which depends on the user's theme.
   * @param element - The element
   * @returns The measure, or `undefined` to have the width estimated where nothing can be drawn
   */
  function measureIn(element: HTMLElement): Measure | undefined {
    const context = document.createElement('canvas').getContext('2d');
    if (!context) return undefined;
    // Bold, which is the widest a line can be.
    context.font = `bold ${FONT_SIZE}px ${getComputedStyle(element).fontFamily}`;
    return line => context.measureText(line).width;
  }

  // The diagram drawn last stays until the next is ready, so that it does not vanish for a moment at every change.
  $effect(() => {
    if (!panel || !expanded) return undefined;
    const drawn = label;
    let outdated = false;
    layoutMachine(definition, describer, measureIn(panel)).then(
      result => {
        if (outdated) return;
        layout = { ...result, label: drawn };
        failed = false;
      },
      () => {
        failed ||= !outdated;
      },
    );
    return () => {
      outdated = true;
    };
  });

  $effect(() => {
    const node = expanded && layout?.nodes.find(({ id }) => id === follow);
    if (node && panel && scroller) bringIntoView(node, panel, scroller);
  });

  /**
   * Scroll a node into the middle of the panel, and the panel into the window. Unlike `scrollIntoView`, this leaves what
   * is around Foundry's window alone.
   * @param node - The node
   * @param shown - The panel
   * @param area - The part of the panel that scrolls
   */
  function bringIntoView(node: PlacedNode, shown: HTMLElement, area: HTMLElement): void {
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    // A node larger than the panel shows from its start.
    const middle = (start: number, size: number, room: number): number => start - Math.max(12, (room - size) / 2);
    area.scrollTo({
      left: middle(node.x, node.width, area.clientWidth),
      top: middle(node.y, node.height, area.clientHeight),
      behavior,
    });
    const list = shown.closest('[data-scrolls]');
    if (!list) return;
    const outer = list.getBoundingClientRect();
    const inner = shown.getBoundingClientRect();
    if (inner.top < outer.top || inner.bottom > outer.bottom) {
      list.scrollTo({ top: list.scrollTop + inner.top - outer.top, behavior });
    }
  }

  let pointer = $state.raw<{ node: string; x: number; y: number }>();
  let box = $state<HTMLElement>();
  // Read again at every change, so that the box stays true while it is open.
  const info = $derived(
    pointer
      ? [
          ...(active?.has(pointer.node) ? (inform?.(pointer.node) ?? []) : []),
          ...(marks?.get(pointer.node)?.lines ?? []),
        ]
      : [],
  );
  const differing = $derived(layout?.nodes.filter(({ id }) => marks?.get(id)?.differs) ?? []);

  $effect(() => {
    if (!box || !pointer || info.length === 0) return;
    // Above everything else, as the panel would cut it off. Kept within the browser's window, beside the pointer.
    if (!box.matches(':popover-open')) box.showPopover();
    const { width, height } = box.getBoundingClientRect();
    const right = pointer.x + 16;
    const below = pointer.y + 16;
    box.style.left = `${Math.max(0, right + width > innerWidth ? pointer.x - width - 8 : right)}px`;
    box.style.top = `${Math.max(0, below + height > innerHeight ? pointer.y - height - 8 : below)}px`;
  });

  /** The transition the pointer is on. */
  let pointedEdge = $state<string>();

  /** How a transition can stand out: by itself, or as it leads into, out of, or back to the node the pointer is on. */
  type Emphasis = 'pointed' | 'incoming' | 'outgoing' | 'returning';
  const ARROWS: readonly (Emphasis | 'plain')[] = ['plain', 'pointed', 'incoming', 'outgoing', 'returning'];

  /**
   * Find how a transition stands out.
   * @param edge - The transition
   * @returns How, or `undefined` if it does not
   */
  function emphasisOf(edge: PlacedEdge): Emphasis | undefined {
    if (edge.id === pointedEdge) return 'pointed';
    if (!pointer) return undefined;
    const into = edge.to === pointer.node;
    if (edge.from === pointer.node) return into ? 'returning' : 'outgoing';
    return into ? 'incoming' : undefined;
  }

  const edges = $derived(
    (layout?.edges ?? []).map(edge => ({
      ...edge,
      points: edge.points.map(({ x, y }) => `${x},${y}`).join(' '),
      emphasis: emphasisOf(edge),
    })),
  );

  /**
   * Note which node or transition the pointer is on.
   * @param event - The movement
   */
  function trackPointer(event: PointerEvent): void {
    const on = event.target instanceof Element && event.target.closest<SVGElement>('[data-node], [data-edge]');
    const { node, edge } = on ? on.dataset : {};
    pointer = node ? { node, x: event.clientX, y: event.clientY } : undefined;
    pointedEdge = edge;
  }

  /** Forget where the pointer was. */
  function losePointer(): void {
    pointer = undefined;
    pointedEdge = undefined;
  }

  const dismissible = $derived(ondismiss && layout?.nodes.find(({ id }) => id === NESTED));

  // The baseline of a line of text, from the top of its block.
  const baseline = (index: number): number => (index + 0.75) * LINE_HEIGHT;
</script>

<details data-chart={chart} bind:this={panel} bind:open={expanded}>
  <summary>{label}</summary>
  {#if failed}
    <p role="alert">{text(`${LANG}.Diagram.Failed`)}</p>
  {:else if layout}
    <div
      class="scroll"
      role="presentation"
      bind:this={scroller}
      onpointermove={trackPointer}
      onpointerleave={losePointer}>
      <div class="drawing" style:width="{layout.width}px">
        <svg
          width={layout.width}
          height={layout.height}
          viewBox="0 0 {layout.width} {layout.height}"
          font-size={FONT_SIZE}
          role="img"
          aria-label={layout.label}>
          <defs>
            <!-- An arrowhead does not take on the colour of its line in every browser. -->
            {#each ARROWS as kind (kind)}
              <marker
                id="{uid}-{kind}"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerUnits="userSpaceOnUse"
                markerWidth={kind === 'plain' ? 8 : 12}
                markerHeight={kind === 'plain' ? 8 : 12}
                orient="auto">
                <path class={['arrow', kind]} d="M 0 0 L 10 5 L 0 10 z" />
              </marker>
            {/each}
          </defs>

          {#each layout.nodes as { id, type, x, y, width: w, height: h, title, wait, lines, composite } (id)}
            {#if type === 'initial'}
              <g data-node={id}><circle class="dot" cx={x + w / 2} cy={y + h / 2} r={w / 2 - 2} /></g>
            {:else if type === 'final'}
              <g data-node={id}>
                <circle class="ring" cx={x + w / 2} cy={y + h / 2} r={w / 2 - 1} />
                <circle class="dot" cx={x + w / 2} cy={y + h / 2} r={w / 2 - 5} />
              </g>
            {:else}
              <g
                data-node={id}
                data-chart={chartOf?.(id)}
                class={[
                  'node',
                  type,
                  {
                    composite,
                    waiting: wait.length > 0,
                    differs: marks?.get(id)?.differs,
                    highlighted: pointer?.node === id,
                  },
                  active?.get(id),
                ]}
                aria-current={active?.get(id) === 'certain' ? 'step' : undefined}>
                <rect {x} {y} width={w} height={h} rx={type === 'action' ? 16 : 6} />
                {#each title as line, index (index)}
                  <text class="title" x={x + w / 2} y={y + 12 + baseline(index)}>{line}</text>
                {/each}
                {#each wait as line, index (index)}
                  <text class="wait" x={x + w / 2} y={y + 12 + baseline(title.length + index)}>{line}</text>
                {/each}
                {#each lines as line, index (index)}
                  <text x={x + 12} y={y + 12 + baseline(title.length + wait.length + index)}>{line}</text>
                {/each}
              </g>
            {/if}
          {/each}

          {#each edges as { id, from, points, label: note, emphasis } (id)}
            <!-- It covers the chart it is in, so it stands for that chart in the menu. -->
            <g data-edge={id} data-chart={chartOf?.(from)} class={['edge', emphasis]}>
              <polyline class="reach" {points} />
              {#if note}<rect class="reach" x={note.x} y={note.y} width={note.width} height={note.height} />{/if}
              <polyline class="line" {points} marker-end="url(#{uid}-{emphasis ?? 'plain'})" />
              {#each note?.lines ?? [] as line, index (index)}
                <text x={note?.x} y={(note?.y ?? 0) + baseline(index)}>{line}</text>
              {/each}
            </g>
          {/each}
          <!-- Last, so that nothing covers them. -->
          {#each differing as { id, x, y, width: w } (id)}
            <g class="mark" data-node={id}>
              <circle cx={x + w} cy={y} r="10" />
              <text x={x + w} y={y + 5}>{(marks?.get(id)?.differs ?? 0) > 1 ? marks?.get(id)?.differs : '≠'}</text>
            </g>
          {/each}
        </svg>
        {#if dismissible}
          <div
            class="dismissible"
            style:left="{dismissible.x}px"
            style:top="{dismissible.y - 10}px"
            style:width="{dismissible.width + 10}px"
            style:height="{dismissible.height + 10}px">
            <button type="button" aria-label={text(`${LANG}.Diagram.Dismiss`)} data-tooltip onclick={ondismiss}>
              <i class="fa-solid fa-xmark" inert></i>
            </button>
          </div>
        {/if}
      </div>
    </div>
    {#if differing.length > 0}
      <!-- What a drawing shows is not read out. -->
      <ul class="read-out" aria-label={text(`${LANG}.Compare.Title`)}>
        {#each differing as { id } (id)}
          {#each marks?.get(id)?.lines ?? [] as { label: name, value }, index (index)}
            <li>{name}: {value}</li>
          {/each}
        {/each}
      </ul>
    {/if}
    {#if info.length > 0}
      <div class="info" role="tooltip" popover="manual" bind:this={box}>
        {#if subject}<strong>{subject}</strong>{/if}
        <dl>
          {#each info as { label: name, value }, index (index)}
            <dt>{name}</dt>
            <dd>{value}</dd>
          {/each}
        </dl>
      </div>
    {/if}
  {/if}
</details>

<style>
  details {
    flex: none;
    font-family: var(--font-primary, sans-serif);
    margin: 0;
    padding: 0.75rem;
    border: 1px solid var(--color-border, currentcolor);
    border-radius: 6px;
  }

  summary {
    cursor: pointer;
    font-weight: bold;
  }

  /* No taller than the window's content, whose height ActivityDiagram provides, so that both scrollbars can be reached. */
  .scroll {
    max-height: max(8rem, 100cqh - 5rem);
    margin-top: 0.5rem;
    overflow: auto;
  }

  .drawing {
    position: relative;
    margin: 0 auto;
  }

  .dismissible {
    position: absolute;
    pointer-events: none;
  }

  /* On the corner, where it covers neither the name nor what is around it, or as near to that as is in view. */
  .dismissible button {
    position: sticky;
    inset: 4px 4px auto auto;
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    min-height: 0;
    margin: 0 0 0 auto;
    padding: 0;
    border: 1px solid currentcolor;
    border-radius: 50%;
    background: var(--background, Canvas);
    color: var(--color-text-primary, CanvasText);
    font-size: 12px;
    line-height: 1;
    pointer-events: auto;
    cursor: pointer;
  }

  svg {
    display: block;
    color: var(--color-text-primary, currentcolor);
  }

  text {
    fill: currentcolor;
    stroke: none;
  }

  .title,
  .wait {
    text-anchor: middle;
  }

  .title {
    font-weight: bold;
  }

  .wait {
    font-style: italic;
  }

  .edge text {
    fill: var(--color-text-secondary, currentcolor);
  }

  /* A thin line is hard to point at, and so are the gaps in what is written at it. */
  .edge .reach {
    fill: none;
    stroke: none;
    stroke-width: 10;
    pointer-events: all;
  }

  polyline.reach {
    pointer-events: stroke;
  }

  /* `--emphasis` also reaches the arrowheads, which are drawn apart from their lines. */
  .pointed,
  .outgoing,
  .returning,
  .highlighted {
    --emphasis: var(--color-text-hyperlink, currentcolor);
  }

  .incoming {
    --emphasis: var(--color-level-info, currentcolor);
  }

  .edge:is(.pointed, .incoming, .outgoing, .returning) .line {
    stroke: var(--emphasis);
    stroke-width: 2.5;
  }

  /* So that colour is not all that tells them apart. */
  .edge:is(.incoming, .returning) .line {
    stroke-dasharray: 7 4;
  }

  /* No wider than the room there is, as that was measured in bold. */
  .edge:is(.pointed, .incoming, .outgoing, .returning) text {
    fill: var(--emphasis);
    font-weight: bold;
  }

  .arrow:not(.plain) {
    fill: var(--emphasis);
  }

  .dot,
  .arrow {
    fill: currentcolor;
  }

  .ring,
  .line {
    fill: none;
    stroke: currentcolor;
  }

  rect {
    fill: color-mix(in srgb, currentcolor 6%, transparent);
    stroke: currentcolor;
  }

  .composite rect {
    fill: none;
  }

  /* Its empty space belongs to it as well, for the menu. What is written on arrows does not get in the way of that. */
  .region rect {
    pointer-events: all;
    stroke-dasharray: 6 4;
  }

  .certain:not(.composite) rect {
    fill: color-mix(in srgb, var(--color-level-success, currentcolor) 35%, transparent);
    stroke-width: 2;
  }

  .possible:not(.composite) rect {
    fill: color-mix(in srgb, var(--color-level-success, currentcolor) 15%, transparent);
    stroke-dasharray: 3 3;
  }

  .certain.composite > rect {
    stroke: var(--color-level-success, currentcolor);
    stroke-width: 2;
  }

  .info {
    position: fixed;
    inset: auto;
    max-width: 20rem;
    margin: 0;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--color-border, currentcolor);
    border-radius: 6px;
    background: var(--background, Canvas);
    color: var(--color-text-primary, CanvasText);
    pointer-events: none;
  }

  dl {
    display: grid;
    grid-template-columns: auto auto;
    gap: 0.15rem 0.75rem;
    margin: 0.25rem 0 0;
  }

  dt,
  dd {
    margin: 0;
  }

  dd {
    font-weight: bold;
  }

  .waiting rect {
    stroke: var(--color-level-warning, currentcolor);
    stroke-width: 2;
  }

  .differs > rect {
    stroke: var(--color-level-error, currentcolor);
    stroke-width: 3;
  }

  /* A glow, as the outline already tells what is active, waiting or differs. */
  .highlighted > rect {
    stroke-width: 3;
    filter: drop-shadow(0 0 4px var(--emphasis));
  }

  .mark circle {
    fill: var(--color-level-error, currentcolor);
  }

  .mark text {
    fill: white;
    font-weight: bold;
    text-anchor: middle;
  }

  .read-out {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
  }
</style>
