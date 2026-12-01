<script setup lang="ts">
import { installFakeAgent, type FakeAgent, type RegisteredTool } from '@webmcpui/core/testing';
// Type-only: the core entry defines custom elements at module scope, which
// would crash the server render. `exposeTool` is imported lazily in onMounted.
import type { ToolDisposer, WebMCPToolDefinition } from '@webmcpui/core';

// The inspector is a workbench over the page's real `document.modelContext`:
// it lists the tools this document has registered (spec `getTools()`), lets
// you call one with arguments the way an agent would (spec `executeTool()`),
// and shows exactly what the host handed back — the raw string, or the
// exception, verbatim. On a browser without WebMCP the W3C polyfill stands in
// and the badge says so; on Chrome or Edge with the origin trial you are
// looking at the browser's own host.
//
// It also registers a few probe tools so the answers to the open questions
// about the real host can be observed rather than assumed: what reaches the
// caller when a tool returns `ok: false`, throws an Error, throws a
// DOMException, or is cancelled mid-flight.

type Outcome = 'ok' | 'rejected' | 'aborted';

interface CallRecord {
  id: number;
  tool: string;
  input: unknown;
  at: string;
  ms: number;
  outcome: Outcome;
  raw?: string; // exactly what executeTool() resolved with
  parsed?: unknown; // JSON.parse(raw) when it parses
  error?: {
    name: string;
    message: string;
    kind: string; // constructor name
    isDOMException: boolean;
    code?: number;
    asString: string; // String(err)
  };
}

interface SchemaProp {
  type?: string | string[];
  enum?: unknown[];
  description?: string;
  format?: string;
  minimum?: number;
  maximum?: number;
}
interface ObjectSchema {
  type?: string;
  properties?: Record<string, SchemaProp>;
  required?: string[];
}

const PROBE_PREFIX = 'inspector-';

const ready = ref(false);
const host = ref<'native' | 'polyfill' | null>(null);
const ua = ref('');
const tools = ref<RegisteredTool[]>([]);
const selectedName = ref<string | null>(null);
const args = ref<Record<string, unknown>>({});
const argsJson = ref('{}');
const jsonMode = ref(false);
const jsonError = ref('');
const running = ref(false);
const calls = ref<CallRecord[]>([]);
const events = ref<{ at: string; text: string }[]>([]);
const copied = ref(false);

let agent: FakeAgent | undefined;
let disposers: ToolDisposer[] = [];
let controller: AbortController | undefined;
let nextId = 1;

const selected = computed(() => tools.value.find((t) => t.name === selectedName.value) ?? null);
const selectedSchema = computed<ObjectSchema>(() => (selected.value?.inputSchema ?? {}) as ObjectSchema);
const selectedProps = computed(() => Object.entries(selectedSchema.value.properties ?? {}));
const probeTools = computed(() => tools.value.filter((t) => t.name.startsWith(PROBE_PREFIX)));
const pageTools = computed(() => tools.value.filter((t) => !t.name.startsWith(PROBE_PREFIX)));

const stamp = () => new Date().toLocaleTimeString(undefined, { hour12: false });
const pretty = (v: unknown) => JSON.stringify(v, null, 2);
const isRequired = (name: string) => selectedSchema.value.required?.includes(name) ?? false;
const typeOf = (p: SchemaProp) => (Array.isArray(p.type) ? p.type[0] : p.type) ?? (p.enum ? 'string' : 'string');

function annotationChips(t: RegisteredTool): string[] {
  const a = t.annotations ?? {};
  const out: string[] = [];
  if (a.readOnlyHint) out.push('read-only');
  if (a.consequentialHint) out.push('consequential');
  if (a.untrustedContentHint) out.push('untrusted content');
  if (a.debugging) out.push('debugging');
  return out;
}

function sourceLabel(t: RegisteredTool): string {
  if (t.source === null || t.source === undefined) return 'source: none';
  try {
    return t.source === window ? 'this document' : 'another window';
  } catch {
    return 'another window';
  }
}

