import {
  html,
  css,
  nothing,
  type CSSResultGroup,
  type TemplateResult,
} from 'lit';
import { property, state } from 'lit/decorators.js';
import { WmcpFormControl, textFieldStyles } from './form-control.js';
import type { JSONSchema } from '@webmcpui/webmcp';

/**
 * `<wmcp-date-picker>` — a form-associated date field with a calendar
 * popover, built on the W3C APG "Date Picker Dialog" pattern.
 *
 * The control is a button styled like a text field that opens a calendar in a
 * native `popover` (top layer, light dismiss, Escape). The calendar is a
 * `role="grid"` with a roving tabindex: arrows move by day and week, Home/End
 * jump to the ends of the week, PageUp/PageDown change month (with Shift,
 * year), Enter/Space select, and the month/year heading is a live region.
 * Selecting a day closes the calendar and returns focus to the trigger.
 *
 * The value is always an ISO date (`YYYY-MM-DD`), which is what forms submit
 * and what an agent sends. Availability is declared on the element — `min`,
 * `max`, `disabled-dates`, `disabled-days` — enforced for people (those days
 * can't be picked) and for agents (a disallowed date is refused with the
 * reason), and published in the tool's schema description so an agent can
 * plan around it before calling.
 *
 * Not auto-registered — call `defineComponents()` (or load the CDN bundle).
 */

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

interface Ymd {
  y: number;
  m: number; // 0-11
  d: number;
}

function parseIso(value: string): Ymd | null {
  const match = ISO.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]) - 1;
  const d = Number(match[3]);
  const date = new Date(y, m, d);
  if (date.getFullYear() !== y || date.getMonth() !== m || date.getDate() !== d) return null;
  return { y, m, d };
}

function toIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function fromYmd({ y, m, d }: Ymd): Date {
  return new Date(y, m, d);
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

/** Move by whole months, clamping the day to the target month's length (APG). */
function addMonths(date: Date, months: number): Date {
  const target = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(date.getDate(), lastDay));
  return target;
}

function todayIso(): string {
  return toIso(new Date());
}

export class WmcpDatePicker extends WmcpFormControl {
  static readonly tagName = 'wmcp-date-picker';

