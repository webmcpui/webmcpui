<script setup lang="ts">
import { installFakeAgent, type FakeAgent } from '@webmcpui/core/testing';
import type { FormToolResult, WmcpDatePicker } from '@webmcpui/core';

// The hero demo is a complete agent loop against a real page, on the real
// WebMCP API (`document.modelContext`): discover the page's tools, plan a call
// against the schema the page published, make the call, read the result, and
// stop at the consent line so the person confirms. The only stand-in is the
// language understanding — a few regexes instead of a model — and the panel
// says so. Everything the agent "sees" is exactly what Chrome's agent sees.
//
// The right-hand panel is a chat: the person's messages, the agent's replies,
// and inside each reply an activity card that shows the loop step by step.

type Phase = 'discover' | 'plan' | 'act' | 'handoff' | 'confirm';
type StepState = 'todo' | 'active' | 'done' | 'warn';

interface Step {
  id: Phase;
  title: string;
  what: string; // what this phase means, in one line
  detail: string; // what happened this run
  state: StepState;
}

type Message =
  | { id: number; role: 'user'; kind: 'text'; text: string }
  | { id: number; role: 'assistant'; kind: 'text'; text: string }
  | { id: number; role: 'assistant'; kind: 'activity'; steps: Step[] }
  | { id: number; role: 'assistant'; kind: 'question'; text: string; answers: { label: string; text: string }[]; answered: boolean }
  | { id: number; role: 'assistant'; kind: 'handoff'; text: string; done: boolean }
  | { id: number; role: 'assistant'; kind: 'confirm'; text: string };

interface ToolInfo {
  name: string;
  title: string;
  description: string;
  schema: Record<string, unknown>;
}

interface Reservation {
  party?: string;
  date?: string; // ISO
  time?: string;
}

const PARTY = ['1', '2', '3', '4', '5', '6', '7', '8'];
const TIMES = ['5:00 PM', '5:30 PM', '6:00 PM', '6:30 PM', '7:00 PM', '7:30 PM', '8:00 PM', '8:30 PM'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const FORM_TOOL = 'fill-reservation';
const TOAST_TOOL = 'read-notifications';
const CLOSED_DAY = 'mon';
const GREETING = 'Hi! I can book a table at this bistro for you. Tell me when and for how many.';

const SUGGESTIONS = [
  'Book a table for 4 on Friday at 7',
  'Table for 2 tomorrow at 6:30',
  'Friday at 7 please',
  'Dinner for 4 on Monday at 8',
];

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
const todayIso = iso(new Date());
const maxIso = iso(addDays(new Date(), 60));
const capitalize = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
const longDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
};

function freshSteps(): Step[] {
  return [
    { id: 'discover', title: 'Discover', what: 'Ask the page which tools it offers', detail: '', state: 'todo' },
    { id: 'plan', title: 'Plan', what: 'Map the request onto the published schema', detail: '', state: 'todo' },
    { id: 'act', title: 'Act', what: 'One tool call fills the live form', detail: '', state: 'todo' },
    { id: 'handoff', title: 'Hand off', what: 'Stop; submitting is the person’s decision', detail: '', state: 'todo' },
    { id: 'confirm', title: 'Confirm', what: 'Read the page’s own notification back', detail: '', state: 'todo' },
  ];
}

const ready = ref(false);
const running = ref(false);
const host = ref<'native' | 'polyfill' | null>(null);
const tools = ref<ToolInfo[]>([]);
const messages = ref<Message[]>([{ id: 0, role: 'assistant', kind: 'text', text: GREETING }]);
const draft = ref('');
const plan = ref<Reservation | null>(null);
const result = ref<FormToolResult | null>(null);
const awaitingHuman = ref(false);
const showRaw = ref(false);
const booked = ref<string | null>(null);
const toastRef = ref<(HTMLElement & { show: (o: Record<string, unknown>) => number; clear: () => void }) | null>(null);
const formRef = ref<HTMLFormElement | null>(null);
const dateRef = ref<WmcpDatePicker | null>(null);
const threadRef = ref<HTMLElement | null>(null);
const inputRef = ref<HTMLInputElement | null>(null);

