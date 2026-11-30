---
"@webmcpui/core": minor
"@webmcpui/webmcp": minor
"@webmcpui/react": minor
"@webmcpui/vue": minor
"@webmcpui/tokens": minor
---

Form-level WebMCP tools.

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
