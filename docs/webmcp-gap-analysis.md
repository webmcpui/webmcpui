# WebMCP standards gap analysis — November 2026

A review of the codebase against the WebMCP spec and Chrome/Edge implementation
as they stand on 2026-11-29, with the goal of making webmcpui *the* reference
UI library for WebMCP. The standard has moved a lot since our exposure layer was
written (mid-2026, Chrome 149–150 era); several things we build on no longer
exist, and several things we don't use yet are now the way agents expect tools
to look.

Sources are primary: the spec (`index.bs`, CG-DRAFT), the explainers and
`implementation-status.md` in `webmachinelearning/webmcp`, Chrome's WebMCP docs
and their **updates** changelog (published 2026-11-26), Chrome Status entry
5117755740913664, Edge's origin-trial page, `webmcp-types`, and
`@w3c/webmcp-polyfill`.

- Spec: https://webmachinelearning.github.io/webmcp
- Repo: https://github.com/webmachinelearning/webmcp
- Chrome changelog: https://developer.chrome.com/docs/ai/webmcp/updates
- Chrome best practices: https://developer.chrome.com/docs/ai/webmcp/best-practices
- Chrome Status: https://chromestatus.com/feature/5117755740913664

---

## TL;DR

**Nothing is on fire, because feature detection keeps us a safe no-op.** But on
a real Chrome 160+ host our tools register fine and then behave in ways the spec
no longer expects. Four things are wrong today, not merely stale:

1. **`navigator.modelContext` is gone** (deprecated 150, removed 152). Our
   fallback and the fake agent's `'navigator'` surface are dead code.
2. **`unregisterTool()` is gone** (148) and **`registerTool()` returns a Promise
   that rejects** (151). We ignore the promise, so a rejected registration is an
   unhandled rejection in the console and a silently non-callable control.
3. **Our result envelope is invisible to the host.** `execute` may return any
   JSON value; the host `JSON.stringify`s it. Our MCP-style
   `{ content: [{type:'text'}], isError }` is just a string to the agent, and
   `isError: true` carries **no** error semantics — the spec signals failure by
   `execute` *rejecting*. The "truthful tool result" contract we shipped in 0.4.0
   is therefore only truthful to our own fake agent.
4. **Tool names can be invalid.** The spec allows only `[A-Za-z0-9_.-]`, 1–128
   code points. We derive names from the `name` attribute verbatim
   (`fill_${name}`), so `name="user[email]"` or `name="first name"` throws
   `InvalidStateError` on a real host.

And the two biggest *positioning* gaps:

5. **No form-level tool.** Chrome's declarative API (still shipping in the OT)
   turns a whole `<form>` into one tool with one schema. We emit one tool per
   field, which Chrome's best practices flag as a context-budget concern and
   which is not how agents are being trained to drive web forms. A
   `<wmcp-form expose>` that aggregates its controls into a single tool is the
   single highest-leverage feature we can add.
6. **The fake agent no longer models the real host.** It is our main developer
   tool and the thing powering every demo on the site, but it has no
   `getTools`/`executeTool`, no events, no Promise, no AbortSignal, and returns
   `{unregister}` handles. Developers who test against it learn the wrong API.

Everything below is sequenced into a **0.5.0** (breaking, pre-1.0 is the time)
plus a docs refresh that can ship immediately.

---

## 1. What changed in the standard (relevant subset)

