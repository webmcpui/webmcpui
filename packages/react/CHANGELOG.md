# @webmcpui/react

## 0.4.0

### Minor Changes

- d85a155: New `<wmcp-date-picker>`: a form-associated date field with a calendar
  popover built on the W3C APG date-picker pattern (roving-tabindex grid,
  arrow/Home/End/PageUp/PageDown keys, live month heading, Enter/Space select,
  light dismiss). The value is always an ISO date. Availability rules — `min`,
  `max`, `disabled-dates`, `disabled-days` — are enforced for people and for
  agents alike, and published in the tool's schema description so an agent can
  plan around them; a disallowed date is refused with the reason. Localized
  month and weekday names via `Intl`, `locale` and `first-day` attributes.
  `DatePicker` wrappers for React and Vue; `--date-picker-*` tokens.
  
  `WmcpFormControl` gains a `constraintError()` hook, checked after `required`
  and before the Standard Schema, for element-specific validity rules.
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

## 0.3.1

### Patch Changes

- docs: refresh package READMEs after v0.3.0
  - **core**: element list now includes the W1 elements (switch, badge, separator, tooltip, alert, progress, avatar) and points React/Vue users at `@webmcpui/react` / `@webmcpui/vue`.
  - **react**: drop the stale "Remix" SSR reference (Remix v2 merged into React Router v7; Remix 3 dropped React) — replaced with React Router.
  - **react/vue**: this is their first release published via CI, so they now carry npm provenance.
