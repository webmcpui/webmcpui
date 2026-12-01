import { fixture, html, expect, oneEvent } from '@open-wc/testing';
import { defineComponents } from '../register.js';
import { installFakeAgent, type FakeAgent } from '../testing.js';
import type { WmcpDatePicker } from './date-picker.js';
import type { WmcpToolResult } from '../tool-result.js';

before(() => defineComponents());

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
/** The next date (from tomorrow on) that falls on `dow` (0 = Sunday). */
const nextDow = (dow: number) => {
  let d = addDays(new Date(), 1);
  while (d.getDay() !== dow) d = addDays(d, 1);
  return d;
};

const trigger = (el: WmcpDatePicker) =>
  el.shadowRoot!.querySelector<HTMLButtonElement>('#control')!;
const panel = (el: WmcpDatePicker) => el.shadowRoot!.querySelector<HTMLElement>('.panel')!;
const day = (el: WmcpDatePicker, date: string) =>
  el.shadowRoot!.querySelector<HTMLButtonElement>(`.day[data-iso="${date}"]`);
const heading = (el: WmcpDatePicker) => el.shadowRoot!.querySelector('#cal-label')!.textContent!.trim();

async function open(el: WmcpDatePicker): Promise<void> {
  trigger(el).click();
  await el.updateComplete;
  await new Promise((r) => setTimeout(r, 0));
}