/** Starting arguments for a tool: required strings empty, enums first value, booleans false. */
function defaultArgs(schema: ObjectSchema): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, p] of Object.entries(schema.properties ?? {})) {
    if (!schema.required?.includes(name)) continue;
    const t = typeOf(p);
    if (p.enum?.length) out[name] = p.enum[0];
    else if (t === 'number' || t === 'integer') out[name] = p.minimum ?? 0;
    else if (t === 'boolean') out[name] = false;
    else out[name] = '';
  }
  return out;
}

function select(name: string) {
  selectedName.value = name;
  const t = tools.value.find((x) => x.name === name);
  args.value = defaultArgs((t?.inputSchema ?? {}) as ObjectSchema);
  argsJson.value = pretty(args.value);
  jsonMode.value = false;
  jsonError.value = '';
}

function setArg(name: string, p: SchemaProp, raw: string | boolean) {
  const t = typeOf(p);
  if (t === 'boolean') args.value[name] = Boolean(raw);
  else if (t === 'number' || t === 'integer') args.value[name] = raw === '' ? undefined : Number(raw);
  else args.value[name] = raw;
  // Drop undefined so the input object matches what an agent would send.
  for (const k of Object.keys(args.value)) if (args.value[k] === undefined) delete args.value[k];
  argsJson.value = pretty(args.value);
}

function toggleJson() {
  if (jsonMode.value) {
    try {
      args.value = JSON.parse(argsJson.value || '{}');
      jsonError.value = '';
      jsonMode.value = false;
    } catch (e) {
      jsonError.value = String((e as Error).message);
    }
  } else {
    argsJson.value = pretty(args.value);
    jsonMode.value = true;
  }
}

async function refresh(reason: string) {
  if (!agent) return;
  tools.value = await agent.tools();
  events.value.unshift({ at: stamp(), text: `${reason} — ${tools.value.length} tool${tools.value.length === 1 ? '' : 's'}` });
  if (events.value.length > 30) events.value.length = 30;
  if (selectedName.value && !tools.value.some((t) => t.name === selectedName.value)) selectedName.value = null;
}

async function execute() {
  if (!agent || !selected.value || running.value) return;
  let input: unknown = args.value;
  if (jsonMode.value) {
    try {
      input = JSON.parse(argsJson.value || '{}');
      jsonError.value = '';
    } catch (e) {
      jsonError.value = String((e as Error).message);
      return;
    }
  }
  running.value = true;
  controller = new AbortController();
  const record: CallRecord = { id: nextId++, tool: selected.value.name, input, at: stamp(), ms: 0, outcome: 'ok' };
  const t0 = performance.now();
  try {
    // The spec call, verbatim: the host serializes whatever the tool returned.
    const raw = await agent.modelContext.executeTool(selected.value, input as object, { signal: controller.signal });
    record.raw = raw;
    try {
      record.parsed = JSON.parse(raw);
    } catch {
      /* not JSON: shown raw */
    }
  } catch (err) {
    const e = err as Error & { code?: number };
    record.outcome = controller.signal.aborted ? 'aborted' : 'rejected';
    record.error = {
      name: e?.name ?? 'unknown',
      message: e?.message ?? '',
      kind: e?.constructor?.name ?? typeof err,
      isDOMException: typeof DOMException !== 'undefined' && err instanceof DOMException,
      code: typeof e?.code === 'number' ? e.code : undefined,
      asString: String(err),
    };
  } finally {
    record.ms = Math.round(performance.now() - t0);
    calls.value.unshift(record);
    if (calls.value.length > 50) calls.value.length = 50;
    running.value = false;
    controller = undefined;
  }
}

function abort() {
  controller?.abort(new DOMException('Cancelled from the inspector', 'AbortError'));
}

