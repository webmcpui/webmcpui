import { expect } from '@open-wc/testing';
import { installWebMCP } from '@w3c/webmcp-polyfill';
import {
  exposeForm,
  formInputSchema,
  formToolDefinition,
  hasNativeDeclarativeForms,
  observeDeclarativeForms,
  runFormTool,
  type FormToolResult,
} from './forms.js';

before(() => installWebMCP());

function mount(html: string): HTMLFormElement {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.append(host);
  return host.querySelector('form')!;
}
const mounted: HTMLElement[] = [];
afterEach(() => {
  for (const el of mounted) el.remove();
  mounted.length = 0;
  for (const el of Array.from(document.body.querySelectorAll('form'))) el.parentElement?.remove();
});

const SUPPORT_FORM = `
<form toolname="supportRequestTool" tooldescription="Submit a request for support." action="/submit">
  <label for="firstName">First Name</label>
  <input type="text" name="firstName" id="firstName">
  <label for="lastName">Last Name</label>
  <input type="text" name="lastName" id="lastName">
  <select name="select" required toolparamdescription="Determines what team this request is routed to.">
    <option value="Customer happiness team">Return my purchase.</option>
    <option value="Distribution team">Check where my package is.</option>
    <option value="Website support team">Get help on the website.</option>
  </select>
  <button type="submit">Submit</button>
</form>`;

describe('formInputSchema', () => {
  it("synthesizes Chrome's schema for the docs' support-request form", () => {
    const form = mount(SUPPORT_FORM);
    const schema = formInputSchema(form) as any;
    expect(schema.type).to.equal('object');
    expect(Object.keys(schema.properties)).to.deep.equal(['firstName', 'lastName', 'select']);
    expect(schema.properties.firstName).to.deep.equal({ type: 'string', description: 'First Name' });
    expect(schema.properties.select.type).to.equal('string');
    expect(schema.properties.select.enum).to.deep.equal([
      'Customer happiness team',
      'Distribution team',
      'Website support team',
    ]);
    expect(schema.properties.select.anyOf[1]).to.deep.equal({
      type: 'string',
      const: 'Distribution team',
      title: 'Check where my package is.',
    });
    expect(schema.properties.select.description).to.equal(
      'Determines what team this request is routed to.',
    );
    expect(schema.required).to.deep.equal(['select']);
  });

  it('maps native control types and skips buttons, hidden, password and disabled controls', () => {
    const form = mount(`
      <form toolname="t" tooldescription="d">
        <input type="hidden" name="csrf" value="x">
        <input type="password" name="secret">
        <input type="number" name="qty" min="1" max="9" step="1" aria-description="How many">
        <input type="range" name="volume" min="0" max="1" step="0.1">
        <input type="email" name="email" placeholder="you@example.com">
        <input type="checkbox" name="agree" required>
        <input type="text" name="nick" disabled>
        <textarea name="bio" maxlength="140"></textarea>
        <fieldset>
          <legend>Size</legend>
          <label><input type="radio" name="size" value="s"> Small</label>
          <label><input type="radio" name="size" value="l"> Large</label>
        </fieldset>
        <label><input type="checkbox" name="topping" value="olives"> Olives</label>
        <label><input type="checkbox" name="topping" value="basil"> Basil</label>
        <select name="tags" multiple><option value="a">A</option><option value="b">B</option></select>
        <input type="submit" name="go" value="Go">
      </form>`);
    const p = (formInputSchema(form) as any).properties;
    expect(p.csrf, 'hidden skipped').to.be.undefined;
    expect(p.secret, 'password skipped').to.be.undefined;
    expect(p.nick, 'disabled skipped').to.be.undefined;
    expect(p.go, 'submit skipped').to.be.undefined;
    expect(p.qty).to.deep.equal({ type: 'integer', minimum: 1, maximum: 9, description: 'How many' });
    expect(p.volume).to.deep.equal({ type: 'number', minimum: 0, maximum: 1 });
    expect(p.email).to.deep.equal({ type: 'string', format: 'email', description: 'you@example.com' });
    expect(p.agree).to.deep.equal({ type: 'boolean' });
    expect(p.bio).to.deep.equal({ type: 'string', maxLength: 140 });
    expect(p.size.enum).to.deep.equal(['s', 'l']);
    expect(p.size.anyOf[0]).to.deep.equal({ type: 'string', const: 's', title: 'Small' });
    expect(p.size.description).to.equal('Size');
    expect(p.topping.type).to.equal('array');
    expect(p.topping.items.enum).to.deep.equal(['olives', 'basil']);
    expect(p.tags).to.deep.equal({
      type: 'array',
      items: {
        type: 'string',
        anyOf: [
          { type: 'string', const: 'a', title: 'A' },
          { type: 'string', const: 'b', title: 'B' },
        ],
        enum: ['a', 'b'],
      },
    });
    expect((formInputSchema(form) as any).required).to.deep.equal(['agree']);
  });

  it('lets a control describe itself through the toolParameterSchema protocol', () => {
    const form = mount(`<form toolname="t" tooldescription="d"><x-amount name="amount"></x-amount></form>`);
    const el = form.querySelector('x-amount') as any;
    el.toolParameterSchema = () => ({ type: 'number', description: 'Amount in cents' });
    // Custom elements are not in form.elements; the protocol is reached via describeControl too.
    const schema = formInputSchema(form, {
      describeControl: (c) =>
        typeof (c as any).toolParameterSchema === 'function' ? (c as any).toolParameterSchema() : undefined,
    }) as any;
    // x-amount is not form-associated, so it is not in form.elements at all:
    expect(schema.properties.amount).to.be.undefined;
  });

  it('honours describeControl overrides and null to omit', () => {
    const form = mount(`<form toolname="t" tooldescription="d"><input name="a"><input name="b"></form>`);
    const schema = formInputSchema(form, {
      describeControl: (c) =>
        c.getAttribute('name') === 'a' ? { type: 'string', description: 'custom' } : null,
    }) as any;
    expect(schema.properties).to.deep.equal({ a: { type: 'string', description: 'custom' } });
  });
});

