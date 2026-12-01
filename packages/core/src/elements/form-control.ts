import {
  html,
  css,
  nothing,
  type CSSResult,
  type CSSResultGroup,
  type TemplateResult,
} from 'lit';
import { property, state } from 'lit/decorators.js';
import {
  isStandardSchema,
  validateStandard,
  type StandardSchemaV1,
} from '../standard-schema.js';
import { WmcpExposable, joinToolName } from './exposable.js';
import {
  attachInternalsSafe,
  supportsFormAssociation,
  warnFormAssociationUnavailable,
} from '../internals.js';
import type { JSONSchema } from '@webmcpui/webmcp';
import {
  toolFailed,
  toolOk,
  toolResultSchema,
  type WmcpToolResult,
} from '../tool-result.js';

/**
 * Base class for form-associated, agent-operable controls.
 *
 * Owns everything shared across the form primitives:
 * - native `<form>` participation via ElementInternals (`formAssociated`)
 * - Standard Schema validation + a11y error wiring
 * - imperative WebMCP exposure (feature-detected, no-op when absent)
 * - label / control / message layout and the shared themed appearance
 *
 * Subclasses implement {@link renderControl} (the actual `<input>` /
 * `<textarea>` / …) and may override {@link controlNoun} and
 * {@link toolInputSchema}. Abstract — not registered on its own.
 */

/**
 * Text-field box appearance for the `.control` element. Used by input,
 * textarea, and select — the controls that render as a bordered field.
 */
export const textFieldStyles: CSSResult = css`
  .control {
    box-sizing: border-box;
    width: 100%;
    padding: var(--input-padding-y, 0.5rem) var(--input-padding-x, 0.75rem);
    font-family: inherit;
    font-size: var(--input-font-size, 0.875rem);
    line-height: var(--input-line-height, 1.25rem);
    color: var(--input-text, var(--foreground, oklch(0.145 0 0)));
    background: var(--input-bg, var(--background, oklch(1 0 0)));
    border: var(--input-border-width, 1px) solid
      var(--input-border, var(--input, oklch(0.922 0 0)));
    border-radius: var(--input-radius, var(--radius, 0.625rem));
    transition: border-color var(--input-transition-duration, 150ms)
        var(--input-transition-easing, cubic-bezier(0.4, 0, 0.2, 1)),
      box-shadow var(--input-transition-duration, 150ms)
        var(--input-transition-easing, cubic-bezier(0.4, 0, 0.2, 1));
  }
  .control::placeholder {
    color: var(--input-placeholder, var(--muted-foreground, oklch(0.556 0 0)));
  }
  .control:hover:not(:disabled) {
    border-color: var(--input-border-hover, var(--border, oklch(0.922 0 0)));
  }
  .control:focus-visible {
    outline: none;
    border-color: var(--input-border-focus, var(--ring, oklch(0.708 0 0)));
    box-shadow: 0 0 0 var(--ring-width, 3px)
      color-mix(in oklch, var(--ring, oklch(0.708 0 0)) 40%, transparent);
  }
  .control:disabled {
    color: var(--input-text-disabled, var(--muted-foreground, oklch(0.556 0 0)));
    background: var(--input-bg-disabled, var(--muted, oklch(0.97 0 0)));
    cursor: not-allowed;
  }
  :host([invalid]) .control {
    border-color: var(
      --input-border-error,
      var(--destructive, oklch(0.577 0.245 27.325))
    );
  }
`;

/**
 * Shared base for every `<wmcp-*>` form control: form association via
 * `ElementInternals`, Standard Schema validation, accessible error messaging,
 * and opt-in WebMCP tool exposure. Each concrete element is a thin subclass
 * that supplies its control markup and tool schema. Abstract — not registered
 * on its own.
 */
export abstract class WmcpFormControl extends WmcpExposable {
  static formAssociated = true;

