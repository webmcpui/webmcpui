// Runtime smoke test for the non-DOM core utilities, run against the built
// dist. Element/DOM behavior is covered separately by a browser test runner.
//
// NOTE: `dist/index.js` defines Lit elements at module scope, so this needs a
// DOM (`HTMLElement`) to import at all — run it with jsdom installed as the
// node partial-DOM lane does (`test/node/partial-dom.test.mjs`), which is the
// maintained check against the built artifacts.
import assert from 'node:assert/strict';
import { validateStandard, exposeTool } from '../dist/index.js';
import { installFakeAgent } from '../dist/testing.js';


// 1. Standard Schema validation with a hand-rolled validator (no validator dep).
const emailSchema = {
  '~standard': {
    version: 1,
    vendor: 'smoke',
    validate(value) {
      return typeof value === 'string' && value.includes('@')
        ? { value }
        : { issues: [{ message: 'Must be an email' }] };
    },
  },
};
assert.deepEqual(await validateStandard(emailSchema, 'a@b.com'), {
  valid: true,
  value: 'a@b.com',
  errors: [],
});
const bad = await validateStandard(emailSchema, 'nope');
assert.equal(bad.valid, false);
assert.deepEqual(bad.errors, ['Must be an email']);
console.log('✓ validateStandard: pass/fail outcomes correct');

// 2. WebMCP exposure round-trip via the fake agent.
const agent = installFakeAgent();
let received;
const dispose = exposeTool({
  name: 'fill-email',
  description: 'Set the email field.',
  inputSchema: { type: 'object', properties: { value: { type: 'string' } } },
  execute: (args) => {
    received = args.value;
    return { ok: true, message: `Set to ${args.value}` };
  },
});
assert.equal(await dispose.ready, true);

assert.equal((await agent.tools()).length, 1);
assert.equal((await agent.tools())[0].name, 'fill-email');
const result = await agent.call('fill-email', { value: 'agent@webmcpui.com' });
assert.equal(received, 'agent@webmcpui.com');
assert.equal(result.message, 'Set to agent@webmcpui.com');
console.log('✓ exposeTool + fake agent: register → invoke → execute works');

dispose();
assert.equal((await agent.tools()).length, 0);
console.log('✓ disposer unregisters the tool');

console.log('\nAll smoke checks passed.');
