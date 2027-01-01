import type { mount } from 'svelte';
import { unmount } from 'svelte';

/** What `mount` returns, for removing the component again. */
type Mounted = ReturnType<typeof mount>;

/** Mounts a component, with all it needs, into an element. */
export type Mount = (target: HTMLElement) => Mounted;

/** A Foundry window whose content is a Svelte component, removed again with the window. */
export abstract class SvelteApp extends foundry.applications.api.ApplicationV2 {
  #mounted: Mounted | undefined;

  /**
   * Prepare the content, each time the window is rendered.
   * @returns What mounts the component
   */
  protected abstract prepareContent(): Mount | Promise<Mount>;

  protected override async _renderHTML(): Promise<Mount> {
    return await this.prepareContent();
  }

  protected override _replaceHTML(mountContent: Mount, content: HTMLElement): void {
    this.#unmount();
    this.#mounted = mountContent(content);
  }

  protected override _tearDown(options: foundry.applications.api.ApplicationV2.ClosingOptions): void {
    this.#unmount();
    super._tearDown(options);
  }

  #unmount(): void {
    if (this.#mounted) void unmount(this.#mounted);
    this.#mounted = undefined;
  }
}

/** Render all of these windows that are open again, and the combat tracker with the button for one, as what they show has changed. */
export function renderAgain(): void {
  for (const app of foundry.applications.instances.values()) if (app instanceof SvelteApp) void app.render();
  void ui.combat?.render();
}