  static styles: CSSResultGroup = [
    WmcpFormControl.styles,
    textFieldStyles,
    css`
      :host {
        position: relative;
      }
      .control {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        text-align: left;
        cursor: pointer;
        anchor-name: --wmcp-date-anchor;
      }
      .control:disabled {
        cursor: not-allowed;
      }
      .control .value,
      .control .placeholder {
        min-width: 0;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      .control .placeholder {
        color: var(--input-placeholder, var(--muted-foreground, oklch(0.556 0 0)));
      }
      .control svg {
        width: 1rem;
        height: 1rem;
        flex: none;
        color: var(--input-placeholder, var(--muted-foreground, oklch(0.556 0 0)));
      }

      .panel {
        position: fixed;
        inset: auto;
        position-anchor: --wmcp-date-anchor;
        top: anchor(bottom);
        left: anchor(left);
        margin: var(--date-picker-offset, 0.4rem) 0 0 0;
        width: max-content;
        padding: var(--date-picker-padding, 0.75rem);
        color: var(--date-picker-text, var(--popover-foreground, oklch(0.145 0 0)));
        background: var(--date-picker-bg, var(--popover, oklch(1 0 0)));
        border: 1px solid var(--date-picker-border, var(--border, oklch(0.922 0 0)));
        border-radius: var(--date-picker-radius, var(--radius, 0.625rem));
        box-shadow: var(
          --date-picker-shadow,
          0 10px 30px -10px oklch(0 0 0 / 0.25),
          0 2px 8px -2px oklch(0 0 0 / 0.1)
        );
        font-size: var(--date-picker-font-size, 0.875rem);
        font-family: inherit;
      }
      /* Browsers without CSS anchor positioning: let the top layer centre it. */
      @supports not (anchor-name: --x) {
        .panel {
          position: fixed;
          inset: 0;
          margin: auto;
          height: fit-content;
        }
      }

      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.25rem;
        margin-bottom: 0.5rem;
      }
      .header h2 {
        flex: 1;
        margin: 0;
        text-align: center;
        font-size: var(--date-picker-heading-size, 0.875rem);
        font-weight: 600;
      }
      .nav {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--date-picker-cell-size, 2.25rem);
        height: var(--date-picker-cell-size, 2.25rem);
        border: 0;
        border-radius: var(--date-picker-cell-radius, 0.5rem);
        background: transparent;
        color: inherit;
        cursor: pointer;
        font: inherit;
      }
      .nav:hover {
        background: var(--date-picker-hover-bg, var(--accent, oklch(0.97 0 0)));
      }
      .nav svg {
        width: 1rem;
        height: 1rem;
      }

      table {
        border-collapse: collapse;
        table-layout: fixed;
      }
      th {
        width: var(--date-picker-cell-size, 2.25rem);
        padding: 0 0 0.25rem;
        font-size: var(--date-picker-weekday-size, 0.75rem);
        font-weight: 500;
        color: var(--date-picker-weekday-text, var(--muted-foreground, oklch(0.556 0 0)));
      }
      td {
        padding: 1px;
      }
      .day {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--date-picker-cell-size, 2.25rem);
        height: var(--date-picker-cell-size, 2.25rem);
        border: 1px solid transparent;
        border-radius: var(--date-picker-cell-radius, 0.5rem);
        font: inherit;
        font-variant-numeric: tabular-nums;
        color: inherit;
        background: transparent;
        cursor: pointer;
      }
      .day:hover {
        background: var(--date-picker-hover-bg, var(--accent, oklch(0.97 0 0)));
      }
      .day:focus-visible {
        outline: none;
        box-shadow: 0 0 0 var(--ring-width, 2px)
          color-mix(in oklch, var(--ring, oklch(0.708 0 0)) 60%, transparent);
      }
      .day.outside {
        color: var(--date-picker-outside-text, var(--muted-foreground, oklch(0.556 0 0)));
        opacity: 0.55;
      }
      .day.today {
        border-color: var(--date-picker-today-ring, var(--primary, oklch(0.205 0 0)));
      }
      .day[aria-selected='true'] {
        background: var(--date-picker-selected-bg, var(--primary, oklch(0.205 0 0)));
        color: var(--date-picker-selected-text, var(--primary-foreground, oklch(0.985 0 0)));
      }
      .day[aria-disabled='true'] {
        color: var(--date-picker-disabled-text, var(--muted-foreground, oklch(0.556 0 0)));
        text-decoration: line-through;
        opacity: 0.45;
        cursor: not-allowed;
      }
      .day[aria-disabled='true']:hover {
        background: transparent;
      }

      .footer {
        display: flex;
        justify-content: space-between;
        gap: 0.5rem;
        margin-top: 0.5rem;
      }
      .link {
        border: 0;
        background: transparent;
        color: var(--date-picker-link-text, var(--primary, oklch(0.205 0 0)));
        font: inherit;
        font-size: 0.8125rem;
        cursor: pointer;
        padding: 0.25rem 0.375rem;
        border-radius: 0.375rem;
      }
      .link:hover {
        background: var(--date-picker-hover-bg, var(--accent, oklch(0.97 0 0)));
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
    `,
  ];

  /** Earliest selectable date (ISO `YYYY-MM-DD`). */
  @property() min = '';

  /** Latest selectable date (ISO `YYYY-MM-DD`). */
  @property() max = '';

  /** Dates that cannot be picked: ISO dates separated by commas or spaces. */
  @property({ attribute: 'disabled-dates' }) disabledDates = '';

  /** Weekdays that cannot be picked: `0`–`6` (Sunday first) or names like `mon`. */
  @property({ attribute: 'disabled-days' }) disabledDays = '';

  /** BCP 47 locale for month and weekday names; defaults to the browser's. */
  @property() locale = '';

  /** First day of the week (`0` Sunday … `6` Saturday); `-1` follows the locale. */
  @property({ type: Number, attribute: 'first-day' }) firstDay = -1;

  /** Whether the calendar is open (reflected). */
  @property({ type: Boolean, reflect: true }) open = false;

  /** The month on display, as the first of that month. */
  @state() private view: Date = new Date();

  /** The day that holds the roving tabindex, as ISO. */
  @state() private focusedIso = todayIso();

  private pendingFocus = false;

  protected override get controlNoun(): string {
    return 'date';
  }

  /** The trigger button plays the control's part (validity anchor, label target). */
  protected override get control(): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null {
    return null;
  }

  private get trigger(): HTMLButtonElement | null {
    return this.renderRoot?.querySelector('#control') ?? null;
  }

  private get panel(): HTMLElement | null {
    return this.renderRoot?.querySelector('.panel') ?? null;
  }

