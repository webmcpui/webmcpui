import { LitElement } from 'lit';
import { property } from 'lit/decorators.js';
import {
  exposeTool,
  isDevEnv,
  sanitizeToolName,
  type JSONSchema,
  type ToolDisposer,
  type WebMCPToolAnnotations,
  type WebMCPToolDefinition,
} from '@webmcpui/webmcp';

/**
 * Separator in generated tool names (`fill-email`, `submit-booking`). Kebab-case
 * matches the examples in Chrome's WebMCP documentation; the spec itself allows
 * `_`, `-` and `.`. One constant so the convention is trivially changeable.
 */
export const TOOL_NAME_SEPARATOR = '-';

/** Join name parts with {@link TOOL_NAME_SEPARATOR}, skipping empty parts. */
export function joinToolName(...parts: string[]): string {
  return parts.filter(Boolean).join(TOOL_NAME_SEPARATOR);
}

/**
 * Base for every element that can register itself as a WebMCP tool — both the
 * *value* controls ({@link WmcpFormControl}) and the *action* elements
 * ({@link WmcpAction}).
 *
 * It owns only the exposure *mechanism*: the `expose` / `tool-name` /
 * `tool-description` opt-in surface, the tool's lifecycle (register on connect,
 * dispose on disconnect, re-register when its identity changes, drop when
 * `expose` is turned off), and the single `exposeTool` call. The spec-sensitive
 * registration/disposal itself lives one layer down in `exposeTool`, so this is
 * thin wiring over a single source of truth.
 *
 * Registration is reconciled against a signature of the tool's identity (name,
 * title, description, schemas, annotations): a mount registers exactly once
 * even though both `connectedCallback` and the first `updated()` run through
 * here, and a property change that leaves the tool's identity unchanged does
 * not churn the host with an unregister/register pair (which would fire two
 * `toolchange` events and invalidate any `Tool` handle an agent holds).
 *
 * Each subtree supplies the *policy* via hooks — {@link defaultToolName},
 * {@link defaultToolDescription}, {@link toolInputSchema},
 * {@link toolOutputSchema}, {@link toolAnnotations}, {@link executeTool} —
 * plus {@link toolReactiveProps} when extra properties feed the tool's
 * identity. Abstract — not registered on its own.
 */
export abstract class WmcpExposable extends LitElement {
  /** Whether to expose this element as a WebMCP tool. */
  @property({ type: Boolean }) expose = false;

  /** Override the generated WebMCP tool name. */
  @property({ attribute: 'tool-name' }) toolName = '';

  /** Override the generated WebMCP tool description. */
  @property({ attribute: 'tool-description' }) toolDescription = '';

  /**
   * Mark the tool as consequential (spec `consequentialHint`): calling it has
   * a significant, real-world or hard-to-reverse effect, so the agent should
   * confirm with the user first. Submit buttons set it by default; set it on
   * anything else that deletes, pays, sends, or books.
   */
  @property({ type: Boolean, reflect: true }) consequential = false;

  private toolDisposer: ToolDisposer | undefined;
  private registeredSignature = '';
  private warnedToolName = '';

  /** Tool name used when `tool-name` is not set (before sanitization). */
  protected abstract get defaultToolName(): string;

  /** Description used when `tool-description` is not set. */
  protected abstract get defaultToolDescription(): string;

  /**
   * The resolved WebMCP tool name: `tool-name` or the generated default,
   * sanitized to the spec's `[A-Za-z0-9_.-]{1,128}` constraint. What this
   * returns is exactly what the host sees.
   */
  get resolvedToolName(): string {
    const raw = this.toolName || this.defaultToolName;
    const name = sanitizeToolName(raw);
    if (name !== raw && isDevEnv && this.warnedToolName !== raw) {
      this.warnedToolName = raw;
      console.warn(
        `[webmcpui] <${this.localName}> tool name "${raw}" is not a valid ` +
          `WebMCP tool name (1–128 ASCII letters, digits, "_", "-" or "."); ` +
          `using "${name}". Set \`tool-name\` to choose it explicitly.`,
      );
    }
    return name;
  }

  /** Human-readable title for native agent UI; `undefined` to omit. */
  protected get toolTitle(): string | undefined {
    return undefined;
  }

  /** JSON Schema for the tool's args. Defaults to a no-argument tool. */
  protected toolInputSchema(): JSONSchema {
    return { type: 'object', properties: {} };
  }

  /** JSON Schema for the value {@link executeTool} returns; `undefined` to omit. */
  protected toolOutputSchema(): JSONSchema | undefined {
    return undefined;
  }

  /**
   * Spec annotations (`readOnlyHint`, `consequentialHint`, …). The base sets
   * `consequentialHint` from the `consequential` attribute; subclasses extend.
   */
  protected toolAnnotations(): WebMCPToolAnnotations | undefined {
    return this.consequential ? { consequentialHint: true } : undefined;
  }

  /**
   * Invoked when the agent calls the tool; returns the agent-facing result,
   * any JSON-serializable value (the host stringifies it). `signal` aborts if
   * the agent cancels the call.
   */
  protected abstract executeTool(
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): unknown | Promise<unknown>;

  /**
   * Property changes that alter the tool's *identity* (name/description/
   * schemas) and so require re-registration. State read live inside
   * {@link executeTool} does not belong here. Subclasses extend this with
   * their own naming inputs.
   */
  protected get toolReactiveProps(): readonly string[] {
    return ['expose', 'toolName', 'toolDescription', 'consequential'];
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.registerTool();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.disposeTool();
  }

  override updated(changed: Map<string, unknown>): void {
    if (this.toolReactiveProps.some((p) => changed.has(p))) {
      this.registerTool();
    }
  }

  /** The complete tool definition this element would register right now. */
  protected buildToolDefinition(): WebMCPToolDefinition {
    const definition: WebMCPToolDefinition = {
      name: this.resolvedToolName,
      description: this.toolDescription || this.defaultToolDescription,
      inputSchema: this.toolInputSchema(),
      execute: (input, { signal }) => this.executeTool(input, signal),
    };
    const title = this.toolTitle;
    if (title) definition.title = title;
    const outputSchema = this.toolOutputSchema();
    if (outputSchema) definition.outputSchema = outputSchema;
    const annotations = this.toolAnnotations();
    if (annotations) definition.annotations = annotations;
    return definition;
  }

  /**
   * Reconcile the registration with the element's current state: register
   * when `expose` is on and connected, re-register only if the tool's identity
   * changed, dispose otherwise. Subclasses call this when state that feeds the
   * schema changes (e.g. a select's option set).
   */
  protected registerTool(): void {
    if (!this.expose || !this.isConnected) {
      this.disposeTool();
      return;
    }
    const definition = this.buildToolDefinition();
    const signature = JSON.stringify([
      definition.name,
      definition.title,
      definition.description,
      definition.inputSchema,
      definition.outputSchema,
      definition.annotations,
    ]);
    if (this.toolDisposer && signature === this.registeredSignature) return;
    this.disposeTool();
    this.toolDisposer = exposeTool(definition);
    this.registeredSignature = signature;
  }

  private disposeTool(): void {
    this.toolDisposer?.();
    this.toolDisposer = undefined;
    this.registeredSignature = '';
  }
}
