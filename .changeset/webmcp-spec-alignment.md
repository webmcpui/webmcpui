---
"@webmcpui/core": minor
"@webmcpui/webmcp": minor
---

Align with the current WebMCP spec (Nov 2026). Breaking, pre-1.0.

**Host surface.** `document.modelContext` is the only entry point; the
`navigator.modelContext` fallback (removed in Chrome 152) is gone. Host types
come from the working group's `webmcp-types`.

**Registration.** `registerTool()`'s promise is handled: a host rejection
(duplicate or invalid name, empty description, permissions policy) becomes a
dev warning naming the `DOMException`, and the disposer `exposeTool` returns
carries a `ready` promise. Unregistration is AbortSignal-only. Tool names are
sanitized to the spec's `[A-Za-z0-9_.-]{1,128}` (`sanitizeToolName`,
`isValidToolName`). `exposeTool` accepts `title`, `outputSchema`,
`annotations` and `exposedTo`; `execute` receives the host's `AbortSignal`.
`whenToolsReady()` wraps `waitForToolsUntil()`, and `defineComponents()` calls
it so late-upgrading elements aren't missed by an agent that snapshots tools on
load.

**Results.** Tools return plain objects (`{ ok, message, ...detail }`) declared
in `outputSchema` instead of the MCP-style `{ content, isError }` envelope,
which WebMCP stringifies and gives no meaning to. Refusals the agent should
reason about are `ok: false` values, never throws. `toolOk`, `toolFailed`,
`toolResultSchema` and `WmcpToolResult` are exported; `WebMCPToolResult` stays
as a deprecated alias until 0.6.

**Tool identity.** Default names are kebab-case (`fill-email`, `open-booking`,
`read-notifications`), matching Chrome's reference examples; submit and reset
buttons are named by outcome (`submit-book`, `reset-clear`) with matching
descriptions. Tools carry a `title` (the label), `consequentialHint` on submit
buttons and on any element with the new `consequential` attribute, and
`readOnlyHint` on the toast reader. A mount registers exactly once; unchanged
identities no longer churn the host.

**Testing.** `installFakeAgent()` is a thin handle over `@w3c/webmcp-polyfill`
(a no-op on a native host, so the same code drives the Chrome/Edge origin
trial): `tools()` and `get()` return spec `Tool` snapshots, `call()` goes
through `executeTool()` and parses the JSON result, `modelContext` exposes the
host for `toolchange`/`toolactivated`/`toolcancel`. The `surface` option and
`restore()` are removed.

**Fixes.** `type="number"` inputs validate the number, so `z.number()` schemas
work; `label` changes re-register form-control tools.
