# @webmcpui/webmcp

The imperative [WebMCP](https://webmcpui.com/docs/webmcp) exposure layer, on its
own — zero dependencies, Lit-free, ~2 kB. Register tools with a page's
`document.modelContext` host without taking a dependency on the
[`@webmcpui/core`](https://www.npmjs.com/package/@webmcpui/core) component
library (which builds on this package).

Everything is additive and feature-detected: WebMCP ships behind origin trials
today (Chrome 149–162, Edge 150+), so on pages with no agent host every call is
a safe no-op. The host surface is `document.modelContext`, on secure contexts
only; the earlier `navigator.modelContext` was removed in Chrome 152 and is not
consulted.

## Install

```bash
pnpm add @webmcpui/webmcp
```

## Use

```ts
import { exposeTool } from '@webmcpui/webmcp';

const dispose = exposeTool({
  name: 'book-appointment',
  title: 'Book appointment',
  description: 'Book the currently selected appointment slot.',
  inputSchema: {
    type: 'object',
    properties: { slot: { type: 'string', description: 'Slot id.' } },
    required: ['slot'],
  },
  outputSchema: {
    type: 'object',
    properties: { ok: { type: 'boolean' }, message: { type: 'string' } },
    required: ['ok', 'message'],
  },
  annotations: { consequentialHint: true },
  async execute(input, { signal }) {
    const slot = String(input.slot);
    const ok = await book(slot, { signal });
    // Any JSON-serializable value; the host stringifies it for the agent.
    // Report refusals as values — a rejected execute reaches the agent only
    // as a bare OperationError, with the message dropped.
    return ok
      ? { ok: true, message: `Booked ${slot}.` }
      : { ok: false, message: 'Slot taken.' };
  },
});

await dispose.ready; // true once the host accepted it, false if not (never rejects)

// Later — unregister the tool:
dispose();
```

## API

- **`exposeTool(definition, options?): ToolDisposer`** — registers a tool with
  the page's WebMCP host; a no-op returning a no-op disposer when none is
  present. Sanitizes the name to the spec's `[A-Za-z0-9_.-]{1,128}`, handles
  `registerTool()`'s promise (a host rejection becomes a dev warning naming the
  `DOMException`), and unregisters through the spec's `AbortSignal`. `options.exposedTo`
  lists cross-origin callers. The disposer carries `ready: Promise<boolean>`.
- **`isWebMCPAvailable(): boolean`** / **`getModelContext()`** — whether a host
  exists, and the `ModelContext` itself.
- **`whenToolsReady(promise): boolean`** — spec `waitForToolsUntil()`: tell an
  agent that snapshots tools on load to wait for your registrations.
- **`sanitizeToolName(name)`** / **`isValidToolName(name)`**.
- **Types** — `WebMCPToolDefinition`, `WebMCPToolAnnotations`, `JSONSchema`,
  `ToolDisposer`, `ExposeToolOptions`, and the spec namespace `WebMCP` from
  [`webmcp-types`](https://github.com/webmachinelearning/webmcp-types).

Pair it with [`@w3c/webmcp-polyfill`](https://github.com/w3c-oss/webmcp-polyfill)
to run tools on browsers without a native host.

Part of [webmcpui](https://webmcpui.com). MIT licensed.