let nextId = 1;
let agent: FakeAgent | undefined;
let pending: Reservation = {}; // what the agent already knows from earlier turns
let steps: Step[] = freshSteps(); // the activity card of the current turn

const openQuestion = computed(() => {
  const last = [...messages.value].reverse().find((m) => m.kind === 'question');
  return last && last.kind === 'question' && !last.answered ? last : null;
});
const showSuggestions = computed(() => !running.value && !openQuestion.value && !awaitingHuman.value);

/** The form tool's schema, summarized per field — read from the host, not hard-coded. */
const published = computed(() => {
  const tool = tools.value.find((t) => t.name === FORM_TOOL);
  const schema = tool?.schema as
    | {
        properties?: Record<string, { type?: string; format?: string; enum?: string[]; description?: string }>;
        required?: string[];
      }
    | undefined;
  if (!schema?.properties) return [];
  return Object.entries(schema.properties).map(([name, p]) => {
    const e = p.enum?.filter(Boolean);
    let summary: string;
    if (e?.length) summary = e.length > 4 ? `${e[0]} … ${e[e.length - 1]} (${e.length} options)` : e.join(' | ');
    else if (p.format === 'date') summary = p.description?.replace(/^.*?YYYY-MM-DD\.\s*/, 'YYYY-MM-DD · ') ?? 'date';
    else summary = p.type ?? 'string';
    return { name, summary, required: schema.required?.includes(name) ?? false };
  });
});

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Draft<T> = T extends { id: number } ? Omit<T, 'id'> : never;
function push(message: Draft<Message>): Message {
  const m = { ...message, id: nextId++ } as Message;
  messages.value.push(m);
  void scrollThread();
  return m;
}
async function scrollThread() {
  await nextTick();
  const el = threadRef.value;
  if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
}
function step(id: Phase): Step {
  return steps.find((s) => s.id === id)!;
}
function activate(id: Phase, detail = '') {
  const s = step(id);
  s.state = 'active';
  if (detail) s.detail = detail;
  void scrollThread();
}
function finish(id: Phase, detail: string, state: StepState = 'done') {
  const s = step(id);
  s.state = state;
  s.detail = detail;
  void scrollThread();
}
function ask(text: string, answers: { label: string; text: string }[]) {
  push({ role: 'assistant', kind: 'question', text, answers, answered: false });
}

