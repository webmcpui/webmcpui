import { fixture, html, expect } from '@open-wc/testing';
import { z } from 'zod';
import { defineComponents } from '../register.js';
import { installFakeAgent, type FakeAgent } from '../testing.js';
import type { WmcpForm } from './form.js';
import type { WmcpInput } from './input.js';
import type { FormToolResult } from '@webmcpui/webmcp/forms';

before(() => defineComponents());

let agent: FakeAgent;
before(() => {
  agent = installFakeAgent();
});

const BOOKING = html`
  <wmcp-form name="booking" label="Book a table" expose>
    <form @submit=${(e: Event) => e.preventDefault()}>
      <wmcp-input name="email" label="Email" type="email" required></wmcp-input>
      <wmcp-select name="party" label="Party size">
        <option value="2">2 guests</option>
        <option value="4">4 guests</option>
      </wmcp-select>
      <wmcp-checkbox name="window" label="Window seat"></wmcp-checkbox>
      <label>Notes <input name="notes" type="text" /></label>
      <wmcp-button type="submit">Book</wmcp-button>
    </form>
  </wmcp-form>
`;

describe('<wmcp-form>', () => {
  it('registers one tool for the whole form, with the controls as properties', async () => {
    const el = await fixture<WmcpForm>(BOOKING);
    expect(el.resolvedToolName).to.equal('fill-booking');
    const tool = await agent.get('fill-booking');
    expect(tool, 'registered').to.exist;
    expect(tool!.title).to.equal('Book a table');
    expect(tool!.description).to.contain('review and submit');
    expect(tool!.annotations?.consequentialHint).to.not.equal(true);

    const schema = tool!.inputSchema as any;
    expect(Object.keys(schema.properties)).to.deep.equal(['email', 'party', 'window', 'notes']);
    // <wmcp-*> controls contribute their own parameter schema…
    expect(schema.properties.email).to.deep.include({ type: 'string', description: 'Email' });
    expect(schema.properties.party.enum).to.deep.equal(['2', '4']);
    expect(schema.properties.window.type).to.equal('boolean');
    // …and native controls get Chrome's mapping (label text as description).
    expect(schema.properties.notes).to.deep.equal({ type: 'string', description: 'Notes' });
    expect(schema.required).to.deep.equal(['email']);
    expect((tool!.outputSchema as any).required).to.include('submitted');
  });

  it('fills every control through its own validation path and does not submit by default', async () => {
    const el = await fixture<WmcpForm>(BOOKING);
    let submits = 0;
    el.form!.addEventListener('submit', () => {
      submits += 1;
    });
    const result = await agent.call<FormToolResult>('fill-booking', {
      email: 'ada@example.com',
      party: '4',
      window: true,
      notes: 'birthday',
    });
    expect(result.ok, result.message).to.be.true;
    expect(result.submitted).to.be.false;
    expect(result.filled).to.deep.equal({
      email: 'ada@example.com',
      party: '4',
      window: true,
      notes: 'birthday',
    });
    const email = el.querySelector<WmcpInput>('wmcp-input')!;
    expect(email.value).to.equal('ada@example.com');
    expect((el.querySelector('wmcp-select') as any).value).to.equal('4');
    expect((el.querySelector('wmcp-checkbox') as any).checked).to.be.true;
    expect((el.querySelector('input[name="notes"]') as HTMLInputElement).value).to.equal('birthday');
    expect(submits).to.equal(0);
    expect(el.form!.hasAttribute('tool-form-active')).to.be.true;
    expect(el.agentActive, 'agent-active is cleared after the call').to.be.false;
  });

  it('reports a Standard Schema failure on a wmcp control as ok:false with the field named', async () => {
    const el = await fixture<WmcpForm>(BOOKING);
    const email = el.querySelector<WmcpInput>('wmcp-input')!;
    email.schema = z.email('Enter a valid email');
    const result = await agent.call<FormToolResult>('fill-booking', { email: 'nope' });
    expect(result.ok).to.be.false;
    expect(result.invalid).to.deep.equal([{ name: 'email', message: 'Enter a valid email' }]);
    expect(result.submitted).to.be.false;
  });

  it('submits when auto-submit is set, names the tool by outcome, and marks it consequential', async () => {
    const el = await fixture<WmcpForm>(html`
      <wmcp-form name="search" label="Search" auto-submit expose>
        <form @submit=${(e: Event) => e.preventDefault()}>
          <wmcp-input name="q" label="Query" required></wmcp-input>
          <wmcp-button type="submit">Go</wmcp-button>
        </form>
      </wmcp-form>
    `);
    expect(el.resolvedToolName).to.equal('submit-search');
    const tool = await agent.get('submit-search');
    expect(tool!.annotations?.consequentialHint).to.be.true;
    expect(tool!.description).to.contain('submit');
    let submits = 0;
    el.form!.addEventListener('submit', () => {
      submits += 1;
    });
    const result = await agent.call<FormToolResult>('submit-search', { q: 'tables' });
    expect(result.ok, result.message).to.be.true;
    expect(result.submitted).to.be.true;
    expect(submits).to.equal(1);
  });

  it('refuses to auto-submit while a required wmcp control is empty', async () => {
    const el = await fixture<WmcpForm>(html`
      <wmcp-form name="signup" auto-submit expose>
        <form @submit=${(e: Event) => e.preventDefault()}>
          <wmcp-input name="email" label="Email" required></wmcp-input>
          <wmcp-input name="nick" label="Nickname"></wmcp-input>
          <wmcp-button type="submit">Join</wmcp-button>
        </form>
      </wmcp-form>
    `);
    let submits = 0;
    el.form!.addEventListener('submit', () => {
      submits += 1;
    });
    const result = await agent.call<FormToolResult>('submit-signup', { nick: 'ada' });
    expect(result.ok).to.be.false;
    expect(result.invalid.map((i) => i.name)).to.deep.equal(['email']);
    expect(submits).to.equal(0);
  });

  it("takes toolname / tooldescription / toolautosubmit from the form when present (Chrome's vocabulary)", async () => {
    const el = await fixture<WmcpForm>(html`
      <wmcp-form expose>
        <form toolname="createSupportRequest" tooldescription="Submits a request for customer support." toolautosubmit
          @submit=${(e: Event) => e.preventDefault()}>
          <input name="subject" />
        </form>
      </wmcp-form>
    `);
    expect(el.resolvedToolName).to.equal('createSupportRequest');
    const tool = await agent.get('createSupportRequest');
    expect(tool!.description).to.equal('Submits a request for customer support.');
    expect(tool!.annotations?.consequentialHint).to.be.true;
  });

  it('re-registers with a new schema when controls are added', async () => {
    const el = await fixture<WmcpForm>(html`
      <wmcp-form name="grow" expose>
        <form><input name="a" /></form>
      </wmcp-form>
    `);
    expect(Object.keys(((await agent.get('fill-grow'))!.inputSchema as any).properties)).to.deep.equal(['a']);
    const b = document.createElement('input');
    b.name = 'b';
    el.form!.append(b);
    await new Promise((r) => setTimeout(r, 0));
    expect(Object.keys(((await agent.get('fill-grow'))!.inputSchema as any).properties)).to.deep.equal(['a', 'b']);
  });

  it('unregisters on disconnect', async () => {
    const el = await fixture<WmcpForm>(html`
      <wmcp-form name="bye" expose><form><input name="a" /></form></wmcp-form>
    `);
    expect(await agent.get('fill-bye')).to.exist;
    el.remove();
    expect(await agent.get('fill-bye')).to.be.undefined;
  });

  it('is a plain container with no tool when expose is off', async () => {
    await fixture<WmcpForm>(html`
      <wmcp-form name="quiet"><form><input name="a" /></form></wmcp-form>
    `);
    expect(await agent.get('fill-quiet')).to.be.undefined;
  });
});