describe('<wmcp-date-picker>', () => {
  describe('rendering', () => {
    it('renders a labelled trigger that reads as a text field, with a placeholder', async () => {
      const el = await fixture<WmcpDatePicker>(
        html`<wmcp-date-picker label="Date" name="date"></wmcp-date-picker>`,
      );
      const t = trigger(el);
      expect(t.getAttribute('aria-haspopup')).to.equal('dialog');
      expect(t.getAttribute('aria-expanded')).to.equal('false');
      expect(t.textContent).to.contain('Pick a date');
      expect(el.shadowRoot!.querySelector('label')!.getAttribute('for')).to.equal('control');
    });

    it('shows the value as a readable date and keeps the ISO value for the form', async () => {
      const form = await fixture<HTMLFormElement>(html`
        <form><wmcp-date-picker label="Date" name="date" value="2026-12-25"></wmcp-date-picker></form>
      `);
      const el = form.querySelector('wmcp-date-picker') as WmcpDatePicker;
      await el.updateComplete;
      expect(el.displayValue).to.match(/Dec/);
      expect(trigger(el).textContent).to.contain('25');
      expect(new FormData(form).get('date')).to.equal('2026-12-25');
    });
  });

  describe('calendar', () => {
    it('opens on click, focuses today, and lists the days of the month as a grid', async () => {
      const el = await fixture<WmcpDatePicker>(html`<wmcp-date-picker label="Date"></wmcp-date-picker>`);
      await open(el);
      expect(el.open).to.be.true;
      expect(trigger(el).getAttribute('aria-expanded')).to.equal('true');
      expect(panel(el).getAttribute('role')).to.equal('dialog');
      expect(el.shadowRoot!.querySelector('table')!.getAttribute('role')).to.equal('grid');
      const today = iso(new Date());
      const cell = day(el, today)!;
      expect(cell.getAttribute('tabindex')).to.equal('0');
      expect(cell.classList.contains('today')).to.be.true;
      expect(el.shadowRoot!.activeElement).to.equal(cell);
      // Only one day is in the tab sequence.
      expect(el.shadowRoot!.querySelectorAll('.day[tabindex="0"]')).to.have.length(1);
    });

    it('moves the roving focus with the arrow keys and changes month with PageDown', async () => {
      const el = await fixture<WmcpDatePicker>(
        html`<wmcp-date-picker label="Date" value="2026-06-10"></wmcp-date-picker>`,
      );
      await open(el);
      const start = day(el, '2026-06-10')!;
      expect(el.shadowRoot!.activeElement).to.equal(start);
      expect(heading(el)).to.contain('June');

      start.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await el.updateComplete;
      expect(el.shadowRoot!.activeElement).to.equal(day(el, '2026-06-11'));

      day(el, '2026-06-11')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      await el.updateComplete;
      expect(el.shadowRoot!.activeElement).to.equal(day(el, '2026-06-18'));

      day(el, '2026-06-18')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));
      await el.updateComplete;
      expect(heading(el)).to.contain('July');
      expect(el.shadowRoot!.activeElement).to.equal(day(el, '2026-07-18'));

      day(el, '2026-07-18')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'PageUp', shiftKey: true, bubbles: true }),
      );
      await el.updateComplete;
      expect(heading(el)).to.contain('2025');
    });

    it('selects a day on click: sets the ISO value, fires input and change, closes, and refocuses the trigger', async () => {
      const el = await fixture<WmcpDatePicker>(
        html`<wmcp-date-picker label="Date" value="2026-06-10"></wmcp-date-picker>`,
      );
      await open(el);
      setTimeout(() => day(el, '2026-06-12')!.click());
      await oneEvent(el, 'change');
      await el.updateComplete;
      expect(el.value).to.equal('2026-06-12');
      expect(el.open).to.be.false;
      expect(el.shadowRoot!.activeElement).to.equal(trigger(el));
      expect(day(el, '2026-06-12')?.getAttribute('aria-selected')).to.equal('true');
    });

    it('selects with Enter from the keyboard', async () => {
      const el = await fixture<WmcpDatePicker>(
        html`<wmcp-date-picker label="Date" value="2026-06-10"></wmcp-date-picker>`,
      );
      await open(el);
      setTimeout(() =>
        day(el, '2026-06-10')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })),
      );
      await oneEvent(el, 'change');
      await el.updateComplete;
      expect(el.value).to.equal('2026-06-10');
      expect(el.open).to.be.false;
    });
  });

  describe('availability', () => {
    it('marks days outside min/max and on disabled weekdays as disabled and refuses them', async () => {
      const el = await fixture<WmcpDatePicker>(
        html`<wmcp-date-picker label="Date" value="2026-06-10" min="2026-06-05" max="2026-06-20" disabled-days="mon"></wmcp-date-picker>`,
      );
      await open(el);
      expect(day(el, '2026-06-04')!.getAttribute('aria-disabled')).to.equal('true');
      expect(day(el, '2026-06-21')!.getAttribute('aria-disabled')).to.equal('true');
      expect(day(el, '2026-06-08')!.getAttribute('aria-disabled'), 'a Monday').to.equal('true');
      expect(day(el, '2026-06-09')!.getAttribute('aria-disabled'), 'a Tuesday').to.be.null;
      day(el, '2026-06-08')!.click();
      await el.updateComplete;
      expect(el.value, 'disabled day not picked').to.equal('2026-06-10');
      expect(el.open).to.be.true;
      expect(el.unavailableReason('2026-06-08')).to.contain('Monday');
      expect(el.unavailableReason('2026-06-04')).to.contain('earliest');
      expect(el.unavailableReason('nope')).to.contain('YYYY-MM-DD');
    });

    it('reports a disallowed value as a validation error and an empty required value as missing', async () => {
      const el = await fixture<WmcpDatePicker>(
        html`<wmcp-date-picker label="Date" name="d" required disabled-dates="2026-06-10"></wmcp-date-picker>`,
      );
      expect(await el.validate()).to.be.false;
      expect(el.validationMessage).to.contain('required');
      el.value = '2026-06-10';
      expect(await el.validate()).to.be.false;
      expect(el.validationMessage).to.contain('not available');
      el.value = '2026-06-11';
      expect(await el.validate()).to.be.true;
    });
  });

  describe('WebMCP exposure', () => {
    let agent: FakeAgent;
    before(() => {
      agent = installFakeAgent();
    });

    it('publishes an ISO date parameter whose description carries the availability rules', async () => {
      await fixture<WmcpDatePicker>(
        html`<wmcp-date-picker label="Reservation date" name="date" min="2026-06-05" disabled-days="mon,tue" disabled-dates="2026-06-19" expose></wmcp-date-picker>`,
      );
      const tool = await agent.get('fill-date');
      expect(tool, 'registered').to.exist;
      const value = (tool!.inputSchema as any).properties.value;
      expect(value.type).to.equal('string');
      expect(value.format).to.equal('date');
      expect(value.description).to.contain('YYYY-MM-DD');
      expect(value.description).to.contain('Earliest 2026-06-05');
      expect(value.description).to.contain('Monday, Tuesday');
      expect(value.description).to.contain('2026-06-19');
      expect(tool!.title).to.equal('Reservation date');
    });

    it('lets an agent set an available date, exactly as a pick would', async () => {
      const el = await fixture<WmcpDatePicker>(
        html`<wmcp-date-picker label="Date" name="when" expose></wmcp-date-picker>`,
      );
      const target = iso(nextDow(5));
      const result = await agent.call<WmcpToolResult>('fill-when', { value: target });
      expect(result.ok, result.message).to.be.true;
      expect(result.value).to.contain(target);
      expect(el.value).to.equal(target);
      expect(el.displayValue).to.not.equal('');
    });

    it('refuses a closed day or a malformed date with the reason, and leaves the value alone', async () => {
      const el = await fixture<WmcpDatePicker>(
        html`<wmcp-date-picker label="Date" name="closed" value="2026-06-10" disabled-days="1" expose></wmcp-date-picker>`,
      );
      const monday = iso(nextDow(1));
      const refused = await agent.call<WmcpToolResult>('fill-closed', { value: monday });
      expect(refused.ok).to.be.false;
      expect(refused.error).to.contain('Monday');
      expect(refused.valid).to.be.false;

      const garbage = await agent.call<WmcpToolResult>('fill-closed', { value: 'next friday' });
      expect(garbage.ok).to.be.false;
      expect(garbage.error).to.contain('YYYY-MM-DD');
      // The control keeps the agent's attempt visible as invalid, like a typed bad value.
      expect(el.hasAttribute('invalid')).to.be.true;
    });

    it('re-registers when the availability rules change, so the description stays true', async () => {
      const el = await fixture<WmcpDatePicker>(
        html`<wmcp-date-picker label="Date" name="rules" expose></wmcp-date-picker>`,
      );
      expect(((await agent.get('fill-rules'))!.inputSchema as any).properties.value.description).to.not.contain('Sunday');
      el.disabledDays = 'sun';
      await el.updateComplete;
      expect(((await agent.get('fill-rules'))!.inputSchema as any).properties.value.description).to.contain('Sunday');
    });
  });
});
