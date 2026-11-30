import { fixture, html, expect } from '@open-wc/testing';
import { z } from 'zod';
import { defineComponents } from './register.js';
import { installFakeAgent, type FakeAgent } from './testing.js';
import type { WmcpInput } from './elements/input.js';
import type { WmcpButton } from './elements/button.js';
import type { WmcpToast } from './elements/toast.js';
import type { WmcpDialog } from './elements/dialog.js';

/**
 * The spec-facing identity of every tool webmcpui registers: kebab-case
 * names, outcome verbs, titles, annotations, output schemas, and a result
 * shape the agent can branch on. Element suites prove each element's own
 * behaviour; this one pins the cross-cutting contract.
 */
before(() => defineComponents());

let agent: FakeAgent;
before(() => {
  agent = installFakeAgent();
});

describe('tool identity', () => {
  it('names tools in kebab-case and sanitizes invalid name attributes', async () => {
    const el = await fixture<WmcpInput>(
      html`<wmcp-input name="user[email]" label="Email" expose></wmcp-input>`,
    );
    expect(el.resolvedToolName).to.equal('fill-user-email');
    expect(await agent.get('fill-user-email')).to.exist;
  });

  it('uses the label as the title', async () => {
    await fixture<WmcpInput>(
      html`<wmcp-input name="email" label="Work email" expose></wmcp-input>`,
    );
    const tool = await agent.get('fill-email');
    expect(tool!.title).to.equal('Work email');
  });

  it('re-registers when the label changes', async () => {
    const el = await fixture<WmcpInput>(
      html`<wmcp-input name="city" label="City" expose></wmcp-input>`,
    );
    el.label = 'Town';
    await el.updateComplete;
    const tool = await agent.get('fill-city');
    expect(tool!.title).to.equal('Town');
    expect(tool!.description).to.contain('Town');
  });

  it('declares an outputSchema describing the result object', async () => {
    await fixture<WmcpInput>(
      html`<wmcp-input name="zip" label="ZIP" expose></wmcp-input>`,
    );
    const tool = await agent.get('fill-zip');
    const schema = tool!.outputSchema as any;
    expect(schema.type).to.equal('object');
    expect(schema.required).to.include.members(['ok', 'message']);
    expect(schema.properties.value.type).to.equal('string');
    expect(schema.properties.valid.type).to.equal('boolean');
  });

  it('names a submit button by outcome and marks it consequential', async () => {
    const form = await fixture<HTMLFormElement>(html`
      <form @submit=${(e: Event) => e.preventDefault()}>
        <wmcp-button name="book" type="submit" expose>Book</wmcp-button>
      </form>
    `);
    const button = form.querySelector<WmcpButton>('wmcp-button')!;
    expect(button.resolvedToolName).to.equal('submit-book');
    const tool = await agent.get('submit-book');
    expect(tool!.description).to.contain('Submit the form');
    expect(tool!.title).to.equal('Book');
    expect(tool!.annotations?.consequentialHint).to.be.true;
  });

  it('leaves a plain button non-consequential unless the attribute is set', async () => {
    await fixture<WmcpButton>(
      html`<wmcp-button name="save" expose>Save</wmcp-button>`,
    );
    expect((await agent.get('click-save'))!.annotations?.consequentialHint).to.not.equal(true);

    await fixture<WmcpButton>(
      html`<wmcp-button name="delete" consequential expose>Delete</wmcp-button>`,
    );
    expect((await agent.get('click-delete'))!.annotations?.consequentialHint).to.be.true;
  });

  it('marks the toast reader read-only', async () => {
    await fixture<WmcpToast>(html`<wmcp-toast expose></wmcp-toast>`);
    const tool = await agent.get('read-notifications');
    expect(tool!.annotations?.readOnlyHint).to.be.true;
    expect(tool!.title).to.equal('Notifications');
  });

  it('honours the consequential attribute on any exposable element', async () => {
    await fixture<WmcpDialog>(
      html`<wmcp-dialog name="pay" label="Pay now" consequential expose></wmcp-dialog>`,
    );
    expect((await agent.get('open-pay'))!.annotations?.consequentialHint).to.be.true;
  });
});

describe('tool results', () => {
  it('returns ok/message/detail objects, parsed through the host', async () => {
    await fixture<WmcpInput>(
      html`<wmcp-input name="nick" label="Nickname" expose></wmcp-input>`,
    );
    const result = await agent.call<Record<string, unknown>>('fill-nick', { value: 'ada' });
    expect(result).to.deep.equal({
      ok: true,
      message: 'Set "Nickname" to "ada".',
      field: 'Nickname',
      value: 'ada',
      valid: true,
    });
  });

  it('reports a validation failure as ok:false with the reason, not a throw', async () => {
    const el = await fixture<WmcpInput>(
      html`<wmcp-input name="mail" label="Mail" expose></wmcp-input>`,
    );
    el.schema = z.email('Enter a valid email');
    const result = await agent.call<Record<string, unknown>>('fill-mail', { value: 'nope' });
    expect(result.ok).to.be.false;
    expect(result.error).to.equal('Enter a valid email');
    expect(result.valid).to.be.false;
    expect(result.value).to.equal('nope');
  });

  it('validates a number input as a number', async () => {
    const el = await fixture<WmcpInput>(
      html`<wmcp-input name="qty" label="Quantity" type="number" expose></wmcp-input>`,
    );
    el.schema = z.number().int().min(1).max(10);
    const good = await agent.call<Record<string, unknown>>('fill-qty', { value: 4 });
    expect(good.ok, good.message as string).to.be.true;
    const bad = await agent.call<Record<string, unknown>>('fill-qty', { value: 40 });
    expect(bad.ok).to.be.false;
  });

  it('fires toolactivated on the host when a tool runs', async () => {
    await fixture<WmcpInput>(html`<wmcp-input name="ping" expose></wmcp-input>`);
    const activated: string[] = [];
    const listener = (e: Event) => {
      activated.push((e as { toolName?: string }).toolName ?? '');
    };
    agent.modelContext.addEventListener('toolactivated', listener);
    await agent.call('fill-ping', { value: 'x' });
    agent.modelContext.removeEventListener('toolactivated', listener);
    expect(activated).to.include('fill-ping');
  });
});