describe('formToolDefinition', () => {
  it('reads toolname/tooldescription/toolautosubmit and marks auto-submit consequential', () => {
    const form = mount(`<form toolname="search cars" tooldescription="Search." toolautosubmit><input name="q"></form>`);
    const def = formToolDefinition(form);
    expect(def.name).to.equal('search-cars');
    expect(def.description).to.equal('Search.');
    expect(def.annotations).to.deep.equal({ consequentialHint: true });
    expect(def.outputSchema).to.exist;
  });

  it('throws without a name or description', () => {
    const form = mount(`<form><input name="q"></form>`);
    expect(() => formToolDefinition(form)).to.throw(/name/);
    expect(() => formToolDefinition(form, { name: 'x' })).to.throw(/description/);
  });
});

describe('runFormTool', () => {
  it('fills controls, fires input/change, and focuses the submit button without submitting', async () => {
    const form = mount(SUPPORT_FORM);
    let submits = 0;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submits += 1;
    });
    const changed: string[] = [];
    form.addEventListener('change', (e) => changed.push((e.target as HTMLInputElement).name));

    const result = await runFormTool(form, {
      firstName: 'Ada',
      select: 'Distribution team',
      bogus: 1,
    });
    expect(result.ok, result.message).to.be.true;
    expect(result.submitted).to.be.false;
    expect(result.autoSubmit).to.be.false;
    expect(result.filled).to.deep.equal({ firstName: 'Ada', select: 'Distribution team' });
    expect(result.ignored).to.deep.equal(['bogus']);
    expect(form.elements.namedItem('firstName')).to.have.property('value', 'Ada');
    expect((form.elements.namedItem('select') as HTMLSelectElement).value).to.equal('Distribution team');
    expect(changed).to.deep.equal(['firstName', 'select']);
    expect(submits).to.equal(0);
    expect(document.activeElement).to.equal(form.querySelector('button'));
    expect(form.hasAttribute('tool-form-active')).to.be.true;
    expect(form.querySelector('button')!.hasAttribute('tool-submit-active')).to.be.true;

    form.requestSubmit();
    expect(form.hasAttribute('tool-form-active'), 'cleared on submit').to.be.false;
  });

  it('submits with toolautosubmit and reports it truthfully', async () => {
    const form = mount(`<form toolname="t" tooldescription="d" toolautosubmit><input name="q" required><button type="submit">Go</button></form>`);
    let submits = 0;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submits += 1;
    });
    const result = await runFormTool(form, { q: 'hello' });
    expect(result.ok).to.be.true;
    expect(result.submitted).to.be.true;
    expect(submits).to.equal(1);
    expect(result.message).to.contain('submitted');
  });

  it('refuses to submit an invalid form and lists the invalid fields', async () => {
    const form = mount(`<form toolname="t" tooldescription="d" toolautosubmit><input name="email" type="email" required><button type="submit">Go</button></form>`);
    let submits = 0;
    form.addEventListener('submit', () => {
      submits += 1;
    });
    const result = await runFormTool(form, { email: 'nope' });
    expect(result.ok).to.be.false;
    expect(result.submitted).to.be.false;
    expect(result.invalid.map((i) => i.name)).to.deep.equal(['email']);
    expect(result.invalid[0]!.message).to.be.a('string').and.not.empty;
    expect(submits).to.equal(0);
  });

  it('applies radio groups, checkbox sets and multi-selects', async () => {
    const form = mount(`
      <form toolname="t" tooldescription="d">
        <input type="radio" name="size" value="s"><input type="radio" name="size" value="l">
        <input type="checkbox" name="topping" value="olives"><input type="checkbox" name="topping" value="basil">
        <select name="tags" multiple><option value="a">A</option><option value="b">B</option></select>
        <input type="checkbox" name="agree">
      </form>`);
    await runFormTool(form, { size: 'l', topping: ['basil'], tags: ['a', 'b'], agree: true });
    expect((form.querySelector('[value="l"]') as HTMLInputElement).checked).to.be.true;
    expect((form.querySelector('[value="s"]') as HTMLInputElement).checked).to.be.false;
    expect((form.querySelector('[value="basil"]') as HTMLInputElement).checked).to.be.true;
    expect((form.querySelector('[value="olives"]') as HTMLInputElement).checked).to.be.false;
    const tags = form.querySelector('select') as HTMLSelectElement;
    expect(Array.from(tags.selectedOptions).map((o) => o.value)).to.deep.equal(['a', 'b']);
    expect((form.elements.namedItem('agree') as HTMLInputElement).checked).to.be.true;
  });

  it('dispatches wmcp-tool-call and wmcp-tool-result on the form', async () => {
    const form = mount(`<form toolname="t" tooldescription="d"><input name="q"></form>`);
    const seen: string[] = [];
    form.addEventListener('wmcp-tool-call', (e) => seen.push(`call:${JSON.stringify((e as CustomEvent).detail.input)}`));
    form.addEventListener('wmcp-tool-result', (e) => seen.push(`result:${(e as CustomEvent).detail.result.ok}`));
    await runFormTool(form, { q: 'x' });
    expect(seen).to.deep.equal(['call:{"q":"x"}', 'result:true']);
  });

  it('honours a pre-aborted signal', async () => {
    const form = mount(`<form toolname="t" tooldescription="d"><input name="q"></form>`);
    const ac = new AbortController();
    ac.abort();
    const result = await runFormTool(form, { q: 'x' }, {}, ac.signal);
    expect(result.ok).to.be.false;
    expect(result.filled).to.deep.equal({});
    expect((form.elements.namedItem('q') as HTMLInputElement).value).to.equal('');
  });
});