// --- Language understanding: the one part that is a stand-in for a model. ---
interface Parsed extends Reservation {
  dateNote?: string; // how a relative day became a date, for the plan step
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_DAY = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/i;

function parse(text: string): Parsed {
  const out: Parsed = {};
  const lower = text.toLowerCase();

  const party = /(?:for|of|table for|party of)\s+(\d{1,2})\b|\b(\d{1,2})\s+(?:people|guests|of us)\b/i.exec(text);
  const n = party?.[1] ?? party?.[2];
  if (n) out.party = String(Number(n));

  // Dates: today / tomorrow / a weekday (its next occurrence) / "Dec 12".
  const today = new Date();
  const dow = DAYS.findIndex((d) => new RegExp(`\\b${d.slice(0, 3)}`, 'i').test(lower));
  const md = MONTH_DAY.exec(text);
  if (/\btoday\b/.test(lower)) {
    out.date = iso(today);
    out.dateNote = `“today” → ${out.date}`;
  } else if (/\btomorrow\b/.test(lower)) {
    out.date = iso(addDays(today, 1));
    out.dateNote = `“tomorrow” → ${out.date}`;
  } else if (dow >= 0) {
    let d = addDays(today, 1);
    while (d.getDay() !== dow) d = addDays(d, 1);
    out.date = iso(d);
    out.dateNote = `“${capitalize(DAYS[dow]!)}” → next one is ${out.date}`;
  } else if (md) {
    const month = MONTHS.indexOf(md[1]!.toLowerCase());
    let d = new Date(today.getFullYear(), month, Number(md[2]));
    if (d < today) d = new Date(today.getFullYear() + 1, month, Number(md[2]));
    out.date = iso(d);
    out.dateNote = `“${md[0]}” → ${out.date}`;
  }

  const stripped = text.replace(/(?:for|of)\s+\d{1,2}\b/i, '').replace(MONTH_DAY, '');
  const t = /\b(\d{1,2})(?::(\d{2}))?\s*(pm|am)?\b/i.exec(stripped);
  if (t) {
    let hour = Number(t[1]);
    const minutes = t[2] ?? '00';
    if (!t[3] && hour < 12) hour += 12; // dinner service: a bare "7" means 7 PM
    if (t[3]?.toLowerCase() === 'pm' && hour < 12) hour += 12;
    const label = `${hour > 12 ? hour - 12 : hour}:${minutes} PM`;
    out.time = TIMES.includes(label) ? label : `${label}?`;
  }
  return out;
}

function enumOf(prop: string): string[] | undefined {
  const tool = tools.value.find((t) => t.name === FORM_TOOL);
  const props = (tool?.schema as { properties?: Record<string, { enum?: string[] }> } | undefined)?.properties;
  return props?.[prop]?.enum;
}

/** Answer chips for a date the page refused: the next three open days. */
function openDayAnswers(): { label: string; text: string }[] {
  const out: { label: string; text: string }[] = [];
  let d = addDays(new Date(), 1);
  while (out.length < 3) {
    const s = iso(d);
    if (dateRef.value ? dateRef.value.isAvailable(s) : d.getDay() !== 1) {
      const name = capitalize(DAYS[d.getDay()]!);
      out.push({ label: `${name} ${d.getDate()}`, text: name });
    }
    d = addDays(d, 1);
  }
  return out;
}

// --- The loop ----------------------------------------------------------------
function send() {
  const text = draft.value.trim();
  if (!text) return;
  draft.value = '';
  void handle(text);
}

function answer(q: Extract<Message, { kind: 'question' }>, text: string) {
  q.answered = true;
  void handle(text);
}

async function handle(text: string) {
  if (!agent || running.value) return;
  running.value = true;
  awaitingHuman.value = false;
  push({ role: 'user', kind: 'text', text });
  const continuing = Object.keys(pending).length > 0;
  if (!continuing) {
    result.value = null;
    plan.value = null;
  }
  steps = freshSteps();
  push({ role: 'assistant', kind: 'activity', steps });

  try {
    // Discover — the real thing: getTools() on document.modelContext.
    activate('discover');
    await pause(400);
    const found = await agent.tools();
    tools.value = found.map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      schema: (t.inputSchema ?? {}) as Record<string, unknown>,
    }));
    const formTool = tools.value.find((t) => t.name === FORM_TOOL);
    if (!formTool) {
      finish('discover', `No “${FORM_TOOL}” tool on this page.`, 'warn');
      push({ role: 'assistant', kind: 'text', text: 'I can’t find a reservation tool on this page.' });
      return;
    }
    finish('discover', `${tools.value.length} tools: ${tools.value.map((t) => t.name).join(', ')} → using ${FORM_TOOL}`);

    // Plan — map the sentence onto the schema the page published.
    activate('plan');
    await pause(400);
    const { dateNote, ...parsed } = parse(text);
    const merged: Reservation = { ...pending, ...parsed };
    plan.value = merged;

    // Judgment: check enum-typed fields against the schema before calling.
    for (const key of ['party', 'time'] as const) {
      const value = merged[key];
      const allowed = enumOf(key);
      if (value && allowed && !allowed.includes(value)) {
        const nice = key === 'party' ? `${allowed[0]}–${allowed[allowed.length - 1]}` : allowed.join(', ');
        finish('plan', `“${value.replace('?', '')}” isn’t in the schema for ${key} (${nice}) — asking instead of guessing`, 'warn');
        pending = { ...merged, [key]: undefined };
        ask(
          key === 'party'
            ? `The largest table seats ${allowed[allowed.length - 1]}. How many should I book for?`
            : `They don’t offer ${value.replace('?', '')}. Which time instead?`,
          key === 'party'
            ? [{ label: 'Make it 8', text: 'for 8' }, { label: 'Two is fine', text: 'for 2' }]
            : allowed.slice(0, 3).map((a) => ({ label: a, text: `at ${a}` })),
        );
        return;
      }
    }
    finish('plan', `${dateNote ? `${dateNote} · ` : ''}${FORM_TOOL}(${JSON.stringify(merged)})`);

    // Act — one executeTool() call. The live form fills through its own
    // validation; the result says exactly what happened.
    activate('act');
    await pause(350);
    const res = await agent.call<FormToolResult>(FORM_TOOL, merged);
    result.value = res;
    if (!res.ok) {
      const first = res.invalid[0];
      finish('act', `ok: false — ${first ? `${first.name}: ${first.message}` : res.message}`, 'warn');
      if (first?.name === 'date' && merged.date) {
        // The page refused the date (closed that day, out of range). The
        // reason came back in the result, so the agent can ask precisely.
        pending = { ...merged, date: undefined };
        const closed = /is a (\w+); not available/.exec(first.message)?.[1];
        ask(`${closed ? `Looks like they’re closed on ${closed}s.` : first.message} Which day works instead?`, openDayAnswers());
      } else {
        pending = merged;
        const need = first?.name;
        ask(
          need === 'party'
            ? 'I’ve filled in what I could. How many people?'
            : need === 'date'
              ? 'I’ve filled in what I could. Which day?'
              : 'I’ve filled in what I could. What time?',
          need === 'party'
            ? [{ label: 'For 2', text: 'for 2' }, { label: 'For 4', text: 'for 4' }, { label: 'For 6', text: 'for 6' }]
            : need === 'date'
              ? openDayAnswers()
              : [{ label: '6:30', text: 'at 6:30' }, { label: '7:00', text: 'at 7' }, { label: '8:00', text: 'at 8' }],
        );
      }
      return;
    }
    finish('act', `ok: true — ${Object.keys(res.filled).length} fields filled, nothing submitted`);
    pending = {};

    // Hand off — this is the line the library draws by default.
    activate('handoff', 'The Book button has focus; waiting for you');
    awaitingHuman.value = true;
    const when = merged.date ? dateRef.value?.displayValue || longDate(merged.date) : '';
    push({
      role: 'assistant',
      kind: 'handoff',
      text: `I’ve filled in a table for ${merged.party} on ${when} at ${merged.time}. Have a look at the form and press Book table when you’re happy — I won’t submit it for you.`,
      done: false,
    });
  } finally {
    running.value = false;
    void scrollThread();
  }
}

