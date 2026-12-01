<script setup lang="ts">
import { installFakeAgent, type FakeAgent } from '@webmcpui/core/testing';
import type { FormToolResult, WmcpDatePicker } from '@webmcpui/core';

// The hero demo is a complete agent loop against a real page, on the real
// WebMCP API (`document.modelContext`): discover the page's tools, plan a call
// against the schema the page published, make the call, read the result, and
// stop at the consent line so the person confirms. The only stand-in is the
// language understanding — a few regexes instead of a model — and the panel
// says so. Everything the agent "sees" is exactly what Chrome's agent sees.

type Phase = 'request' | 'discover' | 'plan' | 'act' | 'handoff' | 'confirm';
type StepState = 'todo' | 'active' | 'done' | 'warn';

interface Step {
  id: Phase;
  title: string;
  what: string; // what this phase means, in one line
  detail: string; // what happened this run
  state: StepState;
}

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

const SAMPLES = [
  { label: '“Book a table for 4 on Friday at 7”', text: 'Book a table for 4 on Friday at 7' },
  { label: '“Table for 2 tomorrow at 6:30”', text: 'Table for 2 tomorrow at 6:30' },
  { label: '“Friday at 7 please”', text: 'Friday at 7 please' },
  { label: '“Dinner for 4 on Monday at 8”', text: 'Dinner for 4 on Monday at 8' },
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
    { id: 'request', title: 'Request', what: 'A person says what they want.', detail: '', state: 'todo' },
    { id: 'discover', title: 'Discover', what: 'The agent asks the page which tools it offers.', detail: '', state: 'todo' },
    { id: 'plan', title: 'Plan', what: 'It maps the request onto the tool’s published schema.', detail: '', state: 'todo' },
    { id: 'act', title: 'Act', what: 'One tool call fills the live form and returns a result.', detail: '', state: 'todo' },
    { id: 'handoff', title: 'Hand off', what: 'The agent stops. Submitting is the person’s decision.', detail: '', state: 'todo' },
    { id: 'confirm', title: 'Confirm', what: 'It reads the page’s own notification to verify the outcome.', detail: '', state: 'todo' },
  ];
}

const ready = ref(false);
const running = ref(false);
const host = ref<'native' | 'polyfill' | null>(null);
const tools = ref<ToolInfo[]>([]);
const steps = ref<Step[]>(freshSteps());
const plan = ref<Reservation | null>(null);
const result = ref<FormToolResult | null>(null);
const question = ref<{ text: string; answers: { label: string; text: string }[] } | null>(null);
const confirmed = ref<string | null>(null);
const awaitingHuman = ref(false);
const showRaw = ref(false);
const booked = ref<string | null>(null);
const toastRef = ref<(HTMLElement & { show: (o: Record<string, unknown>) => number; clear: () => void }) | null>(null);
const formRef = ref<HTMLFormElement | null>(null);
const dateRef = ref<WmcpDatePicker | null>(null);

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