  // Shared by every control: host layout, label, and the message/error text.
  // Text-field box styling lives in `textFieldStyles` (opted into by input /
  // textarea / select) so non-text controls like checkbox don't inherit it.
  static styles: CSSResultGroup = css`
    :host {
      display: inline-flex;
      flex-direction: column;
      gap: var(--input-gap-label, 0.375rem);
      font-family: var(
        --input-font-family,
        ui-sans-serif,
        system-ui,
        sans-serif
      );
    }
    :host([hidden]) {
      display: none;
    }
    label {
      font-size: var(--input-font-size-label, 0.875rem);
      font-weight: var(--input-font-weight-label, 500);
      color: var(--input-label, var(--foreground, oklch(0.145 0 0)));
    }
    .message {
      font-size: var(--input-font-size-helper, 0.8125rem);
    }
    .helper {
      color: var(--input-helper, var(--muted-foreground, oklch(0.556 0 0)));
    }
    .error {
      color: var(
        --input-error-text,
        var(--destructive, oklch(0.577 0.245 27.325))
      );
    }
  `;

  /** Visible label text. */
  @property() label = '';

  /**
   * Form control name (used for submission and the default tool name).
   *
   * Reflected: form-associated custom elements are submitted under their `name`
   * *attribute*, so when a framework (React/Vue) sets `name` as a DOM property,
   * it must reflect to the attribute — otherwise `new FormData(form)` drops the
   * field entirely.
   */
  @property({ reflect: true }) name = '';

  /** Current value (reflected to the form). */
  @property() value = '';

  @property() placeholder = '';

  @property({ type: Boolean, reflect: true }) required = false;

  @property({ type: Boolean, reflect: true }) disabled = false;

  /** Helper text shown below the control when there is no error. */
  @property({ attribute: 'helper-text' }) helperText = '';

  /** Message shown when a `required` control is empty. */
  @property({ attribute: 'required-message' }) requiredMessage = '';

  // `expose`, `tool-name`, and `tool-description` live on WmcpExposable.

  /**
   * Standard Schema validator (Zod, Valibot, ArkType, …). Set as a property,
   * not an attribute. Validation runs on input and on form validation.
   */
  @property({ attribute: false })
  schema?: StandardSchemaV1<unknown, unknown>;

  @state() protected error = '';

  /**
   * `ElementInternals`, or `null` in an environment without `attachInternals`
   * (happy-dom). Never touched directly — every use is gated on
   * {@link formAssociationAvailable}.
   */
  protected readonly internals: ElementInternals | null =
    attachInternalsSafe(this);

  /**
   * Whether native `<form>` participation actually works here. False only in
   * partial-DOM test environments, where the control still renders, validates,
   * and exposes its WebMCP tool — it just doesn't join a form. The `internals`
   * null check at each call site is what narrows the type; this flag is the
   * behavioral gate.
   */
  protected readonly formAssociationAvailable: boolean =
    supportsFormAssociation(this.internals);

  /** Noun used in default tool names/descriptions when `name` is empty. */
  protected get controlNoun(): string {
    return 'field';
  }

  /** The rendered control element (`<input>` / `<textarea>` / `<select>`). */
  protected get control():
    | HTMLInputElement
    | HTMLTextAreaElement
    | HTMLSelectElement
    | null {
    return this.renderRoot?.querySelector('input, textarea, select') ?? null;
  }

  /** Id to point the control's `aria-describedby` at, if any. */
  protected get describedBy(): string | undefined {
    return this.error ? 'wmcp-error' : this.helperText ? 'wmcp-helper' : undefined;
  }

  override connectedCallback(): void {
    super.connectedCallback(); // WmcpExposable registers the tool if [expose].
    this.syncFormValue();
    this.addEventListener('invalid', this.onInvalid);
    // Establish initial validity (e.g. a required-empty field) without
    // surfacing the message until the form is reported.
    void this.validate(false);
  }

  /**
   * The value contributed to the containing form. Defaults to the string
   * `value`; controls with a conditional contribution (e.g. an unchecked
   * checkbox) override this and may return `null` to contribute nothing.
   */
  protected getFormValue(): string | File | FormData | null {
    return this.value;
  }

  /**
   * Push the current form value into ElementInternals.
   *
   * The first place a control reaches for form association, so it is also where
   * the one-time "no form association here" warning fires.
   */
  protected syncFormValue(): void {
    if (!this.internals || !this.formAssociationAvailable) {
      warnFormAssociationUnavailable();
      return;
    }
    this.internals.setFormValue(this.getFormValue());
  }