// The human clicks Book: the page shows its own notification, and the agent
// verifies the outcome the only honest way — by reading it back.
async function onSubmit() {
  const r = plan.value ?? {};
  const when = r.date ? dateRef.value?.displayValue || longDate(r.date) : '';
  booked.value = `Table for ${r.party}, ${when} at ${r.time}.`;
  toastRef.value?.show({
    title: 'Reserved',
    message: booked.value,
    variant: 'success',
    duration: 6000,
  });
  if (!agent || !awaitingHuman.value) return;
  awaitingHuman.value = false;
  const handoff = [...messages.value].reverse().find((m) => m.kind === 'handoff');
  if (handoff && handoff.kind === 'handoff') handoff.done = true;
  finish('handoff', 'You pressed Book; the page submitted the reservation');
  activate('confirm');
  running.value = true;
  await pause(450);
  try {
    const read = await agent.call<{ notifications: { variant: string; title?: string; message: string }[] }>(TOAST_TOOL);
    const note = read.notifications[0];
    const text = note ? `${note.title ? `${note.title}: ` : ''}${note.message}` : 'No notification found.';
    finish('confirm', `${TOAST_TOOL}() → “${text}”`);
    push({ role: 'assistant', kind: 'confirm', text: note ? `All set — the page confirms: ${note.message}` : text });
  } catch (err) {
    finish('confirm', String(err), 'warn');
  } finally {
    running.value = false;
  }
}

