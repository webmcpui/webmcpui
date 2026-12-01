import {
  html,
  css,
  nothing,
  type CSSResultGroup,
  type TemplateResult,
} from 'lit';
import { property, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { WmcpFormControl, textFieldStyles } from './form-control.js';
import type { JSONSchema } from '@webmcpui/webmcp';

/** A single selectable option in a `<wmcp-select>`. */
export interface WmcpSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

/** A labelled group of options (renders as an `<optgroup>`). */
export interface WmcpSelectOptionGroup {
  label: string;
  options: WmcpSelectOption[];
}

/** An item in a `<wmcp-select>`'s `items` property — a plain option or a group. */
export type WmcpSelectItem = WmcpSelectOption | WmcpSelectOptionGroup;

function isGroup(item: WmcpSelectItem): item is WmcpSelectOptionGroup {
  return Array.isArray((item as WmcpSelectOptionGroup).options);
}

/**
 * `<wmcp-select>` — a form-associated, agent-operable single-select dropdown.
 *
 * Wraps a native `<select>` (correct keyboard nav, screen-reader behavior, and
 * mobile pickers for free). Options come from declarative `<option>` /
 * `<optgroup>` children (HTML-native, works with no build) or from the
 * `options` property (for JS / framework callers).
 *
 * The value is a single string, so form association and WebMCP fill behavior
 * come from {@link WmcpFormControl}; this adds the option model and a tool
 * schema whose `value` is an `enum` of the valid option values.
 *
 * Not auto-registered — call `defineComponents()` (or load the CDN bundle).
 */
export class WmcpSelect extends WmcpFormControl {
  static readonly tagName = 'wmcp-select';

  static styles: CSSResultGroup = [
    WmcpFormControl.styles,
    textFieldStyles,
    css`
      .select-wrap {
        position: relative;
      }
      .control {
        height: var(--input-height-md, 2.25rem);
        /* Room for the chevron so long labels never run under it. */
        padding-inline-end: calc(
          var(--input-padding-x, 0.75rem) + var(--select-chevron-size, 1rem) +
            var(--input-gap-icon, 0.5rem)
        );
        cursor: pointer;
        /* The OS arrow is replaced by the themeable chevron below. */
        appearance: none;
        -webkit-appearance: none;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .control.placeholder-shown {
        color: var(--input-placeholder, var(--muted-foreground, oklch(0.556 0 0)));
      }
      .control:disabled {
        cursor: not-allowed;
      }
      .chevron {
        position: absolute;
        top: 50%;
        inset-inline-end: var(--input-padding-x, 0.75rem);
        display: flex;
        width: var(--select-chevron-size, 1rem);
        height: var(--select-chevron-size, 1rem);
        translate: 0 -50%;
        color: var(--select-chevron, var(--input-icon, var(--muted-foreground, oklch(0.556 0 0))));
        pointer-events: none;
        transition: color var(--input-transition-duration, 150ms)
          var(--input-transition-easing, cubic-bezier(0.4, 0, 0.2, 1));
      }
      .chevron svg {
        width: 100%;
        height: 100%;
      }
      .control:focus-visible + .chevron,
      .control:hover:not(:disabled) + .chevron {
        color: var(--select-chevron-active, var(--input-text, var(--foreground, oklch(0.145 0 0))));
      }
      .control:disabled + .chevron {
        color: var(--input-icon-disabled, var(--muted-foreground, oklch(0.556 0 0)));
      }
    `,
  ];

  /**
   * Options as data. When non-empty, takes precedence over declarative
   * `<option>` children. Set as a property, not an attribute.
   */
  @property({ attribute: false }) options: WmcpSelectItem[] = [];

  /** The normalized option model actually rendered (property or declarative). */
  @state() private resolvedOptions: WmcpSelectItem[] = [];

  private optionObserver?: MutationObserver;

  protected override get controlNoun(): string {
    return 'select';
  }

  override connectedCallback(): void {
    this.syncOptions();
    super.connectedCallback();
    // Re-read declarative <option> children if they change at runtime.
    this.optionObserver = new MutationObserver(() => this.syncOptions());
    this.optionObserver.observe(this, { childList: true, subtree: true });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.optionObserver?.disconnect();
    this.optionObserver = undefined;
  }

  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('options')) this.syncOptions();
  }

  override updated(changed: Map<string, unknown>): void {
    super.updated(changed);
    // Option set changed → refresh the tool's enum.
    if (this.expose && changed.has('resolvedOptions')) {
      this.registerTool();
    }
  }

  private syncOptions(): void {
    this.resolvedOptions =
      this.options.length > 0 ? this.options : this.readDeclarativeOptions();
  }

  private readDeclarativeOptions(): WmcpSelectItem[] {
    const toOption = (o: HTMLOptionElement): WmcpSelectOption => ({
      value: o.value,
      label: o.textContent?.trim() || o.value,
      disabled: o.disabled,
    });
    const items: WmcpSelectItem[] = [];
    for (const child of Array.from(this.children)) {
      if (child instanceof HTMLOptGroupElement) {
        items.push({
          label: child.label,
          options: Array.from(
            child.querySelectorAll('option'),
          ).map(toOption),
        });
      } else if (child instanceof HTMLOptionElement) {
        items.push(toOption(child));
      }
    }
    return items;
  }

  /** All selectable options, flattened across groups. */
  flatOptions(): WmcpSelectOption[] {
    return this.resolvedOptions.flatMap((item) =>
      isGroup(item) ? item.options : [item],
    );
  }

  protected override toolInputSchema(): JSONSchema {
    return {
      type: 'object',
      properties: {
        value: {
          type: 'string',
          // Disabled options (a "Choose…" placeholder, say) are not values an
          // agent may pick, so they stay out of the published schema.
          enum: this.flatOptions()
            .filter((o) => !o.disabled)
            .map((o) => o.value),
          description: this.label || this.name || 'The option value to select.',
        },
      },
      required: ['value'],
    };
  }

  private renderOption(option: WmcpSelectOption) {
    return html`<option
      value=${option.value}
      ?disabled=${option.disabled ?? false}
      ?selected=${option.value === this.value}
    >
      ${option.label}
    </option>`;
  }

  /** Whether the muted placeholder option is what the select currently shows. */
  private get placeholderShown(): boolean {
    return (
      !this.value &&
      (Boolean(this.placeholder) ||
        this.flatOptions().some((o) => o.value === '' && o.disabled))
    );
  }

  protected override renderControl(): TemplateResult {
    return html`
      <div class="select-wrap">
      <select
        id="control"
        class="control ${this.placeholderShown ? 'placeholder-shown' : ''}"
        part="control"
        ?required=${this.required}
        ?disabled=${this.disabled}
        aria-invalid=${this.error ? 'true' : 'false'}
        aria-describedby=${this.describedBy ?? nothing}
        @change=${this.onInput}
      >
        ${this.placeholder
          ? html`<option value="" disabled ?selected=${!this.value}>
              ${this.placeholder}
            </option>`
          : nothing}
        ${repeat(
          this.resolvedOptions,
          (item, i) => (isGroup(item) ? `g:${item.label}:${i}` : `o:${item.value}`),
          (item) =>
            isGroup(item)
              ? html`<optgroup label=${item.label}>
                  ${item.options.map((o) => this.renderOption(o))}
                </optgroup>`
              : this.renderOption(item),
        )}
      </select>
      <span class="chevron" part="chevron" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6" /></svg>
      </span>
      </div>
    `;
  }
}
