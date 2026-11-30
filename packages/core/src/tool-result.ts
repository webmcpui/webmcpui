/**
 * The shape every webmcpui tool returns to the agent.
 *
 * WebMCP has no result envelope of its own: `execute` returns any
 * JSON-serializable value, the host stringifies it, and `outputSchema` tells
 * the agent what to expect. A *rejected* `execute` reaches the caller only as
 * a bare `OperationError` — the message is dropped — so anything the agent
 * should reason about (a validation failure, a disabled control, a form that
 * did not submit) is returned as a value with `ok: false`, never thrown.
 *
 * Every result carries `ok` and one human-readable `message`; elements add
 * structured detail (`value`, `selected`, `submitted`, …) and describe it in
 * their `outputSchema` via {@link toolResultSchema}.
 */

import type { JSONSchema } from '@webmcpui/webmcp';

/** A webmcpui tool result: `ok`, a sentence, and element-specific detail. */
export interface WmcpToolResult {
  /** Whether the requested effect happened. */
  ok: boolean;
  /** One human-readable sentence saying what happened, or what didn't and why. */
  message: string;
  /** When `ok` is false: the reason, short enough for an agent to act on. */
  error?: string;
  /** Element-specific detail, declared in the tool's `outputSchema`. */
  [detail: string]: unknown;
}

/** A successful result. */
export function toolOk(
  message: string,
  detail: Record<string, unknown> = {},
): WmcpToolResult {
  return { ok: true, message, ...detail };
}

/**
 * A result for an effect that did not happen. `error` defaults to `message`;
 * pass a shorter reason when the message is long.
 */
export function toolFailed(
  message: string,
  detail: Record<string, unknown> & { error?: string } = {},
): WmcpToolResult {
  const { error, ...rest } = detail;
  return { ok: false, message, error: error ?? message, ...rest };
}

/**
 * JSON Schema for a {@link WmcpToolResult}, with the element's extra detail
 * properties merged in. `ok` and `message` are always required.
 */
export function toolResultSchema(
  detail: Record<string, unknown> = {},
  required: string[] = [],
): JSONSchema {
  return {
    type: 'object',
    properties: {
      ok: {
        type: 'boolean',
        description: 'Whether the requested effect happened.',
      },
      message: {
        type: 'string',
        description: 'What happened, or what did not and why.',
      },
      error: {
        type: 'string',
        description: 'Present when ok is false: the reason.',
      },
      ...detail,
    },
    required: ['ok', 'message', ...required],
  };
}
