import { html, css, type CSSResultGroup, type TemplateResult } from 'lit';
import { property } from 'lit/decorators.js';
import type { JSONSchema, WebMCPToolAnnotations } from '@webmcpui/webmcp';
import {
  formInputSchema,
  formToolOutputSchema,
  hasNativeDeclarativeForms,
  runFormTool,
  type FormToolResult,
} from '@webmcpui/webmcp/forms';
import { WmcpExposable, joinToolName } from './exposable.js';

/**
 * `<wmcp-form>` — expose a whole `<form>` as **one** WebMCP tool.
 *
 * Wrap any form (native controls, `<wmcp-*>` controls, or a mix):
 *
 * ```html
 * <wmcp-form name="booking" label="Book a table" expose>
 *   <form>
 *     <wmcp-input name="email" label="Email" type="email" required></wmcp-input>
 *     <wmcp-select name="party" label="Party size">…</wmcp-select>
 *     <wmcp-button type="submit">Book</wmcp-button>
 *   </form>
 * </wmcp-form>
 * ```
 *
 * The tool's `inputSchema` has one property per control `name`, synthesized
 * the way Chrome's declarative form API does it (labels become descriptions,
 * `required` becomes `required[]`, selects become enums) — `<wmcp-*>` controls
 * contribute their own parameter schema, so enums, booleans and numbers come
 * through exactly. Calling the tool fills every control through the same
 * validate-and-announce path a direct call would, then either focuses the
 * submit button for the user (default) or submits when `auto-submit` is set.
 *
 * This is the form-level counterpart to per-control `expose`: a 12-field
 * checkout is one tool call instead of twelve, which is how Chrome's guidance
 * says to budget an agent's context. Controls inside may still carry their own
 * `expose` when a field needs to be adjustable on its own.
 *
 * While an agent is filling the form the element reflects `agent-active`, and
 * the inner form carries `tool-form-active` (its submit button
 * `tool-submit-active`) until the form submits or resets — the attribute
 * stand-ins for Chrome's `:tool-form-active` / `:tool-submit-active`. The form
 * also dispatches `wmcp-tool-call` and `wmcp-tool-result`.
 *
 * If the inner form carries Chrome's own `toolname` attribute and the browser
 * implements the declarative API natively, this element steps aside and lets
 * the browser register the tool.
 *
 * Not auto-registered — call `defineComponents()` (or load the CDN bundle).
 */
export class WmcpForm extends WmcpExposable {
  static readonly tagName = 'wmcp-form';

  static styles: CSSResultGroup = css`
    :host {
      display: block;
    }
    :host([hidden]) {
      display: none;
    }
    /* The polyfilled stand-in for Chrome's form:tool-form-active. */
    ::slotted(form[tool-form-active]) {
      outline: var(--form-agent-ring-width, 2px) dashed
        var(--form-agent-ring, var(--ring, oklch(0.708 0 0)));
      outline-offset: var(--form-agent-ring-offset, 4px);
      border-radius: var(--form-agent-ring-radius, var(--radius, 0.625rem));
    }
  `;

  /** Identifier used to build the default tool name (`fill-<name>` / `submit-<name>`). */
  @property() name = '';

  /** Human-readable name of the form; the tool's title and the noun in its description. */
  @property() label = '';

  /**
   * Submit the form after filling it. Off by default: the agent fills, the
   * submit button receives focus, and the person reviews and submits. Marks
   * the tool `consequentialHint: true` when on.
   */
  @property({ type: Boolean, reflect: true, attribute: 'auto-submit' })
  autoSubmit = false;

  /** Reflected while an agent call is filling or submitting the form. */
  @property({ type: Boolean, reflect: true, attribute: 'agent-active' })
  agentActive = false;

  private controlObserver?: MutationObserver;
  private warnedNative = false;

  /** The wrapped `<form>` (the first one in the light DOM). */
  get form(): HTMLFormElement | null {
    return this.querySelector('form');
  }

  protected override get defaultToolName(): string {
    const fromForm = this.form?.getAttribute('toolname');
    if (fromForm) return fromForm;
    const id = this.name || this.form?.getAttribute('name') || this.form?.id || 'form';
    return joinToolName(this.autoSubmit ? 'submit' : 'fill', id);
  }

  protected override get defaultToolDescription(): string {
    const fromForm = this.form?.getAttribute('tooldescription');
    if (fromForm) return fromForm;
    const noun = this.label || this.name || 'form';
    return this.autoSubmit
      ? `Fill in and submit the "${noun}" form.`
      : `Fill in the "${noun}" form for the user to review and submit.`;
  }

  protected override get toolTitle(): string | undefined {
    return this.label || undefined;
  }

  protected override toolInputSchema(): JSONSchema {
    const form = this.form;
    return form ? formInputSchema(form) : { type: 'object', properties: {} };
  }

  protected override toolOutputSchema(): JSONSchema {
    return formToolOutputSchema;
  }

  protected override toolAnnotations(): WebMCPToolAnnotations | undefined {
    const autoSubmit =
      this.autoSubmit || this.form?.hasAttribute('toolautosubmit') === true;
    return this.consequential || autoSubmit ? { consequentialHint: true } : undefined;
  }

  protected override get toolReactiveProps(): readonly string[] {
    return [...super.toolReactiveProps, 'name', 'label', 'autoSubmit'];
  }

  protected override async executeTool(
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<FormToolResult> {
    const form = this.form;
    if (!form) {
      return {
        ok: false,
        message: `The "${this.label || this.name || 'form'}" tool has no <form> inside <wmcp-form>.`,
        error: 'No form.',
        filled: {},
        ignored: Object.keys(args ?? {}),
        invalid: [],
        submitted: false,
        autoSubmit: this.autoSubmit,
      };
    }
    this.agentActive = true;
    try {
      return await runFormTool(
        form,
        args,
        {
          name: this.resolvedToolName,
          autoSubmit: this.autoSubmit || form.hasAttribute('toolautosubmit'),
        },
        signal,
      );
    } finally {
      this.agentActive = false;
    }
  }

  /**
   * Defer to the browser when it implements the declarative API natively and
   * the inner form is annotated for it — the browser already owns that tool.
   */
  protected override registerTool(): void {
    const form = this.form;
    if (
      this.expose &&
      form?.hasAttribute('toolname') &&
      hasNativeDeclarativeForms()
    ) {
      if (!this.warnedNative) {
        this.warnedNative = true;
        console.info(
          `[webmcpui] <wmcp-form> is leaving "${form.getAttribute('toolname')}" to the browser's native declarative WebMCP support.`,
        );
      }
      return;
    }
    super.registerTool();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // The schema is derived from the light DOM: re-reconcile when controls or
    // their schema-bearing attributes change. registerTool() compares a
    // signature, so unchanged schemas never churn the host.
    this.controlObserver = new MutationObserver(() => this.registerTool());
    this.controlObserver.observe(this, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'name',
        'required',
        'disabled',
        'type',
        'label',
        'toolparamdescription',
        'toolname',
        'tooldescription',
        'toolautosubmit',
        'min',
        'max',
        'step',
        'multiple',
        'value',
      ],
    });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.controlObserver?.disconnect();
    this.controlObserver = undefined;
  }

  override render(): TemplateResult {
    return html`<slot></slot>`;
  }
}