/** A Markdown report of the host and every call so far — paste it into an issue or a chat. */
async function copyReport() {
  const lines = [
    `# WebMCP inspector report`,
    ``,
    `- Host: ${host.value === 'native' ? 'native document.modelContext' : 'W3C polyfill'}`,
    `- User agent: ${ua.value}`,
    `- Page: ${location.href}`,
    `- Tools (${tools.value.length}): ${tools.value.map((t) => t.name).join(', ')}`,
    ``,
    `## Calls (newest first)`,
    ``,
  ];
  for (const c of calls.value) {
    lines.push(`### ${c.tool} — ${c.outcome} in ${c.ms} ms`);
    lines.push('```json', pretty(c.input), '```');
    if (c.outcome === 'ok') lines.push(`Raw result string:`, '```', c.raw ?? '', '```');
    else lines.push(`Rejected with ${c.error?.kind} name=${c.error?.name} code=${c.error?.code ?? '-'}`, `message: ${JSON.stringify(c.error?.message)}`, `String(err): ${JSON.stringify(c.error?.asString)}`);
    lines.push('');
  }
  await navigator.clipboard.writeText(lines.join('\n'));
  copied.value = true;
  setTimeout(() => (copied.value = false), 1500);
}

const probes: WebMCPToolDefinition[] = [
  {
    name: `${PROBE_PREFIX}echo`,
    title: 'Echo',
    description: 'Returns its input. Use it to see the raw string the host hands back for a plain-object result.',
    inputSchema: {
      type: 'object',
      properties: {
        message: { type: 'string', description: 'Any text' },
        count: { type: 'integer', minimum: 1, maximum: 5, description: 'How many times to repeat it' },
        loud: { type: 'boolean', description: 'Upper-case the message' },
        mode: { type: 'string', enum: ['plain', 'fancy'], description: 'An enum, to show how enums render' },
      },
      required: ['message'],
    },
    annotations: { readOnlyHint: true },
    execute: (raw) => {
      const input = raw as { message: string; count?: number; loud?: boolean; mode?: string };
      const text = input.loud ? input.message.toUpperCase() : input.message;
      return { ok: true, message: Array(input.count ?? 1).fill(text).join(' '), mode: input.mode ?? 'plain', echoed: input };
    },
  },
  {
    name: `${PROBE_PREFIX}soft-fail`,
    title: 'Soft failure',
    description: 'Runs fine but reports a problem in its result (ok: false). This is how webmcpui elements refuse.',
    inputSchema: { type: 'object', properties: {} },
    outputSchema: { type: 'object', properties: { ok: { type: 'boolean' }, message: { type: 'string' } } },
    annotations: { readOnlyHint: true },
    execute: () => ({ ok: false, message: 'Soft failure: the tool ran and explained the problem in its result. Every word of this reaches the caller.' }),
  },
  {
    name: `${PROBE_PREFIX}hard-fail`,
    title: 'Hard failure (Error)',
    description: 'Throws a plain Error. Shows what the host turns a rejection into, and whether the message survives.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    execute: () => {
      throw new Error('Hard failure: this text is the thrown Error message. If you can read it here, the host preserved it.');
    },
  },
  {
    name: `${PROBE_PREFIX}dom-fail`,
    title: 'Hard failure (DOMException)',
    description: 'Throws a DOMException named NotSupportedError. Shows whether the host keeps the name, the message, or neither.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    execute: () => {
      throw new DOMException('DOMException failure: this text is the thrown message; the name was NotSupportedError.', 'NotSupportedError');
    },
  },
  {
    name: `${PROBE_PREFIX}slow`,
    title: 'Slow (3 s, cancellable)',
    description: 'Resolves after three seconds unless cancelled. Press Cancel while it runs to see what an aborted call looks like.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    execute: (_input: object, { signal }: { signal?: AbortSignal }) =>
      new Promise((resolve, reject) => {
        const t = setTimeout(() => resolve({ ok: true, message: 'Slow tool finished after 3 s.' }), 3000);
        signal?.addEventListener('abort', () => {
          clearTimeout(t);
          reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
        });
      }),
  },
];

onMounted(async () => {
  ua.value = navigator.userAgent;
  agent = installFakeAgent();
  host.value = agent.polyfilled ? 'polyfill' : 'native';
  agent.modelContext.addEventListener('toolchange', () => void refresh('toolchange event'));
  const { exposeTool } = await import('@webmcpui/core');
  disposers = probes.map((p) => exposeTool(p));
  await Promise.all(disposers.map((d) => d.ready));
  ready.value = true;
  await nextTick();
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  await refresh('initial getTools()');
  const first = tools.value.find((t) => t.name === `${PROBE_PREFIX}echo`) ?? tools.value[0];
  if (first) select(first.name);
});

