# @webmcpui/core

## 0.5.1

### Patch Changes

- b13e053: `<wmcp-card>`, `<wmcp-alert>`, `<wmcp-badge>` and `<wmcp-spinner>` now draw their padding, border and background on an inner `part="base"` element instead of the host. A page-level CSS reset (Tailwind v4's preflight zeroes padding and border on `*`) can no longer strip them. All custom properties are unchanged. If you styled the host's padding, border or background directly, use the custom properties or `::part(base)` instead.
  
  `<wmcp-badge variant="outline">` now has a transparent fill. It was inheriting the primary background, which made its text unreadable.

## 0.5.0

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

### Patch Changes

- 6b6c2c6: `<wmcp-select>` draws its own chevron (`part="chevron"`, `--select-chevron`,
  `--select-chevron-active`, `--select-chevron-size`) in place of the OS arrow,
  pads the text so it never runs under it, and shows the placeholder option in
  the muted placeholder colour.
  
  `<wmcp-date-picker>` keeps its value on one line (ellipsis instead of wrapping)
  in narrow fields.
- 8a4bfe0: `<wmcp-select>` and `<wmcp-radio-group>` leave disabled options out of their
  tool's `enum`, so a disabled `"Choose…"` placeholder no longer publishes `""`
  as an allowed value to agents.
- Updated dependencies [3f350ea]
- Updated dependencies [6fb6aff]
  - @webmcpui/webmcp@0.5.0

## 0.4.0

### Minor Changes

- Tool results now always tell the agent the truth, and the library survives partial-DOM test environments.
  - **Truthful button tool results.** `<wmcp-button type="submit">` reports "submitted the form" only when the form's `submit` event actually dispatched. A submit button outside any form, or one whose form fails constraint validation, returns `isError: true` with a message saying exactly what didn't happen (the click itself still fires for light-DOM handlers). Reset likewise reports an error when there is no form. Previously the tool claimed a submit unconditionally.
  - **Graceful degradation without ElementInternals.** Components no longer hard-crash in jsdom (`setFormValue` missing) or happy-dom (`attachInternals` missing): they construct, render, validate, and expose their WebMCP tools, with native `<form>` participation disabled behind a single dev-mode console warning linking to the testing docs. Real browsers are unaffected.
  - **`installFakeAgent()` stubs the canonical surface.** The fake WebMCP host now installs on `document.modelContext` (what the library prefers) as well as `navigator.modelContext` (the deprecated fallback) — the same host object on both, so tools register exactly once. A new `surface: 'document' | 'navigator' | 'both'` option narrows it, and `restore()` puts back each surface's prior state. Zero-argument calls are unchanged.

## 0.3.1

### Patch Changes

- docs: refresh package READMEs after v0.3.0
  - **core**: element list now includes the W1 elements (switch, badge, separator, tooltip, alert, progress, avatar) and points React/Vue users at `@webmcpui/react` / `@webmcpui/vue`.
  - **react**: drop the stale "Remix" SSR reference (Remix v2 merged into React Router v7; Remix 3 dropped React) — replaced with React Router.
  - **react/vue**: this is their first release published via CI, so they now carry npm provenance.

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
