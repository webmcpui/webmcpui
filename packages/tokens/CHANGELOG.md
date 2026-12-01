# @webmcpui/tokens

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

### Patch Changes

- 6b6c2c6: `<wmcp-select>` draws its own chevron (`part="chevron"`, `--select-chevron`,
  `--select-chevron-active`, `--select-chevron-size`) in place of the OS arrow,
  pads the text so it never runs under it, and shows the placeholder option in
  the muted placeholder colour.
  
  `<wmcp-date-picker>` keeps its value on one line (ellipsis instead of wrapping)
  in narrow fields.

## 0.3.0

### Minor Changes

- 0.3.0 — framework packages + first breadth wave.

  New in core (all additive): `<wmcp-switch>` (boolean form control), and the
  presentational `<wmcp-badge>`, `<wmcp-separator>`, `<wmcp-alert>`,
  `<wmcp-progress>`, `<wmcp-avatar>`, plus `<wmcp-tooltip>` (a hover preset of
  `<wmcp-popover>`). Matching `--switch-*` / `--badge-*` / `--separator-*` /
  `--alert-*` / `--progress-*` / `--avatar-*` token sets.

  Debuting alongside: **`@webmcpui/react`** and **`@webmcpui/vue`** — idiomatic,
  typed wrappers over the core custom elements (props, refs / v-model, on\*/@event),
  shadcn/Tailwind-aligned via the tokens, with an unstyled mode.

## 0.2.1

### Patch Changes

- docs: update package READMEs for 0.2.0.

  The core README still described only the Phase 1 form primitives (and referenced
  the deprecated `navigator.modelContext`); rewrite it to cover both families —
  form controls and the six interaction primitives — and the canonical
  `document.modelContext` exposure. Add a README to `@webmcpui/tokens`, which
  previously shipped without one.

## 0.2.0

### Minor Changes

- Phase 2 — interaction primitives.

  Add six agent-operable interaction elements. Where the form controls expose a
  _value_ an agent can set, these expose an _action_ an agent can trigger (or, for
  toast, a _reading_ an agent can perceive):
  - **`<wmcp-button>`** — a click an agent can trigger; `type="submit"`/`"reset"`
    drive the surrounding form across the shadow boundary.
  - **`<wmcp-dialog>`** — a modal whose action is _open_; closing/confirming stays
    a deliberate human step.
  - **`<wmcp-menu>`** — a menu button whose action is parameterized (the agent
    picks _which_ item, as an `enum`).
  - **`<wmcp-tabs>`** — a tab set holding a persistent `active` selection the
    agent can switch.
  - **`<wmcp-popover>`** — a non-modal anchored panel (with a `trigger="hover"`
    tooltip mode) whose action is _open_.
  - **`<wmcp-toast>`** — notifications the page throws and an agent can _read_ via
    `read_notifications` (the machine-readable twin of its `aria-live` region).

  The WebMCP exposure plumbing is unified into a shared `WmcpExposable` base
  (extended by both `WmcpFormControl` and the new `WmcpAction`). Tokens add
  dark-adaptive `--button-*`, `--dialog-*`, `--menu-*`, `--tabs-*`, `--popover-*`,
  and `--toast-*` custom-property sets. All additive and backward-compatible.