onBeforeUnmount(() => {
  controller?.abort();
  for (const d of disposers) d();
});
</script>

<template>
  <div class="space-y-8">
    <!-- Host -->
    <div class="rounded-card border border-border bg-card p-5">
      <div class="flex flex-wrap items-center gap-3">
        <span
          class="flex items-center gap-2 rounded-full border border-border px-3 py-1 font-mono text-xs"
          :class="host === 'native' ? 'border-green-500/50 text-green-600 dark:text-green-400' : 'text-brand'"
        >
          <span class="h-2 w-2 rounded-full" :class="host === 'native' ? 'bg-green-500' : 'bg-brand'" />
          {{ host === 'native' ? 'native document.modelContext' : host === 'polyfill' ? 'W3C polyfill' : 'detecting…' }}
        </span>
        <span class="font-mono text-xs text-muted-foreground">{{ tools.length }} tools · {{ calls.length }} calls</span>
        <button
          type="button"
          class="bouncy ml-auto rounded-full border border-border px-3 py-1 text-xs text-muted-foreground hover:text-foreground"
          @click="copyReport"
        >
          {{ copied ? 'Copied' : 'Copy report' }}
        </button>
      </div>
      <p class="mt-3 text-sm text-muted-foreground">
        <template v-if="host === 'native'">
          This browser implements WebMCP. Everything below is the browser's own host: the tool list is its
          <code class="font-mono text-foreground">getTools()</code>, each call is its
          <code class="font-mono text-foreground">executeTool()</code>, and the results and errors are shown exactly as it returned them.
        </template>
        <template v-else-if="host === 'polyfill'">
          No native WebMCP here, so the <a class="text-brand hover:underline" href="https://github.com/webmachinelearning/webmcp-polyfill" target="_blank" rel="noreferrer">W3C polyfill</a>
          is standing in with the same API. Open this page in Chrome or Edge with the WebMCP origin trial to see the real host.
        </template>
      </p>
      <p class="mt-2 break-all font-mono text-[0.7rem] text-muted-foreground">{{ ua }}</p>
    </div>

    <div class="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <!-- Tools -->
      <div class="min-w-0 space-y-6">
        <section>
          <h2 class="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Probe tools</h2>
          <ul class="space-y-2">
            <li v-for="t in probeTools" :key="t.name">
              <button type="button" class="bouncy w-full rounded-lg border p-3 text-left hover:border-brand/60" :class="t.name === selectedName ? 'border-brand bg-brand-soft/40' : 'border-border bg-card'" @click="select(t.name)">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-mono text-xs font-semibold text-brand">{{ t.name }}</span>
                  <span v-for="c in annotationChips(t)" :key="c" class="rounded-full bg-surface-2 px-2 py-0.5 text-[0.65rem] text-muted-foreground">{{ c }}</span>
                </div>
                <p class="mt-1 text-xs text-muted-foreground">{{ t.description }}</p>
              </button>
            </li>
          </ul>
        </section>

        <section>
          <h2 class="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Elements on this page</h2>
          <div class="mb-3 grid gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-[1fr_auto] sm:items-end">
            <wmcp-input v-if="ready" name="note" label="Note" placeholder="Type, then fill it from the call panel" expose />
            <wmcp-button v-if="ready" name="ping" expose>Ping</wmcp-button>
          </div>
          <ul class="space-y-2">
            <li v-for="t in pageTools" :key="t.name">
              <button type="button" class="bouncy w-full rounded-lg border p-3 text-left hover:border-brand/60" :class="t.name === selectedName ? 'border-brand bg-brand-soft/40' : 'border-border bg-card'" @click="select(t.name)">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-mono text-xs font-semibold text-brand">{{ t.name }}</span>
                  <span v-if="t.title" class="text-xs text-foreground">{{ t.title }}</span>
                  <span v-for="c in annotationChips(t)" :key="c" class="rounded-full bg-surface-2 px-2 py-0.5 text-[0.65rem] text-muted-foreground">{{ c }}</span>
                </div>
                <p class="mt-1 text-xs text-muted-foreground">{{ t.description }}</p>
              </button>
            </li>
            <li v-if="ready && !pageTools.length" class="text-xs text-muted-foreground">No element tools yet.</li>
          </ul>
        </section>

        <section>
          <h2 class="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Host events</h2>
          <ul class="space-y-1 font-mono text-[0.7rem] text-muted-foreground">
            <li v-for="(e, i) in events" :key="i">{{ e.at }} · {{ e.text }}</li>
          </ul>
        </section>
      </div>

      <!-- Call panel -->
      <div class="min-w-0 space-y-6">
        <section class="rounded-card border border-border bg-card p-5">
          <template v-if="selected">
            <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 class="font-mono text-sm font-semibold text-brand">{{ selected.name }}</h2>
              <span v-if="selected.title" class="text-sm text-foreground">{{ selected.title }}</span>
              <span class="font-mono text-[0.7rem] text-muted-foreground">origin {{ selected.origin || '—' }} · {{ sourceLabel(selected) }}</span>
            </div>
            <p class="mt-1 text-sm text-muted-foreground">{{ selected.description }}</p>

            <div class="mt-4 flex items-center justify-between">
              <h3 class="text-xs font-medium uppercase tracking-wide text-muted-foreground">Input</h3>
              <button type="button" class="text-xs text-muted-foreground hover:text-foreground" @click="toggleJson">
                {{ jsonMode ? 'Use form' : 'Edit as JSON' }}
              </button>
            </div>

            <div v-if="jsonMode" class="mt-2">
              <textarea v-model="argsJson" rows="6" spellcheck="false" class="w-full rounded-lg border border-border bg-surface-2/60 p-3 font-mono text-xs text-foreground outline-none focus:border-brand/60" />
              <p v-if="jsonError" class="mt-1 text-xs text-red-500">{{ jsonError }}</p>
            </div>
            <div v-else-if="selectedProps.length" class="mt-2 space-y-3">
              <label v-for="[name, p] in selectedProps" :key="name" class="block">
                <span class="flex items-baseline gap-2 text-xs">
                  <span class="font-mono font-medium text-foreground">{{ name }}<span v-if="isRequired(name)" class="text-brand">*</span></span>
                  <span class="text-muted-foreground">{{ typeOf(p) }}{{ p.format ? ` · ${p.format}` : '' }}</span>
                </span>
                <span v-if="p.description" class="block text-[0.7rem] text-muted-foreground">{{ p.description }}</span>
                <select v-if="p.enum" class="mt-1 w-full rounded-lg border border-border bg-surface-2/60 px-3 py-2 text-sm text-foreground" :value="args[name] ?? ''" @change="setArg(name, p, ($event.target as HTMLSelectElement).value)">
                  <option v-if="!isRequired(name)" value="">(omit)</option>
                  <option v-for="opt in p.enum" :key="String(opt)" :value="String(opt)">{{ opt }}</option>
                </select>
                <input v-else-if="typeOf(p) === 'boolean'" type="checkbox" class="mt-1 h-4 w-4 accent-brand" :checked="Boolean(args[name])" @change="setArg(name, p, ($event.target as HTMLInputElement).checked)" />
                <input v-else-if="typeOf(p) === 'number' || typeOf(p) === 'integer'" type="number" :min="p.minimum" :max="p.maximum" class="mt-1 w-full rounded-lg border border-border bg-surface-2/60 px-3 py-2 text-sm text-foreground" :value="args[name] ?? ''" @input="setArg(name, p, ($event.target as HTMLInputElement).value)" />
                <input v-else type="text" class="mt-1 w-full rounded-lg border border-border bg-surface-2/60 px-3 py-2 text-sm text-foreground" :value="args[name] ?? ''" @input="setArg(name, p, ($event.target as HTMLInputElement).value)" />
              </label>
            </div>
            <p v-else class="mt-2 text-xs text-muted-foreground">This tool takes no input.</p>

            <div class="mt-4 flex items-center gap-2">
              <button type="button" class="bouncy rounded-full bg-brand px-5 py-2 text-sm font-medium text-brand-foreground hover:brightness-105 disabled:opacity-50" :disabled="running" @click="execute">
                {{ running ? 'Running…' : 'Execute' }}
              </button>
              <button v-if="running" type="button" class="bouncy rounded-full border border-border px-4 py-2 text-sm text-foreground hover:bg-surface-2" @click="abort">Cancel</button>
            </div>

            <details class="mt-4">
              <summary class="cursor-pointer text-xs text-muted-foreground hover:text-foreground">Schemas and annotations as the host reports them</summary>
              <pre class="mt-2 overflow-x-auto rounded-lg bg-surface-2 p-3 font-mono text-[0.7rem] text-foreground/80">{{ pretty({ inputSchema: selected.inputSchema, outputSchema: selected.outputSchema, annotations: selected.annotations }) }}</pre>
            </details>
          </template>
          <p v-else class="text-sm text-muted-foreground">Pick a tool on the left.</p>
        </section>

        <section>
          <h2 class="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Results, newest first</h2>
          <ol id="results" class="space-y-3">
            <li v-for="c in calls" :key="c.id" data-call class="rounded-lg border p-4" :class="c.outcome === 'ok' ? 'border-border bg-card' : c.outcome === 'aborted' ? 'border-brand/50 bg-brand-soft/30' : 'border-red-500/40 bg-red-500/5'">
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span class="font-mono font-semibold text-brand">{{ c.tool }}</span>
                <span class="rounded-full px-2 py-0.5 font-medium" :class="c.outcome === 'ok' ? 'bg-green-500/15 text-green-600 dark:text-green-400' : c.outcome === 'aborted' ? 'bg-brand-soft text-brand' : 'bg-red-500/15 text-red-500'">{{ c.outcome }}</span>
                <span class="font-mono text-muted-foreground">{{ c.at }} · {{ c.ms }} ms</span>
              </div>
              <p class="mt-2 text-[0.7rem] text-muted-foreground">input</p>
              <pre class="overflow-x-auto rounded bg-surface-2 p-2 font-mono text-[0.7rem] text-foreground/80">{{ pretty(c.input) }}</pre>
              <template v-if="c.outcome === 'ok'">
                <p class="mt-2 text-[0.7rem] text-muted-foreground">raw string from executeTool()</p>
                <pre class="overflow-x-auto whitespace-pre-wrap break-all rounded bg-surface-2 p-2 font-mono text-[0.7rem] text-foreground/80">{{ c.raw }}</pre>
                <template v-if="c.parsed !== undefined">
                  <p class="mt-2 text-[0.7rem] text-muted-foreground">parsed</p>
                  <pre class="overflow-x-auto rounded bg-surface-2 p-2 font-mono text-[0.7rem] text-foreground/80">{{ pretty(c.parsed) }}</pre>
                </template>
              </template>
              <template v-else>
                <p class="mt-2 text-[0.7rem] text-muted-foreground">the promise rejected with</p>
                <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 font-mono text-[0.7rem]">
                  <dt class="text-muted-foreground">kind</dt><dd class="text-foreground/80">{{ c.error?.kind }}{{ c.error?.isDOMException ? ' (DOMException)' : '' }}</dd>
                  <dt class="text-muted-foreground">name</dt><dd class="text-foreground/80">{{ c.error?.name }}</dd>
                  <dt v-if="c.error?.code !== undefined" class="text-muted-foreground">code</dt><dd v-if="c.error?.code !== undefined" class="text-foreground/80">{{ c.error?.code }}</dd>
                  <dt class="text-muted-foreground">message</dt><dd class="break-words text-foreground/80">{{ c.error?.message ? `“${c.error.message}”` : '(empty)' }}</dd>
                  <dt class="text-muted-foreground">String(err)</dt><dd class="break-words text-foreground/80">{{ c.error?.asString }}</dd>
                </dl>
              </template>
            </li>
            <li v-if="!calls.length" class="text-xs text-muted-foreground">No calls yet. Execute a probe tool, then compare the soft and hard failures.</li>
          </ol>
        </section>
      </div>
    </div>
  </div>
</template>
