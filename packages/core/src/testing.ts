/**
 * A WebMCP host for tests, demos, and the inspector — built on the W3C
 * polyfill, so what you exercise here is the spec'd API, not a stand-in.
 *
 * `installFakeAgent()` installs `@w3c/webmcp-polyfill` on `document` (a no-op
 * when the browser already has a native `document.modelContext`, which the
 * polyfill never overrides) and returns a handle that drives it the way an
 * agent would: `getTools()` snapshots, `executeTool()` calls, JSON results.
 * On a browser with a real host (Chrome/Edge origin trial), the same handle
 * drives the native host — the demos and tests need no separate code path.
 *
 * The host is page-level and persistent, exactly like the real thing: tools
 * live as long as the element that registered them is connected, and there is
 * nothing to "restore". Isolation between tests comes from disconnecting
 * elements (or calling the disposer `exposeTool` returned), not from tearing
 * the host down.
 */

import { installWebMCP } from '@w3c/webmcp-polyfill';
import type { WebMCP } from '@webmcpui/webmcp';

/**
 * A tool as the host reports it: the spec's `Tool` snapshot (`name`, `title`,
 * `description`, `inputSchema`, `outputSchema`, `annotations`, `origin`,
 * `source`). It identifies one registration — re-registering under the same
 * name yields a new snapshot.
 */
export type RegisteredTool = WebMCP.Tool;

/** Options for {@link FakeAgent.call}. */
export interface FakeAgentCallOptions {
  /** Abort the call, as an agent cancelling would. */
  signal?: AbortSignal;
}

/** Handle to the page's WebMCP host returned by {@link installFakeAgent}. */
export interface FakeAgent {
  /** The underlying `document.modelContext`. */
  readonly modelContext: WebMCP.ModelContext;
  /** Whether the host is the polyfill (`true`) or the browser's own (`false`). */
  readonly polyfilled: boolean;
  /** Snapshot of the tools currently exposed to this document (spec `getTools()`). */
  tools(): Promise<RegisteredTool[]>;
  /** Look up a tool by name. */
  get(name: string): Promise<RegisteredTool | undefined>;
  /**
   * Invoke a tool the way an agent would: look it up by name, call the host's
   * `executeTool()`, and parse the JSON string the host returns. Throws if no
   * tool has that name; rejects with the host's `DOMException` if the tool
   * fails.
   */
  call<TResult = unknown>(
    name: string,
    args?: object,
    options?: FakeAgentCallOptions,
  ): Promise<TResult>;
}

/**
 * Install the WebMCP polyfill (if the browser has no native host) and return
 * a handle for inspecting and invoking the tools components register.
 *
 * Install it *before* the elements connect — they register their tool in
 * `connectedCallback`, so the host must already be present. Calling it again
 * returns a handle to the same host. Requires a secure context (HTTPS or
 * localhost), like WebMCP itself.
 */
export function installFakeAgent(): FakeAgent {
  if (typeof document === 'undefined') {
    throw new Error('installFakeAgent() needs a document.');
  }
  const hadNative = 'modelContext' in document && !!document.modelContext;
  // WebMCP (and so the polyfill) exists only in secure contexts. Real browsers
  // always define `isSecureContext`; jsdom and happy-dom leave it undefined,
  // which would make the polyfill refuse to install. Treat "undefined" as the
  // partial-DOM test environment it is and declare it secure — a real `false`
  // (an http:// page) is left alone and surfaces the error below.
  const g = globalThis as { isSecureContext?: boolean };
  if (typeof g.isSecureContext === 'undefined') g.isSecureContext = true;
  installWebMCP();
  const modelContext = document.modelContext;
  if (!modelContext) {
    throw new Error(
      'WebMCP needs a secure context: serve the page over https:// or from localhost.',
    );
  }

  const tools = () => modelContext.getTools();
  const get = async (name: string) =>
    (await tools()).find((t) => t.name === name);

  return {
    modelContext,
    polyfilled: !hadNative,
    tools,
    get,
    async call<TResult = unknown>(
      name: string,
      args: object = {},
      options: FakeAgentCallOptions = {},
    ): Promise<TResult> {
      const tool = await get(name);
      if (!tool) {
        throw new Error(`No WebMCP tool registered named "${name}"`);
      }
      const raw = await modelContext.executeTool(tool, args, options);
      return JSON.parse(raw) as TResult;
    },
  };
}
