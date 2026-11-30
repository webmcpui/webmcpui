import { defineComponent, h } from 'vue';
import { WmcpForm } from '@webmcpui/core';
import { defineOnce } from './define.js';

defineOnce(WmcpForm.tagName, WmcpForm);

/**
 * `<Form>` — an idiomatic, typed Vue wrapper over `<wmcp-form>`.
 *
 * Wrap a `<form>` to expose it as **one** WebMCP tool whose input schema is
 * synthesized from the controls inside (the way Chrome's declarative form API
 * does it). Behavior lives in `@webmcpui/core`; this adds typed props and a
 * component you can use without `isCustomElement` config. Listeners such as
 * `@wmcp-tool-call` / `@wmcp-tool-result` and attributes fall through.
 *
 * ```vue
 * <Form name="booking" label="Book a table" expose>
 *   <form @submit.prevent="book">
 *     <Input name="email" label="Email" type="email" required />
 *     <Button type="submit">Book</Button>
 *   </form>
 * </Form>
 * ```
 */
export const Form = defineComponent({
  name: 'WmcpForm',
  props: {
    name: String,
    label: String,
    autoSubmit: { type: Boolean, default: undefined },
    consequential: { type: Boolean, default: undefined },
    expose: { type: Boolean, default: undefined },
    toolName: String,
    toolDescription: String,
  },
  setup(props, { slots }) {
    return () => {
      const bindings: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(props)) {
        if (value !== undefined) bindings[key] = value;
      }
      return h(WmcpForm.tagName, bindings, slots.default?.());
    };
  },
});
