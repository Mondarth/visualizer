/** A stand-in for `ApplicationV2` that renders into a detached element, following the order of Foundry's own calls. */
export class ApplicationV2Mock {
  readonly element = document.createElement('div');
  readonly options: { id?: string };

  constructor(options: { id?: string } = {}) {
    this.options = options;
  }

  async render(): Promise<this> {
    this._replaceHTML(await this._renderHTML(), this.element);
    return this;
  }

  close(): Promise<this> {
    this._tearDown({});
    return Promise.resolve(this);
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

/** A stand-in for `DocumentSheetV2`. */
export class DocumentSheetV2Mock extends ApplicationV2Mock {
  readonly document: unknown;

  constructor(options: { id?: string; document: unknown }) {
    super(options);
    this.document = options.document;
  }
}
