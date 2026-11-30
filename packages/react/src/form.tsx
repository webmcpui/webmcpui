import * as React from 'react';
import { createComponent } from '@lit/react';
import { WmcpForm } from '@webmcpui/core';
import { defineOnce } from './define.js';

defineOnce(WmcpForm.tagName, WmcpForm);

/**
 * `<Form>` — an idiomatic, typed React wrapper over `<wmcp-form>`.
 *
 * Wrap a `<form>` to expose it as **one** WebMCP tool whose input schema is
 * synthesized from the controls inside (the way Chrome's declarative form API
 * does it). Behavior lives in `@webmcpui/core`; this adds typed props
 * (`name`, `label`, `autoSubmit`, `expose`, `toolName`, …), a `ref` to the
 * element, and the agent-activity events as `onToolCall` / `onToolResult`.
 *
 * ```tsx
 * import { Form, Input, Button } from '@webmcpui/react';
 *
 * <Form name="booking" label="Book a table" expose>
 *   <form onSubmit={book}>
 *     <Input name="email" label="Email" type="email" required />
 *     <Button type="submit">Book</Button>
 *   </form>
 * </Form>
 * ```
 */
export const Form = createComponent({
  tagName: WmcpForm.tagName,
  elementClass: WmcpForm,
  react: React,
  events: {
    onToolCall: 'wmcp-tool-call',
    onToolResult: 'wmcp-tool-result',
  },
});
Form.displayName = 'Form';