  /**
   * The value passed to the schema validator. Defaults to the string `value`;
   * boolean controls (checkbox) override to validate their checked state.
   */
  protected get validationValue(): unknown {
    return this.value;
  }

  /**
   * Whether the control counts as empty for the `required` constraint.
   * Defaults to an empty string value; boolean controls (checkbox) override.
   */
  protected get isEmpty(): boolean {
    return this.value === '';
  }

  /** Default message for the `required` constraint when none is provided. */
  protected get requiredMessageDefault(): string {
    return 'This field is required.';
  }

  /**
   * An element-specific constraint violation for the current value (a date
   * outside `min`/`max`, say), or `''` when the value is acceptable. Checked
   * after `required` and before the Standard Schema; reported as a
   * `customError`. Subclasses override.
   */
  protected constraintError(): string {
    return '';
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback(); // WmcpExposable disposes the tool.
    this.removeEventListener('invalid', this.onInvalid);
  }

  override updated(changed: Map<string, unknown>): void {
    super.updated(changed); // WmcpExposable re-registers / disposes the tool.
    this.syncFormValue();
  }

  protected override get defaultToolName(): string {
    return joinToolName('fill', this.name || this.controlNoun);
  }

  protected override get defaultToolDescription(): string {
    return `Set the value of the "${this.label || this.name || this.controlNoun}" field.`;
  }

  protected override get toolTitle(): string | undefined {
    return this.label || undefined;
  }

  /** Result: the field, its new value, and whether it passed validation. */
  protected override toolOutputSchema(): JSONSchema {
    return toolResultSchema(
      {
        field: { type: 'string', description: 'The field that was set.' },
        value: { type: 'string', description: 'The value the field now holds.' },
        valid: {
          type: 'boolean',
          description: 'Whether the new value passed validation.',
        },
      },
      ['field', 'value', 'valid'],
    );
  }

  protected override get toolReactiveProps(): readonly string[] {
    return [...super.toolReactiveProps, 'name', 'label'];
  }

