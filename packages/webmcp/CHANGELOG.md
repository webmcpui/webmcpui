# @webmcpui/webmcp

## 0.5.0

### Minor Changes

- 3f350ea: Form-level WebMCP tools.
  
  **`@webmcpui/webmcp/forms`** — a polyfill for Chrome's declarative form API on
  top of the imperative one. `exposeForm(form)` turns one `<form toolname
  tooldescription [toolautosubmit]>` into a single tool whose `inputSchema` is
  synthesized the way Chrome does it (one property per control `name`,
  `required[]`, `<select>`/radio → `enum` + `anyOf { const, title }`,
  descriptions from `toolparamdescription` → `<label>` → `aria-description`);
  calling it fills the controls and either focuses the submit button for the user
  or submits with `toolautosubmit`, reporting `{ ok, message, filled, ignored,
  invalid, submitted, autoSubmit }` against `formToolOutputSchema`.
  `observeDeclarativeForms()` keeps every annotated form in a document exposed.
  Both step aside when the browser implements the declarative API natively
  (`hasNativeDeclarativeForms()`). While a form tool runs the form carries
  `tool-form-active` (submit button `tool-submit-active`) and dispatches
  `wmcp-tool-call` / `wmcp-tool-result`. Also exported: `formInputSchema`,
  `formToolDefinition`, `runFormTool`.
  
  **`<wmcp-form>`** (core, plus `Form` in `@webmcpui/react` and `@webmcpui/vue`)
  — wrap any form to expose it as one tool: `name`, `label`, `auto-submit`
  (consequential), `expose`, `tool-name`, `tool-description`, reflected
  `agent-active`; reads Chrome's `toolname` / `tooldescription` /
  `toolautosubmit` from the inner form when present; re-registers when controls
  change. Tokens: `--form-agent-ring*`.
  
  **Control protocol** — every `<wmcp-*>` form control now exposes
  `toolParameterSchema()`, `applyToolParameter(value)` and `validationMessage`,
  the duck-typed protocol form-level tools use to fold a control into one schema.
  Any custom element can implement it to take part.
- 6fb6aff: Align with the current WebMCP spec (Nov 2026). Breaking, pre-1.0.
  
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