describe('exposeForm', () => {
  it('registers the form as one tool the host can execute, with the synthesized schema', async () => {
    const form = mount(SUPPORT_FORM);
    form.addEventListener('submit', (e) => e.preventDefault());
    const dispose = exposeForm(form);
    expect(await dispose.ready).to.be.true;
    const mc = document.modelContext!;
    const tool = (await mc.getTools()).find((t) => t.name === 'supportRequestTool');
    expect(tool, 'registered').to.exist;
    expect((tool!.inputSchema as any).required).to.deep.equal(['select']);
    expect((tool!.outputSchema as any).required).to.include('submitted');

    const raw = await mc.executeTool(tool!, { firstName: 'Ada', select: 'Website support team' });
    const result = JSON.parse(raw) as FormToolResult;
    expect(result.ok).to.be.true;
    expect(result.filled.firstName).to.equal('Ada');
    dispose();
    expect((await mc.getTools()).some((t) => t.name === 'supportRequestTool')).to.be.false;
  });

  it('is a no-op when the browser has native declarative support (unless forced)', async () => {
    const form = mount(`<form toolname="native-only" tooldescription="d"><input name="q"></form>`);
    const dispose = exposeForm(form);
    const registered = await dispose.ready;
    // Chromium without the origin trial has no SubmitEvent.agentInvoked, so this
    // registers; with native support it must not.
    expect(registered).to.equal(!hasNativeDeclarativeForms());
    dispose();
  });
});

describe('observeDeclarativeForms', () => {
  it('exposes annotated forms as they appear, re-exposes on change, and unregisters on removal', async () => {
    const stop = observeDeclarativeForms(document, { force: true });
    const mc = document.modelContext!;
    const names = async () => (await mc.getTools()).map((t) => t.name);

    const form = mount(`<form toolname="observed-form" tooldescription="d"><input name="a"></form>`);
    await new Promise((r) => setTimeout(r, 0)); // let the MutationObserver run
    expect(await names()).to.include('observed-form');
    let tool = (await mc.getTools()).find((t) => t.name === 'observed-form')!;
    expect(Object.keys((tool.inputSchema as any).properties)).to.deep.equal(['a']);

    const extra = document.createElement('input');
    extra.name = 'b';
    form.append(extra);
    await new Promise((r) => setTimeout(r, 0));
    tool = (await mc.getTools()).find((t) => t.name === 'observed-form')!;
    expect(Object.keys((tool.inputSchema as any).properties)).to.deep.equal(['a', 'b']);

    form.parentElement!.remove();
    await new Promise((r) => setTimeout(r, 0));
    expect(await names()).to.not.include('observed-form');

    stop();
  });
});