let agent: FakeAgent | undefined;
let pending: Reservation = {}; // what the agent already knows from earlier turns

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function step(id: Phase): Step {
  return steps.value.find((s) => s.id === id)!;
}
function activate(id: Phase, detail = '') {
  const s = step(id);
  s.state = 'active';
  if (detail) s.detail = detail;
}
function finish(id: Phase, detail: string, state: StepState = 'done') {
  const s = step(id);
  s.state = state;
  s.detail = detail;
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
async function handle(text: string) {
  if (!agent || running.value) return;
  running.value = true;
  question.value = null;
  confirmed.value = null;
  awaitingHuman.value = false;
  if (!Object.keys(pending).length) {
    steps.value = freshSteps();
    result.value = null;
    plan.value = null;
  }

  try {
    finish('request', `“${text}”`);

    // Discover — the real thing: getTools() on document.modelContext.
    activate('discover');
    await pause(350);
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
      return;
    }
    finish(
      'discover',
      `${tools.value.length} tools: ${tools.value.map((t) => t.name).join(', ')}. Using “${FORM_TOOL}”: ${formTool.description}`,
    );

    // Plan — map the sentence onto the schema the page published.
    activate('plan');
    await pause(350);
    const { dateNote, ...parsed } = parse(text);
    const merged: Reservation = { ...pending, ...parsed };
    plan.value = merged;

    // Judgment: check enum-typed fields against the schema before calling.
    for (const key of ['party', 'time'] as const) {
      const value = merged[key];
      const allowed = enumOf(key);
      if (value && allowed && !allowed.includes(value)) {
        const nice = key === 'party' ? `${allowed[0]}–${allowed[allowed.length - 1]}` : allowed.join(', ');
        finish('plan', `“${value.replace('?', '')}” isn’t an allowed ${key === 'party' ? 'party size' : key}. The schema says: ${nice}. Asking instead of guessing.`, 'warn');
        pending = { ...merged, [key]: undefined };
        question.value = {
          text:
            key === 'party'
              ? `The largest table seats ${allowed[allowed.length - 1]}. How many should I book for?`
              : `The page doesn’t offer “${value.replace('?', '')}”. Which ${key} instead?`,
          answers:
            key === 'party'
              ? [{ label: 'Make it 8', text: 'for 8' }, { label: 'Two is fine', text: 'for 2' }]
              : allowed.slice(0, 3).map((a) => ({ label: a, text: `at ${a}` })),
        };
        return;
      }
    }
    finish('plan', `${dateNote ? `${dateNote}. ` : ''}${FORM_TOOL}(${JSON.stringify(merged)})`);

    // Act — one executeTool() call. The live form fills through its own
    // validation; the result says exactly what happened.
    activate('act');
    await pause(300);
    const res = await agent.call<FormToolResult>(FORM_TOOL, merged);
    result.value = res;
    if (!res.ok) {
      const first = res.invalid[0];
      finish('act', `ok: false — ${res.message}`, 'warn');
      if (first?.name === 'date' && merged.date) {
        // The page refused the date (closed that day, out of range). The
        // reason came back in the result, so the agent can ask precisely.
        pending = { ...merged, date: undefined };
        const closed = /is a (\w+); not available/.exec(first.message)?.[1];
        question.value = {
          text: `${closed ? `They’re closed on ${closed}s.` : first.message} Which day instead?`,
          answers: openDayAnswers(),
        };
      } else {
        pending = merged;
        const need = first?.name;
        question.value = {
          text:
            need === 'party'
              ? 'I filled what I could. How many people?'
              : need === 'date'
                ? 'I filled what I could. Which day?'
                : 'I filled what I could. What time?',
          answers:
            need === 'party'
              ? [{ label: 'For 2', text: 'for 2' }, { label: 'For 4', text: 'for 4' }, { label: 'For 6', text: 'for 6' }]
              : need === 'date'
                ? openDayAnswers()
                : [{ label: '6:30', text: 'at 6:30' }, { label: '7:00', text: 'at 7' }, { label: '8:00', text: 'at 8' }],
        };
      }
      return;
    }
    finish('act', `ok: true — ${Object.keys(res.filled).length} fields filled, nothing submitted.`);
    pending = {};

    // Hand off — this is the line the library draws by default.
    activate('handoff', 'Form is filled and the Book button has focus. The agent stops here; you confirm.');
    awaitingHuman.value = true;
  } finally {
    running.value = false;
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
  finish('handoff', 'You clicked Book. The page submitted the reservation.');
  activate('confirm');
  await pause(400);
  try {
    const read = await agent.call<{ notifications: { variant: string; title?: string; message: string }[] }>(TOAST_TOOL);
    const note = read.notifications[0];
    confirmed.value = note ? `${note.title ? `${note.title}: ` : ''}${note.message}` : 'No notification found.';
    finish('confirm', `${TOAST_TOOL}() → “${confirmed.value}”`);
  } catch (err) {
    finish('confirm', String(err), 'warn');
  }
}

function reset() {
  formRef.value?.reset();
  toastRef.value?.clear();
  steps.value = freshSteps();
  plan.value = null;
  result.value = null;
  question.value = null;
  confirmed.value = null;
  awaitingHuman.value = false;
  booked.value = null;
  pending = {};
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
  s.state === 'done' ? 'lucide:check' : s.state === 'warn' ? 'lucide:message-circle-question' : s.state === 'active' ? 'lucide:loader-circle' : 'lucide:circle';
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

    <div class="grid gap-px bg-border lg:grid-cols-[1fr_1.15fr]">
      <!-- ============ THE PAGE ============ -->
      <div class="min-w-0 bg-card p-6">
        <p class="mb-4 text-xs font-medium uppercase tracking-wide text-muted-foreground">The page</p>
        <div class="min-h-[17rem]">
          <wmcp-form v-if="ready" name="reservation" label="Reserve a table" expose>
            <form ref="formRef" class="space-y-4" @submit.prevent="onSubmit">
              <div class="grid gap-4 sm:grid-cols-[auto_1fr_auto]">
                <wmcp-select name="party" label="Party size" required>
                  <option value="" disabled selected>Choose…</option>
                  <option v-for="p in PARTY" :key="p" :value="p">{{ p }} {{ p === '1' ? 'guest' : 'guests' }}</option>
                </wmcp-select>
                <wmcp-date-picker
                  ref="dateRef"
                  name="date"
                  label="Date"
                  placeholder="Pick a date"
                  :min="todayIso"
                  :max="maxIso"
                  :disabled-days="CLOSED_DAY"
                  required
                  style="--date-picker-selected-bg: var(--brand); --date-picker-selected-text: var(--brand-foreground); --date-picker-today-ring: var(--brand)"
                />
                <wmcp-select name="time" label="Time" required>
                  <option value="" disabled selected>Choose…</option>
                  <option v-for="t in TIMES" :key="t" :value="t">{{ t }}</option>
                </wmcp-select>
              </div>
              <wmcp-button
                type="submit"
                name="book"
                variant="primary"
                style="--button-primary-bg: var(--brand); --button-primary-bg-hover: var(--brand); --button-primary-text: var(--brand-foreground)"
              >
                Book table
              </wmcp-button>
            </form>
          </wmcp-form>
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

      <!-- ============ THE AGENT ============ -->
      <div class="min-w-0 bg-card p-6">
        <div class="mb-3 flex items-center justify-between">
          <p class="text-xs font-medium uppercase tracking-wide text-muted-foreground">The agent</p>
          <button
            type="button"
            class="text-xs text-muted-foreground hover:text-foreground"
            :disabled="running"
            @click="reset"
          >
            Reset
          </button>
        </div>

        <!-- Request chips, or the agent's follow-up question -->
        <div v-if="question" class="mb-4 rounded-lg border border-brand/40 bg-brand-soft p-3">
          <p class="text-sm text-foreground">
            <Icon name="lucide:message-circle-question" class="mr-1 inline h-4 w-4 text-brand" />
            {{ question.text }}
          </p>
          <div class="mt-2 flex flex-wrap gap-1.5">
            <button
              v-for="a in question.answers"
              :key="a.label"
              type="button"
              class="bouncy rounded-full bg-card px-3 py-1 text-xs text-foreground hover:text-brand"
              :disabled="running"
              @click="handle(a.text)"
            >
              {{ a.label }}
            </button>
          </div>
        </div>
        <DemoPrompt
          v-else
          :samples="SAMPLES"
          :running="running"
          @send="handle"
        />

        <!-- The loop, step by step -->
        <ol class="space-y-2.5">
          <li
            v-for="s in steps"
            :key="s.id"
            class="flex gap-3 rounded-lg px-2 py-1.5 transition-colors"
            :class="s.state === 'active' ? 'bg-surface-2/60' : ''"
          >
            <span
              class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[0.6rem]"
              :class="{
                'border-border text-muted-foreground/60': s.state === 'todo',
                'border-brand text-brand': s.state === 'active',
                'border-green-500/60 bg-green-500/10 text-green-600 dark:text-green-400': s.state === 'done',
                'border-brand bg-brand-soft text-brand': s.state === 'warn',
              }"
            >
              <Icon :name="stepIcon(s)" class="h-3 w-3" :class="s.state === 'active' ? 'animate-spin' : ''" />
            </span>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-baseline gap-x-2">
                <span class="text-sm font-medium" :class="s.state === 'todo' ? 'text-muted-foreground/70' : 'text-foreground'">{{ s.title }}</span>
                <span class="text-xs text-muted-foreground">{{ s.what }}</span>
              </div>
              <p
                v-if="s.detail"
                class="mt-0.5 break-words font-mono text-[0.7rem] leading-relaxed"
                :class="s.state === 'warn' ? 'text-brand' : 'text-muted-foreground'"
              >
                {{ s.detail }}
              </p>
            </div>
          </li>
        </ol>

        <!-- Hand-off call-out -->
        <div v-if="awaitingHuman" class="mt-4 flex items-center gap-2 rounded-lg border border-dashed border-brand/60 px-3 py-2 text-sm text-foreground">
          <Icon name="lucide:hand" class="h-4 w-4 text-brand" />
          <span>Your turn: review the form, then press <span class="font-medium">Book table</span></span>
        </div>
        <div v-else-if="confirmed" class="mt-4 flex items-center gap-2 rounded-lg border border-green-500/50 bg-green-500/10 px-3 py-2 text-sm text-foreground">
          <Icon name="lucide:badge-check" class="h-4 w-4 text-green-600 dark:text-green-400" />
          {{ confirmed }}
        </div>

        <!-- Raw wire: what the agent actually saw -->
        <button
          type="button"
          class="mt-4 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          @click="showRaw = !showRaw"
        >
          <Icon :name="showRaw ? 'lucide:chevron-down' : 'lucide:chevron-right'" class="h-3.5 w-3.5" />
          {{ showRaw ? 'Hide' : 'Show' }} what the agent saw
        </button>
        <div v-if="showRaw" class="mt-2 space-y-2 font-mono text-[0.68rem] leading-relaxed">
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

    <p class="border-t border-border px-6 py-3 text-xs leading-relaxed text-muted-foreground">
      Honest about the parts: reading the sentence is a few regexes standing in for a model. Everything
      else — discovering tools, the schema, the call, the result, the hand-off — is the real WebMCP API,
      <span class="font-mono">document.modelContext</span>, the same surface a browser agent uses.
    </p>
  </div>
</template>
