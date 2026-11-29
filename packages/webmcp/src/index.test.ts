import { expect } from '@open-wc/testing';
import { installWebMCP } from '@w3c/webmcp-polyfill';
import {
  exposeTool,
  getModelContext,
  isValidToolName,
  isWebMCPAvailable,
  sanitizeToolName,
  whenToolsReady,
} from './index.js';

/**
 * Hide the polyfill's `document.modelContext` for the duration of `fn`, so a
 * test can observe the no-host path. The polyfill defines the accessor on
 * `Document.prototype` as configurable and keeps its state per document, so
 * putting the descriptor back resumes the same host.
 */
async function withoutHost(fn: () => Promise<void> | void): Promise<void> {
  const proto = Document.prototype as object;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'modelContext');
  if (descriptor) delete (proto as { modelContext?: unknown }).modelContext;
  try {
    await fn();
  } finally {
    if (descriptor) Object.defineProperty(proto, 'modelContext', descriptor);
  }
}

const warnings: string[] = [];
const originalWarn = console.warn;
beforeEach(() => {
  warnings.length = 0;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(' '));
  };
});
afterEach(() => {
  console.warn = originalWarn;
});

describe('tool names', () => {
  it('accepts the spec alphabet and length', () => {
    expect(isValidToolName('fill-email')).to.be.true;
    expect(isValidToolName('fill_email.v2')).to.be.true;
    expect(isValidToolName('a'.repeat(128))).to.be.true;
    expect(isValidToolName('a'.repeat(129))).to.be.false;
    expect(isValidToolName('')).to.be.false;
    expect(isValidToolName('first name')).to.be.false;
    expect(isValidToolName('user[email]')).to.be.false;
    expect(isValidToolName('café')).to.be.false;
  });

  it('sanitizes to a valid name and is idempotent', () => {
    expect(sanitizeToolName('fill-email')).to.equal('fill-email');
    expect(sanitizeToolName('fill-user[email]')).to.equal('fill-user-email');
    expect(sanitizeToolName('fill-first name')).to.equal('fill-first-name');
    expect(sanitizeToolName('  weird!! name  ')).to.equal('weird-name');
    expect(sanitizeToolName('')).to.equal('tool');
    expect(sanitizeToolName('***')).to.equal('tool');
    expect(sanitizeToolName('x'.repeat(200))).to.have.length(128);
    const once = sanitizeToolName('fill-user[email]');
    expect(sanitizeToolName(once)).to.equal(once);
    expect(isValidToolName(sanitizeToolName('anything goes here!'))).to.be.true;
  });
});

describe('without a host', () => {
  it('reports no host and exposeTool is a no-op', async () => {
    await withoutHost(async () => {
      expect(isWebMCPAvailable()).to.be.false;
      expect(getModelContext()).to.be.undefined;
      const dispose = exposeTool({
        name: 'noop',
        description: 'never registered',
        execute: () => ({ ok: true }),
      });
      expect(await dispose.ready).to.be.false;
      dispose(); // safe
      dispose();
      expect(whenToolsReady(Promise.resolve())).to.be.false;
    });
  });
});

describe('with the W3C polyfill as host', () => {
  before(() => installWebMCP());

  it('detects the host', () => {
    expect(isWebMCPAvailable()).to.be.true;
    expect(getModelContext()).to.equal(document.modelContext);
  });

  it('registers a tool the host can list and execute, and the disposer unregisters it', async () => {
    const mc = document.modelContext!;
    const dispose = exposeTool({
      name: 'greet',
      title: 'Greet',
      description: 'Say hello.',
      inputSchema: {
        type: 'object',
        properties: { who: { type: 'string' } },
        required: ['who'],
      },
      outputSchema: {
        type: 'object',
        properties: { greeting: { type: 'string' } },
      },
      annotations: { readOnlyHint: true },
      execute: (input) => ({ greeting: `hello ${String(input.who)}` }),
    });
    expect(await dispose.ready).to.be.true;

    const tool = (await mc.getTools()).find((t) => t.name === 'greet');
    expect(tool, 'registered').to.exist;
    expect(tool!.title).to.equal('Greet');
    expect(tool!.description).to.equal('Say hello.');
    expect((tool!.inputSchema as any).required).to.deep.equal(['who']);
    expect((tool!.outputSchema as any).properties.greeting.type).to.equal('string');
    expect(tool!.annotations?.readOnlyHint).to.be.true;
    expect(tool!.annotations?.consequentialHint).to.be.false;

    const result = await mc.executeTool(tool!, { who: 'ada' });
    expect(JSON.parse(result)).to.deep.equal({ greeting: 'hello ada' });

    dispose();
    expect((await mc.getTools()).some((t) => t.name === 'greet')).to.be.false;
    dispose(); // idempotent
  });

  it('passes the abort signal through to execute', async () => {
    const mc = document.modelContext!;
    let sawSignal: AbortSignal | undefined;
    const dispose = exposeTool({
      name: 'signal-probe',
      description: 'Records the signal it was given.',
      execute: (_input, { signal }) => {
        sawSignal = signal;
        return { ok: true };
      },
    });
    await dispose.ready;
    const tool = (await mc.getTools()).find((t) => t.name === 'signal-probe')!;
    await mc.executeTool(tool, {});
    expect(sawSignal).to.be.instanceOf(AbortSignal);
    dispose();
  });

  it('sanitizes an invalid name and warns once in dev', async () => {
    const mc = document.modelContext!;
    const dispose = exposeTool({
      name: 'fill user[email]',
      description: 'Sanitized.',
      execute: () => ({ ok: true }),
    });
    expect(await dispose.ready).to.be.true;
    expect((await mc.getTools()).some((t) => t.name === 'fill-user-email')).to.be.true;
    expect(warnings.some((w) => w.includes('not a valid WebMCP tool name'))).to.be.true;
    dispose();
  });

  it('reports a duplicate name as a dev warning instead of an unhandled rejection', async () => {
    const first = exposeTool({
      name: 'dup',
      description: 'First.',
      execute: () => ({ n: 1 }),
    });
    expect(await first.ready).to.be.true;
    const second = exposeTool({
      name: 'dup',
      description: 'Second.',
      execute: () => ({ n: 2 }),
    });
    expect(await second.ready).to.be.false;
    expect(warnings.some((w) => w.includes('rejected the tool "dup"') && w.includes('InvalidStateError'))).to.be.true;
    first();
    second();
    expect((await document.modelContext!.getTools()).some((t) => t.name === 'dup')).to.be.false;
  });

  it('reports an empty description as a rejection', async () => {
    const dispose = exposeTool({
      name: 'empty-description',
      description: '',
      execute: () => ({}),
    });
    expect(await dispose.ready).to.be.false;
    expect(warnings.some((w) => w.includes('empty-description'))).to.be.true;
  });

  it('disposing before the host answers leaves nothing registered', async () => {
    const mc = document.modelContext!;
    const dispose = exposeTool({
      name: 'early-abort',
      description: 'Disposed immediately.',
      execute: () => ({}),
    });
    dispose();
    await dispose.ready;
    expect((await mc.getTools()).some((t) => t.name === 'early-abort')).to.be.false;
  });

  it('whenToolsReady hands the promise to the host when it supports it', () => {
    const mc = document.modelContext!;
    const supported = typeof mc.waitForToolsUntil === 'function';
    expect(whenToolsReady(Promise.resolve())).to.equal(supported);
  });
});