  // ---------------------------------------------------------------- availability

  private get disabledDateSet(): Set<string> {
    return new Set(
      this.disabledDates
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter((s) => ISO.test(s)),
    );
  }

  private get disabledDaySet(): Set<number> {
    const out = new Set<number>();
    for (const token of this.disabledDays.split(/[\s,]+/)) {
      const t = token.trim().toLowerCase();
      if (!t) continue;
      if (/^[0-6]$/.test(t)) out.add(Number(t));
      else {
        const idx = DAY_NAMES.indexOf(t.slice(0, 3));
        if (idx >= 0) out.add(idx);
      }
    }
    return out;
  }

  /** Why `iso` can't be picked, or `''` when it can. */
  unavailableReason(iso: string): string {
    const ymd = parseIso(iso);
    if (!ymd) return 'Use the format YYYY-MM-DD.';
    if (this.min && iso < this.min) return `${iso} is before the earliest available date, ${this.min}.`;
    if (this.max && iso > this.max) return `${iso} is after the latest available date, ${this.max}.`;
    const days = this.disabledDaySet;
    const dow = fromYmd(ymd).getDay();
    if (days.has(dow)) {
      const names = [...days].sort().map((d) => this.weekdayName(d, 'long'));
      return `${iso} is a ${this.weekdayName(dow, 'long')}; not available on ${names.join(', ')}.`;
    }
    if (this.disabledDateSet.has(iso)) return `${iso} is not available.`;
    return '';
  }

  /** Whether `iso` is a selectable date. */
  isAvailable(iso: string): boolean {
    return this.unavailableReason(iso) === '';
  }

  // ---------------------------------------------------------------- formatting

  private get resolvedLocale(): string | undefined {
    return this.locale || (typeof navigator !== 'undefined' ? navigator.language : undefined);
  }

  private weekdayName(dow: number, width: 'short' | 'long'): string {
    // 2023-01-01 was a Sunday.
    const date = new Date(2023, 0, 1 + dow);
    return new Intl.DateTimeFormat(this.resolvedLocale, { weekday: width }).format(date);
  }

  private get weekStart(): number {
    if (this.firstDay >= 0 && this.firstDay <= 6) return this.firstDay;
    try {
      const loc = new Intl.Locale(this.resolvedLocale ?? 'en-US') as Intl.Locale & {
        getWeekInfo?: () => { firstDay: number };
        weekInfo?: { firstDay: number };
      };
      const info = loc.getWeekInfo?.() ?? loc.weekInfo;
      if (info) return info.firstDay % 7; // Intl: 1 = Monday … 7 = Sunday
    } catch {
      // No week info for this locale.
    }
    return 0;
  }