  protected override async executeTool(
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<WmcpToolResult> {
    const noun = this.label || this.name || this.controlNoun;
    if (signal.aborted) {
      return toolFailed(`The call to set "${noun}" was cancelled before it ran.`, {
        field: noun,
        value: this.stateDescription(),
        valid: !this.error,
      });
    }
    await this.applyAgentValue(args);
    const detail = { field: noun, value: this.stateDescription(), valid: !this.error };
    return this.error
      ? toolFailed(`Set "${noun}" but validation failed: ${this.error}`, {
          ...detail,
          error: this.error,
        })
      : toolOk(`Set "${noun}" to "${this.stateDescription()}".`, detail);
  }

  /**
   * Apply the agent's tool arguments to component state. Defaults to treating
   * `args.value` as the new string value; controls with a different shape
   * (e.g. checkbox's `args.checked`) override this.
   */
  protected async applyAgentValue(
    args: Record<string, unknown>,
  ): Promise<void> {
    const next = args.value;
    await this.setValueFromAgent(next == null ? '' : String(next));
  }

  /** Human-readable current state, used in the tool's result message. */
  protected stateDescription(): string {
    return this.value;
  }

  /** JSON Schema for the WebMCP tool's args. Defaults to a single string. */
  protected override toolInputSchema(): JSONSchema {
    return {
      type: 'object',
      properties: {
        value: {
          type: 'string',
          description: this.label || this.name || 'The value to set.',
        },
      },
      required: ['value'],
    };
  }

  /**
   * Which input property this control's tool takes (`value`, or `checked` for
   * boolean controls). Drives {@link toolParameterSchema} and
   * {@link applyToolParameter}.
   */
  protected get toolParameterKey(): string {
    return 'value';
  }

  /**
   * The JSON Schema of this control's single tool parameter — the protocol a
   * form-level tool (`<wmcp-form>`, `exposeForm()` from
   * `@webmcpui/webmcp/forms`) uses to fold the control into one form schema.
   */
  toolParameterSchema(): JSONSchema {
    const properties = this.toolInputSchema().properties as Record<string, JSONSchema>;
    return properties[this.toolParameterKey] ?? { type: 'string' };
  }

  /**
   * Apply a single tool-parameter value, as a form-level tool would: the same
   * validate-and-announce path as a direct call to this control's own tool.
   */
  async applyToolParameter(value: unknown): Promise<void> {
    await this.applyAgentValue({ [this.toolParameterKey]: value });
  }

  /** The current validation message, or `''` when valid (mirrors native controls). */
  get validationMessage(): string {
    if (this.internals && this.formAssociationAvailable) {
      return this.internals.validationMessage;
    }
    return this.error;
  }

  /** Apply a value as if a user typed it: update, validate, announce. */
  async setValueFromAgent(value: string): Promise<void> {
    this.value = value;
    await this.validate();
    this.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    this.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  }

  protected async onInput(event: Event): Promise<void> {
    this.value = (
      event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    ).value;
    await this.validate();
  }

  /** Compute validity: the `required` constraint first, then the schema. */
  private async computeValidity(): Promise<{
    valid: boolean;
    message: string;
    flags: ValidityStateFlags;
  }> {
    if (this.required && this.isEmpty) {
      return {
        valid: false,
        message: this.requiredMessage || this.requiredMessageDefault,
        flags: { valueMissing: true },
      };
    }
    const constraint = this.constraintError();
    if (constraint) {
      return { valid: false, message: constraint, flags: { customError: true } };
    }
    if (isStandardSchema(this.schema)) {
      const outcome = await validateStandard(this.schema, this.validationValue);
      if (!outcome.valid) {
        return {
          valid: false,
          message: outcome.errors[0] ?? 'Invalid value',
          flags: { customError: true },
        };
      }
    }
    return { valid: true, message: '', flags: {} };
  }

  /**
   * Validate and reflect the result to the form via ElementInternals.
   *
   * @param show When true (default, on interaction) the error is also made
   *   visible. When false (on connect/reset) validity is set for
   *   `form.checkValidity()` but the message stays hidden until the form is
   *   actually reported (native-style — the `invalid` event reveals it).
   */
  async validate(show = true): Promise<boolean> {
    const { valid, message, flags } = await this.computeValidity();
    // Validation itself is environment-independent; only *reflecting* it to the
    // form needs ElementInternals, so a partial-DOM environment still gets the
    // computed result, the `invalid` attribute, and the visible message.
    if (this.internals && this.formAssociationAvailable) {
      if (valid) {
        this.internals.setValidity({});
      } else {
        this.internals.setValidity(flags, message, this.control ?? undefined);
      }
    }
    if (show) {
      this.error = valid ? '' : message;
      this.toggleAttribute('invalid', !valid);
    }
    return valid;
  }

  /** Reveal the validation message when the form reports validity (submit). */
  private readonly onInvalid = (): void => {
    // Without form association a form can't report validity, so this only ever
    // fires from a hand-dispatched event; keep the last computed message rather
    // than blanking it.
    if (this.internals && this.formAssociationAvailable) {
      this.error = this.internals.validationMessage;
    }
    this.toggleAttribute('invalid', true);
  };

  /** Called by the form when it resets. */
  formResetCallback(): void {
    this.value = '';
    this.error = '';
    this.toggleAttribute('invalid', false);
    void this.validate(false);
  }

  /** Subclasses render their control element here (id/class "control"). */
  protected abstract renderControl(): TemplateResult;

  protected renderMessage(): TemplateResult | typeof nothing {
    return this.error
      ? html`<span id="wmcp-error" class="message error" role="alert"
          >${this.error}</span
        >`
      : this.helperText
        ? html`<span id="wmcp-helper" class="message helper"
            >${this.helperText}</span
          >`
        : nothing;
  }

  override render(): TemplateResult {
    return html`
      ${this.label
        ? html`<label for="control">${this.label}</label>`
        : nothing}
      ${this.renderControl()}
      ${this.renderMessage()}
    `;
  }
}
