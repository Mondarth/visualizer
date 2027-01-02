import type { mount } from 'svelte';
import { unmount } from 'svelte';

/** What `mount` returns, for removing the component again. */
type Mounted = ReturnType<typeof mount>;

/** Mounts a component, with all it needs, into an element. */
export type Mount = (target: HTMLElement) => Mounted;

/** What a Svelte component is mounted in, one at a time. */
export class Content {
  #mounted: Mounted | undefined;

  /**
   * Show a component, in the place of the one before.
   * @param mountContent - Mounts it
   * @param target - Where
   */
  replace(mountContent: Mount, target: HTMLElement): void {
    this.remove();
    this.#mounted = mountContent(target);
  }

  /** Remove what is shown. */
  remove(): void {
    if (this.#mounted) void unmount(this.#mounted);
    this.#mounted = undefined;
  }
}

/** A Foundry window whose content is a Svelte component, removed again with the window. */
export abstract class SvelteApp extends foundry.applications.api.ApplicationV2 {
  readonly #content = new Content();

  /**
   * Prepare the content, each time the window is rendered.
   * @returns What mounts the component
   */
  protected abstract prepareContent(): Mount | Promise<Mount>;

  protected override async _renderHTML(): Promise<Mount> {
    return await this.prepareContent();
  }

  protected override _replaceHTML(mountContent: Mount, content: HTMLElement): void {
    this.#content.replace(mountContent, content);
  }

  protected override _tearDown(options: foundry.applications.api.ApplicationV2.ClosingOptions): void {
    this.#content.remove();
    super._tearDown(options);
  }
}

/** Render all of these windows that are open again, and the combat tracker with the button for one, as what they show has changed. */
export function renderAgain(): void {
  for (const app of foundry.applications.instances.values()) if (app instanceof SvelteApp) void app.render();
  void ui.combat?.render();
}
