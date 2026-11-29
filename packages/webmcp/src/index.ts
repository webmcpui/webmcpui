/**
 * The imperative WebMCP exposure layer.
 *
 * WebMCP is an imperative browser API: `document.modelContext.registerTool(...)`
 * (W3C Web Machine Learning CG draft, https://webmachinelearning.github.io/webmcp).
 * This module is a thin, dependency-free wrapper that keeps a page's tools
 * *additive and feature-detected*: when no host is present (the common case
 * today — the API ships behind origin trials in Chrome 149–162 and Edge 150+),
 * every call is a safe no-op, so a component must be a perfectly good control
 * with zero agent present.
 *
 * What it adds over calling the host directly:
 * - feature detection against the one spec'd surface, `document.modelContext`
 *   (`navigator.modelContext` was removed in Chrome 152 and is not consulted);
 * - tool-name sanitization to the spec's `[A-Za-z0-9_.-]{1,128}`;
 * - a synchronous disposer over the spec's `AbortSignal` unregistration;
 * - the `registerTool()` promise handled for you, with a dev-mode diagnostic
 *   naming the host's reason (`InvalidStateError`: duplicate or invalid name,
 *   empty description; `NotAllowedError`: permissions policy; …) instead of an
 *   unhandled rejection.
 *
 * The API is `[SecureContext]`, so it only exists on HTTPS pages (localhost
 * counts); on plain-HTTP origins detection is a no-op by design.
 *
 * Types come from the working group's own `webmcp-types` package.
 */

import type { WebMCP } from 'webmcp-types';

/** A JSON-Schema-ish description of a tool's parameters or result. */
export type JSONSchema = Record<string, unknown>;

/**
 * Spec tool annotations (`readOnlyHint`, `consequentialHint`,
 * `untrustedContentHint`, `debugging`). Re-exported from `webmcp-types`.
 */
export type WebMCPToolAnnotations = WebMCP.ToolAnnotations;

/** Options passed to a tool's `execute` by the host. */
export type WebMCPToolExecuteOptions = WebMCP.ToolExecuteCallbackOptions;

/**
 * Describes a WebMCP tool to register via {@link exposeTool}.
 *
 * Mirrors the spec's `ModelContextTool` dictionary one to one. `execute` may
 * return **any JSON-serializable value**; the host serializes it with
 * `JSON.stringify` and hands the agent the string. Describe its shape with
 * `outputSchema`. A rejected `execute` surfaces to the caller as a bare
 * `OperationError` (the message is not forwarded), so report outcomes the
 * agent should reason about — a validation failure, a disabled control — as
 * *values*, and reject only on genuine faults.
 */
export interface WebMCPToolDefinition<
  TInput extends object = Record<string, unknown>,
  TOutput = unknown,
> {
  /** Stable tool name: 1–128 ASCII alphanumerics, `_`, `-` or `.`; unique per document. */
  name: string;
  /** Human-readable, localizable title for native UI. */
  title?: string;
  /** Natural-language description the agent reads to decide when to call it. */
  description: string;
  /** JSON Schema for the tool's input object. */
  inputSchema?: JSONSchema;
  /** JSON Schema for the value `execute` returns. */
  outputSchema?: JSONSchema;
  /** Behavioural hints for the agent. */
  annotations?: WebMCPToolAnnotations;
  /** Invoked when the agent calls the tool. `options.signal` aborts when the call is cancelled. */
  execute: (
    input: TInput,
    options: WebMCPToolExecuteOptions,
  ) => TOutput | Promise<TOutput>;
}

/**
 * @deprecated WebMCP has no MCP-style content envelope: `execute` returns any
 * JSON-serializable value and the host stringifies it. Return a plain object
 * and describe it with `outputSchema` instead. Kept as a type alias for one
 * minor release; removed in 0.6.
 */
export interface WebMCPToolResultContent {
  type: 'text';
  text: string;
}

/** @deprecated See {@link WebMCPToolResultContent}. Removed in 0.6. */
export interface WebMCPToolResult {
  content: WebMCPToolResultContent[];
  isError?: boolean;
}

/** Registration options forwarded to the host. */
export interface ExposeToolOptions {
  /** Origins (beyond same-origin documents) allowed to discover and call this tool. */
  exposedTo?: string[];
}

/**
 * Disposer returned by {@link exposeTool}. Call it to unregister the tool; safe
 * to call more than once and when nothing was registered. `ready` resolves
 * `true` once the host has accepted the registration, `false` when there was
 * no host or the host rejected it (it never rejects).
 */
export interface ToolDisposer {
  (): void;
  readonly ready: Promise<boolean>;
}

/** The spec's tool-name constraint. */
const TOOL_NAME_PATTERN = /^[A-Za-z0-9_.-]{1,128}$/;

/** Whether `name` satisfies the spec's `[A-Za-z0-9_.-]{1,128}` constraint. */
export function isValidToolName(name: string): boolean {
  return TOOL_NAME_PATTERN.test(name);
}

/**
 * Coerce an arbitrary string into a valid WebMCP tool name: runs of disallowed
 * characters become `-`, leading/trailing separators are trimmed, the result
 * is capped at 128 characters, and an empty result becomes `tool`. Idempotent
 * for already-valid names.
 */
