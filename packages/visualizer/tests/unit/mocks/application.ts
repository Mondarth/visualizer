interface MenuEntry {
  label: string;
  onClick: (event: Event, target: HTMLElement) => void;
}

/** A stand-in for `ApplicationV2` that renders into a detached element, following the order of Foundry's own calls. */
export class ApplicationV2Mock {
  readonly element = document.createElement('div');
  readonly options: { id?: string };
  #rendered = false;

  constructor(options: { id?: string } = {}) {
    this.options = options;
  }

  async render(): Promise<this> {
    this._replaceHTML(await this._renderHTML(), this.element);
    if (!this.#rendered) await this._onFirstRender({}, {});
    this.#rendered = true;
    return this;
  }

  close(): Promise<this> {
    this._tearDown({});
    return Promise.resolve(this);
  }

  protected _onFirstRender(_context: object, _options: object): Promise<void> {
    return Promise.resolve();
  }

  /**
   * Show a menu on right-click, as Foundry does, but with buttons in place of its list.
   * @param handler - Provides the entries
   * @param selector - What the menu is for
   */
  protected _createContextMenu(handler: () => MenuEntry[], selector: string): void {
    this.element.addEventListener('contextmenu', event => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>(selector) : null;
      document.querySelector('#context-menu')?.remove();
      if (!target) return;
      const menu = document.createElement('nav');
      menu.id = 'context-menu';
      for (const { label, onClick } of handler()) {
        const button = document.createElement('button');
        button.textContent = label;
        button.addEventListener('click', click => {
          onClick(click, target);
          menu.remove();
        });
        menu.append(button);
      }
      document.body.append(menu);
    });
  }

  protected _renderHTML(): Promise<unknown> {
    return Promise.resolve();
  }

  protected _replaceHTML(_result: unknown, _content: HTMLElement): void {
    throw new Error('Not implemented, as in Foundry');
  }

  protected _tearDown(_options: object): void {
    this.element.remove();
  }
}

/** A stand-in for `JournalEntryPageSheet`, which shows a page within its journal, or by itself to edit it. */
export class JournalEntryPageSheetMock extends ApplicationV2Mock {
  readonly document: unknown;
  readonly isView: boolean;

  constructor(options: { id?: string; document: unknown; mode?: 'view' | 'edit' }) {
    super(options);
    this.document = options.document;
    this.isView = options.mode === 'view';
  }
}

/** A stand-in for `DocumentSheetV2`. */
export class DocumentSheetV2Mock extends ApplicationV2Mock {
  readonly document: unknown;

  constructor(options: { id?: string; document: unknown }) {
    super(options);
    this.document = options.document;
  }
}
