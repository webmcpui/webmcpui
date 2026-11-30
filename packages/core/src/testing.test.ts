import { fixture, html, expect } from '@open-wc/testing';
import { defineComponents } from './register.js';
import { exposeTool } from '@webmcpui/webmcp';
import { installFakeAgent } from './testing.js';
import type { WmcpInput } from './elements/input.js';

before(() => defineComponents());

describe('installFakeAgent', () => {
  it('installs a spec-shaped host on document.modelContext', () => {
    const agent = installFakeAgent();
    expect(document.modelContext).to.exist;
    expect(agent.modelContext).to.equal(document.modelContext);
    expect(typeof agent.modelContext.registerTool).to.equal('function');
    expect(typeof agent.modelContext.getTools).to.equal('function');
    expect(typeof agent.modelContext.executeTool).to.equal('function');
    expect(agent.modelContext).to.be.instanceOf(EventTarget);
  });

  it('returns a handle to the same host when called again', () => {
    const a = installFakeAgent();
    const b = installFakeAgent();
    expect(a.modelContext).to.equal(b.modelContext);
  });

  it('lists a tool an exposed component registered, as a spec Tool snapshot', async () => {
    const agent = installFakeAgent();
    const el = await fixture<WmcpInput>(
      html`<wmcp-input name="email" label="Email" expose></wmcp-input>`,
    );
    const tool = await agent.get(el.resolvedToolName);
    expect(tool, 'registered').to.exist;
    expect(tool!.description).to.be.a('string').and.not.empty;
    expect((tool!.inputSchema as any).properties.value).to.exist;
    expect(tool!.origin).to.equal(location.origin);
    expect(tool!.source).to.equal(window);
  });

  it('registers a mounted component exactly once', async () => {
    const agent = installFakeAgent();
    const el = await fixture<WmcpInput>(
      html`<wmcp-input name="once" expose></wmcp-input>`,
    );
    const matches = (await agent.tools()).filter(
      (t) => t.name === el.resolvedToolName,
    );
    expect(matches).to.have.length(1);
  });

  it('unregisters when the component disconnects', async () => {
    const agent = installFakeAgent();
    const el = await fixture<WmcpInput>(
      html`<wmcp-input name="gone" expose></wmcp-input>`,
    );
    const name = el.resolvedToolName;
    expect(await agent.get(name)).to.exist;
    el.remove();
    expect(await agent.get(name)).to.be.undefined;
  });

  it('call() goes through executeTool and returns the parsed JSON result', async () => {
    const agent = installFakeAgent();
    const dispose = exposeTool({
      name: 'echo',
      description: 'Echo the input.',
      execute: (input) => ({ echoed: input }),
    });
    await dispose.ready;
    const result = await agent.call<{ echoed: unknown }>('echo', { a: 1 });
    expect(result).to.deep.equal({ echoed: { a: 1 } });
    dispose();
  });

  it('call() throws for an unknown tool', async () => {
    const agent = installFakeAgent();
    let error: unknown;
    try {
      await agent.call('does-not-exist');
    } catch (e) {
      error = e;
    }
    expect(error).to.be.instanceOf(Error);
    expect(String(error)).to.contain('does-not-exist');
  });

  it('fires toolchange on the host when a component registers and unregisters', async () => {
    const agent = installFakeAgent();
    let changes = 0;
    const onChange = () => {
      changes += 1;
    };
    agent.modelContext.addEventListener('toolchange', onChange);
    const el = await fixture<WmcpInput>(
      html`<wmcp-input name="watched" expose></wmcp-input>`,
    );
    await agent.tools();
    const afterRegister = changes;
    expect(afterRegister).to.be.greaterThan(0);
    el.remove();
    await agent.tools();
    expect(changes).to.be.greaterThan(afterRegister);
    agent.modelContext.removeEventListener('toolchange', onChange);
  });
});