| Area | Then (what we coded against) | Now | Since |
| --- | --- | --- | --- |
| Entry point | `navigator.modelContext`, then `document.modelContext` | **`document.modelContext` only**; `[SecureContext, SameObject]` | removed from navigator in Chrome 152 |
| Unregister | `unregisterTool(name)` or `{unregister()}` handle | **Only** `AbortSignal` passed in `registerTool(tool, { signal })` | Chrome 148 / spec PR #147 |
| `registerTool` return | `void` | **`Promise<undefined>`**; rejects `InvalidStateError` (dup/invalid name, empty description, inactive doc), `NotAllowedError` (permissions policy), `SecurityError`, `TypeError` (schema not JSON-serializable) | Chrome 151 |
| `provideContext` / `clearContext` | existed | **removed** | Chrome 147 |
| `execute` signature | `(input)` | **`(inputObject, { signal })`**; `signal` always passed | Chrome 153 |
| `execute` return | MCP content blocks (by convention) | **any JSON-serializable value**, serialized to a string; errors = rejection → `OperationError` | — |
| Tool dictionary | `name, description, inputSchema, execute` | + **`title`** (USVString, for native UI), **`outputSchema`**, **`annotations`** `{ readOnlyHint, untrustedContentHint, consequentialHint, debugging }` | title/annotations 149–156; `outputSchema` Chrome 159 (Nov 2) |
| Name constraints | unspecified | **1–128 code points, `[A-Za-z0-9_.-]`**, unique per `ModelContext`; description non-empty (whitespace-only now rejected) | spec + Chromium CL Nov 26 |
| Host query API | none | **`getTools()`** → `Tool` snapshots (name, title, description, inputSchema, outputSchema, annotations, `source: WindowProxy?`, `origin`); **`executeTool(tool, inputObject?, {signal})`** → `Promise<DOMString>` | `Tool` interface Chrome 160 (Nov 19) |
| Events | none | `toolchange`, `toolactivated` (fires *after* `execute` is invoked), `toolcancel` — on **`document.modelContext`** (an `EventTarget`) | Chrome 156; moved off `window` |
| Readiness | none | **`waitForToolsUntil(promise)`** marks the document "tools not ready" until the promise settles (Chrome timeout 10 s) | Chrome 160 / spec PR #373 (Nov 24) |
| Scope | per page (unspecified) | **per `Document`**; tools die on navigation; cross-document flows via *continuations* (explainer only); cross-origin iframes need `allow="tools"` + two-sided `exposedTo` / `fromOrigins` opt-in | Nov 2026 |
| Declarative forms | "being standardized" | **Removed from the spec** (PR #338, Oct 8) → "future exploration" explainer; **Chrome still ships it** in the OT (`toolname`, `tooldescription`, `toolparamdescription`, `toolautosubmit`, `SubmitEvent.agentInvoked`, `respondWith()`, `:tool-form-active`) | Oct 2026 |
| Human-in-the-loop | open issue #165 | still open; `requestUserInput()` proposed, "required, needs whiteboarding" (Nov 3). Not in spec or Chrome | — |
| Origin trial | Chrome 149–156 | **Chrome 149–162** (extended), desktop + Android + WebView; Edge OT from 150, expires 2027-03-29. No Intent to Ship yet | Nov 25 |
| Consumers | "Gemini in Chrome first" | Gemini in Chrome does **not** consume page tools on stable (issue #388 closed Nov 19). Listed: Brave Leo (default since 1.102.2), ChatGPT Desktop, Meta Ray-Ban Display | Nov 2026 |
| Official tooling | none | **`webmcp-types`** (npm, W3C CG), **`@w3c/webmcp-polyfill`** 0.2.0 (W3C Open Source Program pilot; imperative API only, never overrides native) | Nov 2026 |

Unverified: shadow-DOM behaviour is not mentioned anywhere in the spec or
explainers. Our elements register from inside custom elements today and that
works on Chrome, but there is no normative text to lean on.

Observed on Chrome 158 (1 Dec 2026, origin trial, webmcpui.com/inspector),
beyond the rejection behaviour recorded under decision 1 in §4:

- `toolchange` fires once per `registerTool()` call, not coalesced (five
  registrations in one task produced five events). Same as the polyfill;
  this is the open coalescing question, issue #374.
- `Tool.source` is `null` for tools registered by the same document, where
  the spec says the registering window and the polyfill returns `window`.
  Either not yet implemented in 158 or withheld from page scripts.
- `getTools()`, `executeTool()`, `inputSchema`, `annotations` and the
  JSON-string result all behave as the spec and the polyfill describe.

---

## 2. Gap analysis

Severity key: **P0** wrong on a real host today · **P1** spec alignment we are
leaving on the table · **P2** differentiators for "go-to library" positioning ·
**P3** docs/messaging drift.

### P0 — wrong on a real host

**0.1 Drop the `navigator.modelContext` fallback**
`packages/webmcp/src/index.ts:60-72`, `packages/core/src/testing.ts` (the whole
`surface` option), `apps/web/content/docs/{webmcp,testing}.md`, all three READMEs.
The fallback never fires on any shipping browser. Remove it; detect with
`isSecureContext && 'modelContext' in document`. In `installFakeAgent`,
deprecate `surface` (accept and ignore with a dev warning, or remove outright
since we are pre-1.0). Delete the `'navigator'` and `'both'` test blocks in
`testing.test.ts`.

**0.2 Handle the `registerTool` Promise and its rejections**
`packages/webmcp/src/index.ts:130`. Today `const handle = mc.registerTool(...)`
discards a Promise. On rejection the browser logs an unhandled rejection and the
control is simply not callable. Fix: `await`/`.catch` it; in dev, `console.warn`
with the DOMException `name` and `message` (the host now tells us *why*:
duplicate name, invalid name, empty description, permissions policy). The
hand-rolled duplicate-name `Set` becomes a pre-flight nicety at most; the host
is the source of truth. Also wrap the call itself in `try/catch` (foundation
audit P0 #7, still open). Keep `exposeTool`'s synchronous disposer return (good
ergonomics) but attach a `ready: Promise<void>` so callers who care can await
registration.

**0.3 Remove the legacy disposal paths**
`packages/webmcp/src/index.ts:120-150`. `handle.unregister()` and
`mc.unregisterTool(name)` target hosts that no longer exist. AbortSignal is the
only mechanism; keep just that. The fake host must honour the signal (see 2.1).

**0.4 Sanitize and validate generated tool names**
`packages/core/src/elements/form-control.ts:270` (`fill_${name}`),
`action.ts:45`, `toast.ts:225`, and `packages/webmcp/src/index.ts` (validate
anything passed to `exposeTool`). Map anything outside `[A-Za-z0-9_.-]` to `_`,
collapse runs, truncate to 128, and dev-warn when a name was rewritten so the
author can set `tool-name`. Form `name`s like `address[street]`, `first name`
and non-ASCII are common in the wild and will all throw today. Add tests.

**0.5 Rethink the result envelope so errors are errors**
`packages/webmcp/src/index.ts:20-30` (`WebMCPToolResult`), every `executeTool`
in `packages/core/src/elements/*.ts`, `testing.ts`, `useDemoAgent.ts`, and the
"Tool results" sections of the element docs.

The host serializes whatever `execute` returns with `JSON.stringify` and hands
the agent a string. A rejection becomes `OperationError` for the caller. So:

- `isError: true` is not an error signal to anyone but our fake agent. An agent
  reading `{"content":[…],"isError":true}` as text may or may not notice.
- Wrapping a sentence in `content[0].text` adds a layer of JSON the agent has
  to see through, for nothing — the spec is not MCP's wire format.

Recommendation: return **plain structured objects** and declare an
**`outputSchema`** for them, e.g. a fill tool returns
`{ ok: true, field: "Email", value: "ada@example.com" }` and a failed fill
returns `{ ok: false, field: "Email", value: "x", error: "Enter a valid email" }`.
Keep *refused* actions (disabled button, unknown menu item, form did not
submit) as `ok: false` results rather than rejections: they are legitimate
outcomes the agent should reason about, and a rejection loses the structured
detail. Reserve rejection for genuine faults (host torn down, element gone).
Make this one decision in `WmcpExposable` so every element inherits it.

This is a breaking change to `WebMCPToolResult`, `FakeAgent.call()`'s return
type, every element test, and the agent-drive integration test. Pre-1.0 is the
time. Keep `WebMCPToolResult` exported as a deprecated alias for one minor.

**0.6 Double registration on mount (still open)**
`packages/core/src/elements/exposable.ts:64-82`. `connectedCallback` registers,
then the first `updated()` sees `expose` in `changed` and registers again:
register → abort → register on every mount. Harmless-ish before; now each cycle
is two `registerTool` promises, two `toolchange` events to every listening
document, and a race between the abort and an in-flight registration. Register
from `firstUpdated` (or gate `updated` on `!changed.has('expose') || this.hasUpdated`)
so a mount is exactly one registration. Add `label` to form-control's
`toolReactiveProps` while there (`form-control.ts:278`, audit #27).

### P1 — spec features we should be using

**1.1 Forward `{ signal }` into `executeTool`**
`exposable.ts:84-92`, `form-control.ts` (`setValueFromAgent` → async schema
validation), `button.ts`. Chrome 153+ always passes an `AbortSignal`; a
`toolcancel` means the agent gave up. At minimum, pass it through so a slow
Standard Schema validator can be abandoned and so blocks built on `exposeTool`
can honour cancellation. Dispatch nothing on abort; just stop.

**1.2 Populate `title`, `outputSchema`, `annotations`**
`packages/webmcp/src/index.ts:105-110` (`descriptor`), `exposable.ts`.
- `title` ← the control's `label` (the spec intends it for native UI and
  recommends it be localized; our `label` already is). Falls back to `name`.
- `outputSchema` ← the result shape from 0.5, per element family.
- `annotations`: `readOnlyHint: true` for `read_notifications`;
  `consequentialHint: true` for `<wmcp-button type="submit">`; everything else
  explicit `false`. Expose an override surface — a `consequential` boolean
  attribute on actions, and an `annotations` property on `exposeTool` — so a
  "Delete account" button can be marked. Let `expose` accept
  `tool-annotations` as a JSON attribute for no-build users.

**1.3 Call `waitForToolsUntil()` from `defineComponents()`**
`packages/core/src/register.ts`, `cdn.ts`. An agent snapshotting `getTools()`
on load can beat custom-element upgrade, especially with the deferred CDN
bundle. Spec-blessed fix: when `document.modelContext?.waitForToolsUntil`
exists, pass it a promise that resolves after all our tags are defined and the
next animation frame (so `connectedCallback`s have run). Guard the sync throws
(`InvalidStateError`/`NotAllowedError`). This is cheap and makes "tools appear
late" a non-issue for every webmcpui page.

**1.4 Pass through `exposedTo`**
`packages/webmcp/src/index.ts` `exposeTool(def, { exposedTo })`. Embedders of
webmcpui controls inside cross-origin iframes need it plus `allow="tools"` on
the frame. A pass-through option and one docs paragraph is all this takes.

**1.5 Adopt `webmcp-types` instead of `ModelContextLike`**
`packages/webmcp/src/index.ts:49-56`. The CG publishes official types
(`webmcp-types` on npm, 0.2.1 as of Nov 28). Depend on them (types-only) for
the host surface; keep our own `WebMCPToolDefinition` as the thing *we* accept.
Being visibly on the official types is part of being the reference library.

**1.6 Fix the number-input schema/value mismatch (audit P0 #3, still open)**
`packages/core/src/elements/input.ts:51-63`. Schema says `type: 'number'`, we
store `String(next)` and validate the string, so a `z.number()` schema rejects
every agent value. With Chrome's "validate strictly in code" guidance this is
exactly the kind of tool that looks right and fails. Coerce to number for
validation when `type="number"`, or advertise `string` honestly.

### P2 — positioning: what makes this *the* WebMCP UI library

**2.1 Rebuild the fake agent on `@w3c/webmcp-polyfill`**
`packages/core/src/testing.ts`. Today it returns `{unregister}`, ignores the
signal, never rejects, has no `getTools`/`executeTool`/events, and `call()`
returns our object instead of the host's string. Everyone who learns WebMCP
through our demos learns a 2026-Q2 API.

Target shape: an `EventTarget` with `registerTool` (Promise; rejects on
duplicate/invalid name and empty description exactly like Chrome; honours
`signal`), `getTools()` returning spec-shaped `Tool` snapshots, `executeTool()`
that calls `execute(input, { signal })`, `JSON.stringify`s the result, and
fires `toolactivated`/`toolcancel`/`toolchange`. `agent.call(name, args)` stays
as sugar on top and returns the **parsed** result so tests stay readable.
Decision (see §4): wrap `@w3c/webmcp-polyfill` rather than maintain our own
stub. `installFakeAgent()` becomes a thin inspection layer over it (`tools`,
`get`, `call`, `restore`), and where the polyfill's behaviour diverges from
Chrome we file issues and patches upstream instead of forking. "Our test host
*is* the W3C polyfill" is then simply true.

**2.2 Ship a form-level tool in two layers: `exposeForm()` then `<wmcp-form>`**
Decision (see §4): the lower layer is a Lit-free `exposeForm(form)` in
`@webmcpui/webmcp` that reads the **same attributes Chrome's declarative API
reads** (`toolname`, `tooldescription`, `toolparamdescription`,
`toolautosubmit`), synthesizes the schema from control `name`s, labels and
`required` the way Chrome does, and steps aside when the browser has native
declarative support. It works on any `<form>` on any site, which makes it the
declarative-API polyfill the W3C polyfill explicitly does not provide. The
upper layer, `<wmcp-form>` (new element plus `register.ts`, `index.ts`,
`append-global-dts.mjs`, tokens, wrappers, docs per the PR template), is the
component sugar on top. This is the big one.

Chrome's declarative API and its best practices both model *a form* as *one
tool*: one `inputSchema` whose properties are the fields, `required` from the
`required` attributes, enums from `<select>`, parameter descriptions from
labels. Our per-control tools are great primitives, but a 12-field checkout is
13 tools and 13 round trips, and Chrome explicitly warns about tool count vs
context budget.

`<wmcp-form>` (or an `expose` attribute on a plain `<form>` we upgrade) should:
- aggregate the `toolInputSchema()` of every exposed descendant control into one
  object schema keyed by `name` (controls already produce the right per-field
  schema, including enums);
- execute by applying each value through the existing `applyAgentValue`
  pipeline (so validation and `input`/`change` events still fire), then either
  focus the submit button (default, mirroring Chrome's no-`toolautosubmit`
  behaviour) or submit when `auto-submit` is set;
- return a structured result listing per-field validation outcomes and whether
  submission happened (this is the 0.4.0 "truthful submit" contract, promoted);
- set `consequentialHint` when `auto-submit` is on;
- let individual controls still opt into their own tools (`expose` on a field
  inside an exposed form keeps both; a `form-only` mode suppresses the children).

Also interoperate with the native declarative API where Chrome has it: if the
parent `<form>` carries `toolname`, don't register a competing tool; read
`SubmitEvent.agentInvoked` to drive the agent-active styling in 2.3.

**2.3 Make agent activity visible: `agent-active` state + events**
`exposable.ts`, every element's styles, tokens. Chrome gives declarative forms
`:tool-form-active` / `:tool-submit-active`. We can give every element a
reflected `agent-active` attribute for the duration of `executeTool` (and
`toolactivated` → until the tool settles), a `--*-agent-ring` token so the UI
can show "an agent is doing this", and a composed `wmcp-tool-call` DOM event
(`detail: { name, input }`) before and `wmcp-tool-result` after, so apps can
log, animate, or veto. This is the human-in-the-loop story the spec still lacks
a primitive for (issue #165), delivered at the component layer. It is also the
differentiator no plain-form approach can offer.

**2.4 Outcome-oriented default names for consequential actions**
`button.ts:225-240`. Chrome's guidance: name tools by outcome, not UI mechanics,
and distinguish execution from initiation (`create-event` vs
`start-event-creation`). `click_book` is mechanics. Keep `click-` for plain
buttons, but default `type="submit"` to `submit-<form name | name>` and
`type="reset"` to `reset-<…>`, and update the generated descriptions to say
what happens ("Submit the booking form") rather than "Click the Book button".
Decision (see §4): default names switch to **kebab-case** in 0.5.0 to match
Chrome's reference examples; the separator lives in one constant.

**2.5 Add `@webmcpui/webmcp` conveniences people will reach for**
`packages/webmcp/src/index.ts`. Small, Lit-free helpers that make the package
the obvious import on any WebMCP page, not just ours:
- `onToolCall(cb)` / `onToolChange(cb)` wrappers over the `document.modelContext`
  events with the same no-op-when-absent contract;
- `whenToolsReady(promise)` wrapping `waitForToolsUntil` with the guards from 1.3;
- `listTools()` wrapping `getTools()`;
- a `defineTool()` helper that validates name/description/schema **before**
  calling the host and returns typed `execute` from the inline schema (the
  `webmcp-types` trick), so authors get an actionable error instead of a
  DOMException.

**2.6 Document and support continuations**
Docs only for now. Chrome implements the continuation explainer
(`options.invocation.requestToken()` / `modelContext.resumeTool()`), which is
how a multi-page checkout stays one tool call across a navigation. Not in the
spec IDL yet, so don't build on it, but a page explaining the per-document
lifecycle (tools die on navigation; `Tool.source` becomes `null`) and the
continuation pattern will be one of the few places on the web that covers it.

**2.7 A real-host "WebMCP Inspector" demo**
`apps/web`. The site demos run on the fake agent. Add a page that, on a
browser with the OT token or `chrome://flags/#enable-webmcp-testing`, uses
`getTools()` and `executeTool()` against the **real** `document.modelContext`,
with the fake host as a fallback. Register for the origin trial for
webmcpui.com (token via `<meta http-equiv="origin-trial">`; OT runs Chrome
149–162). "Try it in your browser right now" is the whole pitch.

### P3 — docs and messaging drift (ship now, no code needed)

All of these say something that was true in June and is false now.

- **Spec status** in `README.md` (root), `packages/core/README.md:85-89`,
  `packages/webmcp/README.md`, `apps/web/content/docs/webmcp.md:68`:
  "Chrome 149+ origin trial, `navigator` deprecated in 150" → "OT Chrome 149–162
  and Edge 150+ (to March 2027); `document.modelContext` only, `navigator`
  removed in 152; Prepare-to-Ship, no Intent to Ship yet."
- **"Gemini in Chrome as the first consumer"** (`webmcp.md:68`) → not on stable;
  list Brave Leo, ChatGPT Desktop, and the Meta display per
  `implementation-status.md`, and say Gemini integration is in dev trials.
- **"A declarative companion is also being standardized"** (`webmcp.md:64`,
  `ROADMAP.md` "Standards tracking") → removed from the spec Oct 8, retained
  as an explainer; Chrome still ships it in the OT. Our imperative choice is
  now the *only* standards-track path, which is a stronger story; say so.
- **"Human in the loop"** section is still accurate (issue #165 open) but should
  mention `consequentialHint` as the one spec-level signal that exists, and
  point at 2.3 once it lands.
- **`testing.md`** describes `surface: 'navigator' | 'both'` and the
  `{content, isError}` return shape; both change with 0.1 and 0.5.
- **`exposeTool` doc comment** (`packages/webmcp/src/index.ts:1-15`) and the
  `useDemoAgent.ts:25` comment ("restores `navigator.modelContext`").
- **Feature-detection advice**: recommend `isSecureContext && 'modelContext' in document`.
- **Permissions policy**: add a line that `tools` is a Permissions Policy
  feature (default `'self'`) and cross-origin iframes need `allow="tools"`.
- **`llms.txt` / `gen-llms.mjs`**: regenerate after the docs change; agents read
  that file to learn how to use us, so stale spec claims there hurt twice.

---

## 3. Suggested sequence

1. **Docs refresh (P3)** — one PR, today. Nothing in it depends on code.
2. **0.5.0 "spec-current" release (P0 + P1.1–1.3, 1.5, 1.6 + P2.1)** — one
   coherent breaking changeset: `document.modelContext` only, Promise-aware
   registration with dev diagnostics, name sanitization, new result shape with
   `outputSchema`, `title`/`annotations`, `waitForToolsUntil`, signal
   forwarding, spec-faithful fake host, single registration per mount. Add a
   dedicated `packages/webmcp` test suite while touching all of it (audit P3:
   the exposure core has no direct tests).
3. **0.6.0 `<wmcp-form expose>` + agent-active state (P2.2, 2.3, 2.4)** — the
   positioning release. Lead the launch with it.
4. **Site: real-host inspector + OT registration (P2.7), continuation docs (2.6)**.
5. **`@webmcpui/webmcp` helpers (2.5)** as demand shows which ones people want.

## 4. Decisions — recommended through the project's decision lens

**How we decide, for this and every future call:** view each option through
"match the official WebMCP standard, embrace the community". Prefer what the
spec and the reference implementations do over what is familiar from adjacent
ecosystems; prefer building on and contributing to the working group's own
artifacts (spec, `webmcp-types`, `@w3c/webmcp-polyfill`) over forking or
inventing; use spec vocabulary verbatim. The lens is recorded in
[`open-decisions.md`](./open-decisions.md) so it outlives this document.

Applied to the five open decisions, three recommendations hold and two change.

1. **Result shape: plain objects plus `outputSchema`. Holds, and gets stronger.**
   The spec and Chrome's docs return plain values and describe them with
   `outputSchema`. The MCP envelope is another project's wire format, and the
   W3C polyfill does not use it either. Refinement: the spec signals failure by
   *rejecting*, which surfaces to the caller as `OperationError`. Validation
   outcomes stay as `{ ok: false, error }` results, because the agent needs the
   message; hard refusals (a disabled button, an unknown menu item) reject.
   **Verified on a real host (1 Dec 2026, Chrome 158 with the origin trial,
   via webmcpui.com/inspector):** Chrome does *not* forward the message. A
   tool that throws an `Error` and one that throws a `DOMException` named
   `NotSupportedError` both reach the caller as a `DOMException` named
   `OperationError`, `code 0`, message `Tool execution failed.` — the thrown
   name and text are discarded. A result of `{ ok: false, message }` arrives
   with every word intact. Same behaviour as the W3C polyfill. The decision
   holds: refuse in the result, never by throwing.

2. **Fake host: wrap `@w3c/webmcp-polyfill`. Changes from "spike it" to "do it".**
   It is a W3C Open Source Program pilot, never overrides a native host, and
   already models `registerTool`, `getTools`, `executeTool`, the events and
   `AbortSignal`. `installFakeAgent` becomes a thin inspection layer on top.
   Where its behaviour diverges from Chrome we file issues and patches upstream
   rather than fork. That gives webmcpui a visible contributor footprint in the
   working group's own repos.

3. **Form tool: two layers, with the lower one a declarative-API polyfill. Changes.**
   Chrome's declarative API still ships through the origin trial and the W3C
   polyfill explicitly leaves it uncovered; that gap is ours to fill. A Lit-free
   `exposeForm(form)` in `@webmcpui/webmcp` reads the attributes Chrome reads
   (`toolname`, `tooldescription`, `toolparamdescription`, `toolautosubmit`),
   synthesizes the schema the way Chrome does, and steps aside when native
   support exists. It works on any `<form>` on any site. `<wmcp-form>` is the
   component sugar on top. Two cautions: the attribute vocabulary left the spec
   in October, so ship this from a separate entry point
   (`@webmcpui/webmcp/forms`); and `SubmitEvent.agentInvoked` plus
   `respondWith()` cannot be polyfilled, so the docs must say which parts are
   native-only. Customized built-ins (`<form is="wmcp-form">`) are out: Safari
   never shipped them.

4. **Naming: switch to kebab-case in 0.5.0. Changes.** The spec has no
   preference, but Chrome's reference examples use `create-event` and
   `start-event-creation`, and every tutorial will copy them. 0.5.0 is already
   breaking, so the switch is free now and expensive later. One constant.

5. **Origin trial: register for both Chrome and Edge.** Needs the project
   owner's Google and Microsoft accounts. Once the tokens are in the site
   (`<meta http-equiv="origin-trial">`), the inspector demo (2.7) runs against
   the real API and we can close the open question in decision 1.

**Three community moves beyond the five decisions**

- **Depend on `webmcp-types`** for the host surface instead of our hand-rolled
  `ModelContextLike` (also P1.5).
- **File the issues only we would notice.** Shadow-DOM registration is
  unspecified; `toolchange` coalescing (issue #374) directly affects our
  re-registration pattern. Raising them puts webmcpui in the working group's
  conversation.
- **Use spec vocabulary verbatim in our attributes.** A `consequential`
  attribute that maps to `consequentialHint`; nothing invented beyond the four
  annotation fields.