  /** The value as a person reads it, e.g. "Fri, Dec 5, 2026"; `''` when empty or invalid. */
  get displayValue(): string {
    const ymd = parseIso(this.value);
    if (!ymd) return '';
    return new Intl.DateTimeFormat(this.resolvedLocale, {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(fromYmd(ymd));
  }

  private monthLabel(date: Date): string {
    return new Intl.DateTimeFormat(this.resolvedLocale, { month: 'long', year: 'numeric' }).format(date);
  }

  private longDate(iso: string): string {
    const ymd = parseIso(iso);
    if (!ymd) return iso;
    return new Intl.DateTimeFormat(this.resolvedLocale, {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(fromYmd(ymd));
  }

  // ---------------------------------------------------------------- validation

  protected override get validationValue(): unknown {
    return this.value;
  }

  protected override constraintError(): string {
    return this.value ? this.unavailableReason(this.value) : '';
  }

  // ---------------------------------------------------------------- tool

  protected override toolInputSchema(): JSONSchema {
    const parts = [`${this.label || this.name || 'Date'} as an ISO date, YYYY-MM-DD.`];
    if (this.min) parts.push(`Earliest ${this.min}.`);
    if (this.max) parts.push(`Latest ${this.max}.`);
    const days = [...this.disabledDaySet].sort();
    if (days.length) parts.push(`Not available on ${days.map((d) => this.weekdayName(d, 'long')).join(', ')}.`);
    const dates = [...this.disabledDateSet];
    if (dates.length) parts.push(`Unavailable: ${dates.join(', ')}.`);
    return {
      type: 'object',
      properties: {
        value: {
          type: 'string',
          format: 'date',
          pattern: '^\\d{4}-\\d{2}-\\d{2}$',
          description: parts.join(' '),
        },
      },
      required: ['value'],
    };
  }

  protected override get toolReactiveProps(): readonly string[] {
    return [...super.toolReactiveProps, 'min', 'max', 'disabledDates', 'disabledDays'];
  }

  protected override stateDescription(): string {
    const shown = this.displayValue;
    return shown ? `${this.value} (${shown})` : this.value;
  }

  // ---------------------------------------------------------------- lifecycle

  override connectedCallback(): void {
    super.connectedCallback();
    this.syncViewToValue();
  }

  override updated(changed: Map<string, unknown>): void {
    super.updated(changed);
    if (changed.has('open')) this.syncNativeOpen();
    if (this.pendingFocus) {
      this.pendingFocus = false;
      this.focusCell(this.focusedIso);
    }
  }

  private syncViewToValue(): void {
    const ymd = parseIso(this.value) ?? parseIso(todayIso())!;
    this.view = new Date(ymd.y, ymd.m, 1);
    this.focusedIso = toIso(fromYmd(ymd));
  }

  private syncNativeOpen(): void {
    const p = this.panel;
    if (!p) return;
    const isOpen = p.matches(':popover-open');
    try {
      if (this.open && !isOpen) p.showPopover();
      else if (!this.open && isOpen) p.hidePopover();
    } catch {
      // Not connected, or the popover API is unavailable.
    }
  }

  /** Open the calendar. */
  show(): void {
    this.open = true;
  }

  /** Close the calendar. */
  close(): void {
    this.open = false;
  }

  private onToggle(event: ToggleEvent): void {
    const opened = event.newState === 'open';
    this.open = opened;
    if (opened) {
      this.syncViewToValue();
      this.pendingFocus = true;
      this.requestUpdate();
    }
    this.dispatchEvent(new Event(opened ? 'open' : 'close', { bubbles: true, composed: true }));
  }

  private focusCell(iso: string): void {
    const cell = this.renderRoot?.querySelector<HTMLButtonElement>(`.day[data-iso="${iso}"]`);
    cell?.focus();
  }

  // ---------------------------------------------------------------- interaction

  private moveFocus(next: Date): void {
    const iso = toIso(next);
    this.focusedIso = iso;
    if (next.getFullYear() !== this.view.getFullYear() || next.getMonth() !== this.view.getMonth()) {
      this.view = new Date(next.getFullYear(), next.getMonth(), 1);
    }
    this.pendingFocus = true;
  }

  private shiftView(months: number): void {
    const current = fromYmd(parseIso(this.focusedIso)!);
    this.moveFocus(addMonths(current, months));
  }

  private onGridKeydown(event: KeyboardEvent): void {
    const current = fromYmd(parseIso(this.focusedIso)!);
    const start = this.weekStart;
    let next: Date | undefined;
    switch (event.key) {
      case 'ArrowRight':
        next = addDays(current, 1);
        break;
      case 'ArrowLeft':
        next = addDays(current, -1);
        break;
      case 'ArrowDown':
        next = addDays(current, 7);
        break;
      case 'ArrowUp':
        next = addDays(current, -7);
        break;
      case 'Home':
        next = addDays(current, -((current.getDay() - start + 7) % 7));
        break;
      case 'End':
        next = addDays(current, 6 - ((current.getDay() - start + 7) % 7));
        break;
      case 'PageUp':
        next = addMonths(current, event.shiftKey ? -12 : -1);
        break;
      case 'PageDown':
        next = addMonths(current, event.shiftKey ? 12 : 1);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        void this.pick(this.focusedIso);
        return;
      default:
        return;
    }
    event.preventDefault();
    this.moveFocus(next);
  }

  private async pick(iso: string): Promise<void> {
    if (!this.isAvailable(iso)) return;
    await this.setValueFromAgent(iso); // same path a person's pick and an agent's fill share
    this.close();
    this.trigger?.focus();
  }

  private clear(): void {
    this.value = '';
    void this.validate();
    this.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    this.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    this.close();
    this.trigger?.focus();
  }

  private goToday(): void {
    this.moveFocus(new Date());
  }

  // ---------------------------------------------------------------- render

  private renderIcon(name: 'calendar' | 'prev' | 'next' | 'prev-year' | 'next-year'): TemplateResult {
    const paths = {
      calendar:
        'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
      prev: 'M15 18l-6-6 6-6',
      next: 'M9 18l6-6-6-6',
      'prev-year': 'M11 17l-5-5 5-5M18 17l-5-5 5-5',
      'next-year': 'M13 17l5-5-5-5M6 17l5-5-5-5',
    };
    return html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${paths[name]} /></svg>`;
  }

  private renderGrid(): TemplateResult {
    const start = this.weekStart;
    const first = new Date(this.view.getFullYear(), this.view.getMonth(), 1);
    const offset = (first.getDay() - start + 7) % 7;
    const gridStart = addDays(first, -offset);
    const today = todayIso();
    const weeks: Date[][] = [];
    for (let w = 0; w < 6; w++) {
      const row: Date[] = [];
      for (let d = 0; d < 7; d++) row.push(addDays(gridStart, w * 7 + d));
      weeks.push(row);
      // Stop once a full week lies past the month (keeps 5 rows when 6 aren't needed).
      const last = row[6]!;
      if (last.getMonth() !== this.view.getMonth() && last > first && w >= 3) {
        if (new Date(last.getFullYear(), last.getMonth(), last.getDate() - 6).getMonth() !== this.view.getMonth()) {
          weeks.pop();
        }
        break;
      }
    }
    const headers = Array.from({ length: 7 }, (_, i) => (start + i) % 7);

    return html`
      <table role="grid" aria-labelledby="cal-label">
        <thead>
          <tr>
            ${headers.map(
              (dow) => html`<th scope="col" abbr=${this.weekdayName(dow, 'long')}>${this.weekdayName(dow, 'short')}</th>`,
            )}
          </tr>
        </thead>
        <tbody @keydown=${this.onGridKeydown}>
          ${weeks.map(
            (row) => html`<tr>
              ${row.map((date) => {
                const iso = toIso(date);
                const outside = date.getMonth() !== this.view.getMonth();
                const unavailable = !this.isAvailable(iso);
                const selected = iso === this.value;
                return html`<td role="gridcell">
                  <button
                    type="button"
                    class="day ${outside ? 'outside' : ''} ${iso === today ? 'today' : ''}"
                    part="day"
                    data-iso=${iso}
                    tabindex=${iso === this.focusedIso ? '0' : '-1'}
                    aria-selected=${selected ? 'true' : nothing}
                    aria-disabled=${unavailable ? 'true' : nothing}
                    aria-label=${this.longDate(iso)}
                    @click=${() => this.pick(iso)}
                    @focus=${() => {
                      this.focusedIso = iso;
                    }}
                  >
                    ${date.getDate()}
                  </button>
                </td>`;
              })}
            </tr>`,
          )}
        </tbody>
      </table>
    `;
  }

  protected override renderControl(): TemplateResult {
    const shown = this.displayValue;
    return html`
      <button
        id="control"
        class="control"
        part="control"
        type="button"
        popovertarget="wmcp-cal"
        aria-haspopup="dialog"
        aria-expanded=${this.open ? 'true' : 'false'}
        aria-invalid=${this.error ? 'true' : 'false'}
        aria-describedby=${this.describedBy ?? nothing}
        ?disabled=${this.disabled}
      >
        ${shown
          ? html`<span class="value"><span class="sr-only">Change date, </span>${shown}</span>`
          : html`<span class="placeholder">${this.placeholder || 'Pick a date'}</span>`}
        ${this.renderIcon('calendar')}
      </button>
      <div
        id="wmcp-cal"
        class="panel"
        part="panel"
        popover="auto"
        role="dialog"
        aria-label=${`Choose ${this.label || 'a date'}`}
        @toggle=${this.onToggle}
      >
        <div class="header">
          <button type="button" class="nav" aria-label="Previous year" @click=${() => this.shiftView(-12)}>${this.renderIcon('prev-year')}</button>
          <button type="button" class="nav" aria-label="Previous month" @click=${() => this.shiftView(-1)}>${this.renderIcon('prev')}</button>
          <h2 id="cal-label" aria-live="polite">${this.monthLabel(this.view)}</h2>
          <button type="button" class="nav" aria-label="Next month" @click=${() => this.shiftView(1)}>${this.renderIcon('next')}</button>
          <button type="button" class="nav" aria-label="Next year" @click=${() => this.shiftView(12)}>${this.renderIcon('next-year')}</button>
        </div>
        ${this.renderGrid()}
        <div class="footer">
          <button type="button" class="link" @click=${this.goToday}>Today</button>
          <button type="button" class="link" @click=${this.clear}>Clear</button>
        </div>
      </div>
    `;
  }
}
