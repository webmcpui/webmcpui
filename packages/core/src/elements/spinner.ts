import {
  LitElement,
  html,
  css,
  type CSSResultGroup,
  type PropertyValues,
  type TemplateResult,
} from 'lit';
import { property } from 'lit/decorators.js';

/**
 * `<wmcp-spinner>` — an indeterminate loading indicator. Presentational;
 * `role="status"` with an accessible `label` (default "Loading…"). Stops
 * animating under `prefers-reduced-motion`.
 *
 * The surface is the inner `part="base"`, so page resets can't strip it; style it
 * via the custom properties or `::part(base)`.
 *
 * Not auto-registered — call `defineComponents()` (or load the CDN bundle).
 */
export class WmcpSpinner extends LitElement {
  static readonly tagName = 'wmcp-spinner';

  static styles: CSSResultGroup = css`
    :host {
      display: inline-block;
      width: calc(var(--spinner-size, 1.25rem) + 2 * var(--spinner-width, 2px));
      height: calc(var(--spinner-size, 1.25rem) + 2 * var(--spinner-width, 2px));
    }
    :host([hidden]) {
      display: none;
    }
    .base {
      display: block;
      box-sizing: border-box;
      width: 100%;
      height: 100%;
      border: var(--spinner-width, 2px) solid
        var(--spinner-track, var(--secondary, oklch(0.97 0 0)));
      border-top-color: var(--spinner-color, var(--primary, oklch(0.205 0 0)));
      border-radius: 50%;
    }
    @media (prefers-reduced-motion: no-preference) {
      .base {
        animation: spinner-rotate 0.6s linear infinite;
      }
      @keyframes spinner-rotate {
        to {
          rotate: 360deg;
        }
      }
    }
  `;

  /** Accessible label for assistive tech. */
  @property() label = 'Loading…';

  override connectedCallback(): void {
    super.connectedCallback();
    this.setAttribute('role', 'status');
  }

  override render(): TemplateResult {
    return html`<span class="base" part="base"></span>`;
  }

  override updated(changed: PropertyValues<this>): void {
    // `label` is the spinner's accessible name; keep aria-label in sync with it
    // (also runs on first render, so the name is set once mounted).
    if (changed.has('label')) this.setAttribute('aria-label', this.label);
  }
}