function reset() {
  formRef.value?.reset();
  toastRef.value?.clear();
  messages.value = [{ id: nextId++, role: 'assistant', kind: 'text', text: GREETING }];
  steps = freshSteps();
  plan.value = null;
  result.value = null;
  awaitingHuman.value = false;
  booked.value = null;
  pending = {};
  draft.value = '';
}

onMounted(async () => {
  agent = installFakeAgent();
  host.value = agent.polyfilled ? 'polyfill' : 'native';
  ready.value = true;
  await nextTick();
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  const found = await agent.tools();
  tools.value = found.map((t) => ({
    name: t.name,
    title: t.title,
    description: t.description,
    schema: (t.inputSchema ?? {}) as Record<string, unknown>,
  }));
});

const stepIcon = (s: Step) =>
  s.state === 'done' ? 'lucide:check' : s.state === 'warn' ? 'lucide:circle-alert' : s.state === 'active' ? 'lucide:loader-circle' : 'lucide:circle';
</script>

<template>
  <div class="bouncy overflow-hidden rounded-card border border-border bg-card shadow-soft">
    <!-- Browser chrome -->
    <div class="flex items-center gap-2 border-b border-border px-4 py-3">
      <span class="flex gap-1.5">
        <span class="h-3 w-3 rounded-full bg-[#ff5f57]" />
        <span class="h-3 w-3 rounded-full bg-[#febc2e]" />
        <span class="h-3 w-3 rounded-full bg-[#28c840]" />
      </span>
      <div class="ml-2 flex-1 truncate rounded-md bg-surface-2 px-3 py-1 text-center font-mono text-xs text-muted-foreground">
        bistro.example.com/reserve
      </div>
      <span
        v-if="host"
        class="hidden items-center gap-1.5 rounded-full border border-border px-2.5 py-1 font-mono text-[0.65rem] text-muted-foreground sm:flex"
        :title="host === 'native' ? 'This browser implements WebMCP; the demo is driving its real document.modelContext.' : 'No native WebMCP in this browser; the W3C polyfill is standing in with the same API.'"
      >
        <span class="h-1.5 w-1.5 rounded-full" :class="host === 'native' ? 'bg-green-500' : 'bg-brand'" />
        {{ host === 'native' ? 'native WebMCP' : 'W3C polyfill' }}
      </span>
    </div>

    <div class="grid gap-px bg-border lg:grid-cols-[1fr_1.1fr]">
      <!-- ============ THE PAGE ============ -->
      <div class="min-w-0 bg-card p-6">
        <p class="mb-4 text-xs font-medium uppercase tracking-wide text-muted-foreground">The page</p>
        <div class="min-h-[17rem]">
          <div class="rounded-xl border border-border bg-surface p-5">
            <div class="mb-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h3 class="text-base font-semibold text-foreground">Reserve a table</h3>
              <p class="text-xs text-muted-foreground">Tue–Sun · 5:00–8:30 PM · parties up to 8</p>
            </div>
            <wmcp-form v-if="ready" name="reservation" label="Reserve a table" expose>
              <form ref="formRef" class="space-y-4" @submit.prevent="onSubmit">
                <div class="grid grid-cols-2 gap-3">
                  <wmcp-date-picker
                    ref="dateRef"
                    class="col-span-2"
                    name="date"
                    label="Date"
                    placeholder="Pick a day"
                    :min="todayIso"
                    :max="maxIso"
                    :disabled-days="CLOSED_DAY"
                    required
                    style="--date-picker-selected-bg: var(--brand); --date-picker-selected-text: var(--brand-foreground); --date-picker-today-ring: var(--brand)"
                  />
                  <wmcp-select name="party" label="Party size" placeholder="How many?" required>
                    <option v-for="p in PARTY" :key="p" :value="p">{{ p }} {{ p === '1' ? 'guest' : 'guests' }}</option>
                  </wmcp-select>
                  <wmcp-select name="time" label="Time" placeholder="What time?" required>
                    <option v-for="t in TIMES" :key="t" :value="t">{{ t }}</option>
                  </wmcp-select>
                </div>
                <wmcp-button
                  type="submit"
                  name="book"
                  variant="primary"
                  size="lg"
                  class="block w-full"
                  style="--button-primary-bg: var(--brand); --button-primary-bg-hover: var(--brand); --button-primary-text: var(--brand-foreground)"
                >
                  Book table
                </wmcp-button>
              </form>
            </wmcp-form>
          </div>
          <wmcp-toast v-if="ready" ref="toastRef" expose label="Reservation notifications" />

          <!-- The page's own confirmation (what a visitor sees after booking) -->
          <div
            v-if="booked"
            class="mt-5 flex items-start gap-3 rounded-lg border border-green-500/40 bg-green-500/10 p-3"
          >
            <Icon name="lucide:calendar-check" class="mt-0.5 h-4 w-4 shrink-0 text-green-600 dark:text-green-400" />
            <div class="text-sm">
              <p class="font-medium text-foreground">Reservation confirmed</p>
              <p class="text-muted-foreground">{{ booked }}</p>
            </div>
          </div>

          <!-- What this page publishes to agents, read live from the host -->
          <div v-if="published.length" class="mt-5 rounded-lg border border-border bg-surface-2/40 p-3">
            <p class="mb-2 text-[0.65rem] font-medium uppercase tracking-wide text-muted-foreground">
              Published to agents · {{ FORM_TOOL }}
            </p>
            <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-[0.7rem]">
              <template v-for="f in published" :key="f.name">
                <dt class="text-brand">{{ f.name }}<span v-if="f.required" class="text-muted-foreground">*</span></dt>
                <dd class="min-w-0 break-words text-muted-foreground">{{ f.summary }}</dd>
              </template>
            </dl>
          </div>
        </div>
        <p class="mt-4 font-mono text-[0.7rem] leading-relaxed text-muted-foreground">
          A <span class="text-foreground">&lt;wmcp-date-picker&gt;</span> (closed Mondays, next 60 days), two
          <span class="text-foreground">&lt;wmcp-select&gt;</span>s and a submit button inside
          <span class="text-foreground">&lt;wmcp-form expose&gt;</span>. That makes one tool,
          <span class="text-brand">{{ FORM_TOOL }}</span>, with the fields as its schema — plus
          <span class="text-brand">{{ TOAST_TOOL }}</span> from the toast region.
        </p>
      </div>

      <!-- ============ THE AGENT (chat) ============ -->
      <div class="flex min-w-0 flex-col bg-card">
        <!-- Chat header -->
        <div class="flex items-center gap-3 border-b border-border px-5 py-3">
          <span class="relative flex h-8 w-8 items-center justify-center rounded-full bg-brand-soft text-brand">
            <Icon name="lucide:sparkles" class="h-4 w-4" />
            <span class="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-green-500" />
          </span>
          <div class="min-w-0 flex-1 leading-tight">
            <p class="text-sm font-medium text-foreground">Booking agent</p>
            <p class="truncate text-xs text-muted-foreground">
              {{ running ? 'Working…' : awaitingHuman ? 'Waiting for you to press Book table' : 'Drives this page through WebMCP' }}
            </p>
          </div>
          <button
            type="button"
            class="bouncy flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-muted-foreground hover:bg-surface-2 hover:text-foreground"
            title="Start over"
            :disabled="running"
            @click="reset"
          >
            <Icon name="lucide:rotate-ccw" class="h-3.5 w-3.5" />
            New chat
          </button>
        </div>

        <!-- Thread -->
        <div ref="threadRef" class="flex max-h-[30rem] min-h-[22rem] flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
          <template v-for="m in messages" :key="m.id">
            <!-- user -->
            <div v-if="m.role === 'user'" class="flex justify-end">
              <div class="max-w-[85%] rounded-2xl rounded-br-md bg-brand px-3.5 py-2 text-sm text-brand-foreground">
                {{ m.text }}
              </div>
            </div>

            <!-- assistant: plain text -->
            <div v-else-if="m.kind === 'text'" class="flex justify-start">
              <div class="bubble max-w-[85%] rounded-2xl rounded-bl-md px-3.5 py-2 text-sm text-foreground">
                {{ m.text }}
              </div>
            </div>

            <!-- assistant: activity card (the loop, step by step) -->
            <div v-else-if="m.kind === 'activity'" class="flex justify-start">
              <div class="bubble w-full max-w-[95%] rounded-2xl rounded-bl-md px-3.5 py-3">
                <ol class="space-y-2">
                  <li v-for="s in m.steps" :key="s.id" class="flex gap-2.5" :class="s.state === 'todo' ? 'opacity-45' : ''">
                    <span
                      class="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border"
                      :class="{
                        'border-border text-muted-foreground': s.state === 'todo',
                        'border-brand text-brand': s.state === 'active',
                        'border-green-500/60 bg-green-500/15 text-green-600 dark:text-green-400': s.state === 'done',
                        'border-brand bg-brand-soft text-brand': s.state === 'warn',
                      }"
                    >
                      <Icon :name="stepIcon(s)" class="h-2.5 w-2.5" :class="s.state === 'active' ? 'animate-spin' : ''" />
                    </span>
                    <div class="min-w-0 flex-1">
                      <div class="flex flex-wrap items-baseline gap-x-2 text-xs">
                        <span class="font-medium text-foreground">{{ s.title }}</span>
                        <span class="text-muted-foreground">{{ s.what }}</span>
                      </div>
                      <p
                        v-if="s.detail"
                        class="mt-0.5 break-words font-mono text-[0.68rem] leading-relaxed"
                        :class="s.state === 'warn' ? 'text-brand' : 'text-muted-foreground'"
                      >
                        {{ s.detail }}
                      </p>
                    </div>
                  </li>
                </ol>
              </div>
            </div>

            <!-- assistant: a question with quick replies -->
            <div v-else-if="m.kind === 'question'" class="flex flex-col items-start gap-2">
              <div class="bubble max-w-[85%] rounded-2xl rounded-bl-md px-3.5 py-2 text-sm text-foreground">
                {{ m.text }}
              </div>
              <div v-if="!m.answered" class="flex flex-wrap gap-1.5 pl-1">
                <button
                  v-for="a in m.answers"
                  :key="a.label"
                  type="button"
                  class="bouncy rounded-full border border-brand/50 bg-card px-3 py-1.5 text-xs font-medium text-brand hover:bg-brand-soft active:scale-[0.97] disabled:opacity-50"
                  :disabled="running"
                  @click="answer(m, a.text)"
                >
                  {{ a.label }}
                </button>
              </div>
            </div>

            <!-- assistant: hand-off -->
            <div v-else-if="m.kind === 'handoff'" class="flex justify-start">
              <div
                class="max-w-[90%] rounded-2xl rounded-bl-md px-3.5 py-2.5 text-sm text-foreground"
                :class="m.done ? 'bubble' : 'border border-dashed border-brand/60 bg-brand-soft/40'"
              >
                <div class="flex items-start gap-2">
                  <Icon :name="m.done ? 'lucide:check' : 'lucide:hand'" class="mt-0.5 h-4 w-4 shrink-0 text-brand" />
                  <span>{{ m.text }}</span>
                </div>
              </div>
            </div>

            <!-- assistant: confirmation -->
            <div v-else-if="m.kind === 'confirm'" class="flex justify-start">
              <div class="max-w-[85%] rounded-2xl rounded-bl-md border border-green-500/40 bg-green-500/10 px-3.5 py-2 text-sm text-foreground">
                <div class="flex items-start gap-2">
                  <Icon name="lucide:badge-check" class="mt-0.5 h-4 w-4 shrink-0 text-green-600 dark:text-green-400" />
                  <span>{{ m.text }}</span>
                </div>
              </div>
            </div>
          </template>

          <!-- typing indicator -->
          <div v-if="running" class="flex justify-start">
            <div class="bubble flex items-center gap-1 rounded-2xl rounded-bl-md px-3.5 py-2.5">
              <span class="typing-dot" />
              <span class="typing-dot" style="animation-delay: 150ms" />
              <span class="typing-dot" style="animation-delay: 300ms" />
            </div>
          </div>
        </div>

        <!-- Suggestions + composer -->
        <div class="border-t border-border px-5 pb-4 pt-3">
          <div v-if="showSuggestions" class="mb-3 flex flex-wrap gap-1.5">
            <button
              v-for="s in SUGGESTIONS"
              :key="s"
              type="button"
              class="bouncy flex items-center gap-1.5 rounded-full border border-border bg-surface-2/60 px-3 py-1.5 text-xs text-foreground hover:border-brand/60 hover:bg-brand-soft hover:text-brand active:scale-[0.97]"
              @click="handle(s)"
            >
              <Icon name="lucide:corner-down-right" class="h-3 w-3 text-muted-foreground" />
              {{ s }}
            </button>
          </div>
          <form class="flex items-center gap-2 rounded-full border border-border bg-surface-2/60 py-1 pl-4 pr-1 focus-within:border-brand/60" @submit.prevent="send">
            <input
              ref="inputRef"
              v-model="draft"
              type="text"
              class="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
              placeholder="Message the agent…"
              :disabled="running"
              aria-label="Message the agent"
              autocomplete="off"
            />
            <button
              type="submit"
              class="bouncy flex h-8 w-8 items-center justify-center rounded-full bg-brand text-brand-foreground hover:brightness-105 active:scale-95 disabled:opacity-40"
              :disabled="running || !draft.trim()"
              aria-label="Send"
            >
              <Icon name="lucide:arrow-up" class="h-4 w-4" />
            </button>
          </form>
          <button
            type="button"
            class="mt-2 flex items-center gap-1 text-[0.7rem] text-muted-foreground hover:text-foreground"
            @click="showRaw = !showRaw"
          >
            <Icon :name="showRaw ? 'lucide:chevron-down' : 'lucide:chevron-right'" class="h-3 w-3" />
            {{ showRaw ? 'Hide' : 'Show' }} what the agent saw
          </button>
          <div v-if="showRaw" class="mt-2 max-h-72 space-y-2 overflow-y-auto font-mono text-[0.68rem] leading-relaxed">
            <div v-for="t in tools" :key="t.name" class="rounded-lg bg-surface-2 p-3">
              <div class="mb-1 flex flex-wrap items-center gap-2">
                <span class="rounded-md bg-brand-soft px-1.5 py-0.5 font-semibold text-brand">{{ t.name }}</span>
                <span class="text-muted-foreground">{{ t.description }}</span>
              </div>
              <pre class="overflow-x-auto text-foreground/80">{{ JSON.stringify(t.schema, null, 2) }}</pre>
            </div>
            <div v-if="result" class="rounded-lg bg-surface-2 p-3">
              <p class="mb-1 text-muted-foreground">← result of {{ FORM_TOOL }}</p>
              <pre class="overflow-x-auto text-foreground/80">{{ JSON.stringify(result, null, 2) }}</pre>
            </div>
          </div>
        </div>
      </div>
    </div>

    <p class="border-t border-border px-6 py-3 text-xs leading-relaxed text-muted-foreground">
      Honest about the parts: reading the sentence is a few regexes standing in for a model. Everything
      else — discovering tools, the schema, the call, the result, the hand-off — is the real WebMCP API,
      <span class="font-mono">document.modelContext</span>, the same surface a browser agent uses.
    </p>
  </div>
</template>

<style scoped>
.bubble {
  background: color-mix(in oklch, var(--foreground) 5%, var(--card));
  border: 1px solid var(--border);
}
.typing-dot {
  width: 0.4rem;
  height: 0.4rem;
  border-radius: 9999px;
  background: var(--muted-foreground);
  opacity: 0.5;
  animation: typing 900ms ease-in-out infinite;
}
@keyframes typing {
  0%,
  80%,
  100% {
    transform: translateY(0);
    opacity: 0.4;
  }
  40% {
    transform: translateY(-3px);
    opacity: 1;
  }
}
</style>
