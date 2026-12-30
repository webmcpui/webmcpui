import { LitElement, html, css, type CSSResultGroup, type TemplateResult } from 'lit';

/**
 * `<wmcp-card>` — a surface container. Purely presentational (no WebMCP tool);
 * content is slotted so consumers compose freely. Padding, border, radius, and
 * an optional elevation shadow are themeable.
 *
 * The surface is the inner `part="base"`, so page resets can't strip it; style it
 * via the custom properties or `::part(base)`.
 *
 * Not auto-registered — call `defineComponents()` (or load the CDN bundle).
 */
export class WmcpCard extends LitElement {
  static readonly tagName = 'wmcp-card';

  static styles: CSSResultGroup = css`
    :host {
      display: block;
    }
    :host([hidden]) {
      display: none;
    }
    .base {
      display: block;
      box-sizing: border-box;
      height: 100%;
      padding: var(--card-padding, 1.25rem);
      color: var(--card-text, var(--card-foreground, oklch(0.145 0 0)));
      background: var(--card-bg, var(--card, oklch(1 0 0)));
      border: 1px solid var(--card-border, var(--border, oklch(0.922 0 0)));
      border-radius: var(--card-radius, var(--radius, 0.625rem));
      box-shadow: var(--card-shadow, none);
      font-family: var(--card-font-family, ui-sans-serif, system-ui, sans-serif);
    }
  `;

  override render(): TemplateResult {
    return html`<div class="base" part="base"><slot></slot></div>`;
  }
}