export function sanitizeToolName(name: string): string {
  const cleaned = name
    .replace(/[^A-Za-z0-9_.-]+/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '')
    .slice(0, 128)
    .replace(/[-_.]+$/, '');
  return cleaned || 'tool';
}

/** The page's `ModelContext`, or `undefined` when no WebMCP host is present. */
export function getModelContext(): WebMCP.ModelContext | undefined {
  if (typeof document === 'undefined') return undefined;
  const mc = document.modelContext;
  return mc && typeof mc.registerTool === 'function' ? mc : undefined;
}

/** True when a WebMCP host is present in this environment. */
export function isWebMCPAvailable(): boolean {
  return getModelContext() !== undefined;
}

// Warn only outside production builds. We read NODE_ENV off globalThis (no
// Node types in this browser package) — it's undefined in the browser, so the
// CDN bundle warns, while bundlers that define NODE_ENV silence it for
// production. Fail-open: anything but an explicit "production" warns.
//
// Exported so dependents' dev-warning sites (e.g. `@webmcpui/core`'s
// `internals.ts`) share one definition of "are we in dev". Effectively
// internal API — dependents should not re-export it to their own consumers.
export const isDevEnv: boolean =
  (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env
    ?.NODE_ENV !== 'production';

function warn(message: string): void {
  if (isDevEnv) console.warn(`[webmcpui] ${message}`);
}

const noopDisposer: ToolDisposer = Object.assign(() => {}, {
  ready: Promise.resolve(false),
});

/**
 * Register a tool with the page's WebMCP host. Returns a disposer that
 * unregisters it (via the `AbortSignal` the spec uses for unregistration). If
 * no host is present, this is a no-op and the returned disposer does nothing —
 * callers never need to branch.
 *
 * The name is sanitized to the spec's constraint (with a dev warning when it
 * had to change — set an explicit valid name to silence it). A registration
 * the host rejects is reported once as a dev warning naming the host's reason,
 * and `ready` resolves `false`.
 */
export function exposeTool<
  TInput extends object = Record<string, unknown>,
  TOutput = unknown,
>(
  definition: WebMCPToolDefinition<TInput, TOutput>,
  options: ExposeToolOptions = {},
): ToolDisposer {
  const mc = getModelContext();
  if (!mc) return noopDisposer;

  const name = sanitizeToolName(definition.name);
  if (name !== definition.name) {
    warn(
      `Tool name "${definition.name}" is not a valid WebMCP tool name ` +
        `(1–128 ASCII letters, digits, "_", "-" or "."); registering it as ` +
        `"${name}". Set an explicit valid name to silence this.`,
    );
  }

  const tool: WebMCP.ModelContextTool = {
    name,
    description: definition.description,
    inputSchema: definition.inputSchema ?? { type: 'object', properties: {} },
    execute: (input, execOptions) =>
      definition.execute(input as TInput, execOptions),
  };
  if (definition.title !== undefined) tool.title = definition.title;
  if (definition.outputSchema !== undefined)
    tool.outputSchema = definition.outputSchema;
  if (definition.annotations !== undefined)
    tool.annotations = definition.annotations;

  const controller = new AbortController();
  const registerOptions: WebMCP.ModelContextRegisterToolOptions = {
    signal: controller.signal,
  };
  if (options.exposedTo) registerOptions.exposedTo = options.exposedTo;

  let ready: Promise<boolean>;
  try {
    ready = Promise.resolve(mc.registerTool(tool, registerOptions)).then(
      () => true,
      (error: unknown) => {
        if (!controller.signal.aborted) {
          const reason =
            error instanceof Error ? `${error.name}: ${error.message}` : String(error);
          warn(
            `The WebMCP host rejected the tool "${name}" (${reason}). ` +
              `This control won't be agent-callable.`,
          );
        }
        return false;
      },
    );
  } catch (error) {
    // A host that throws synchronously is treated like a rejection.
    const reason =
      error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    warn(`The WebMCP host rejected the tool "${name}" (${reason}).`);
    ready = Promise.resolve(false);
  }

  const dispose = () => {
    if (controller.signal.aborted) return;
    try {
      controller.abort();
    } catch {
      // Host already torn down — disposal is best-effort.
    }
  };
  return Object.assign(dispose, { ready });
}

/**
 * Tell the host this document is still registering tools, so an agent that
 * snapshots `getTools()` early waits for `promise` to settle (spec:
 * `waitForToolsUntil`, Chrome 160+; the host applies its own timeout). A no-op
 * when there is no host or the host predates the method. Returns whether the
 * host accepted it.
 */
export function whenToolsReady(promise: Promise<unknown>): boolean {
  const mc = getModelContext();
  if (!mc || typeof mc.waitForToolsUntil !== 'function') return false;
  try {
    mc.waitForToolsUntil(promise);
    return true;
  } catch {
    // InvalidStateError (document not fully active) or NotAllowedError
    // (permissions policy): nothing useful to do but carry on.
    return false;
  }
}

export type { WebMCP };
