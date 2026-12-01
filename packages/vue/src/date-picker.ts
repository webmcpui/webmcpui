import { defineComponent, h, type PropType } from 'vue';
import { WmcpDatePicker, type StandardSchemaV1 } from '@webmcpui/core';
import { defineOnce } from './define.js';

defineOnce(WmcpDatePicker.tagName, WmcpDatePicker);

/**
 * `<DatePicker>` — a typed Vue wrapper over `<wmcp-date-picker>` with
 * `v-model` support. The calendar popover, keyboard grid, availability rules
 * (`min`, `max`, `disabled-dates`, `disabled-days`), form association and
 * WebMCP `fill-*` exposure live in core; this maps `v-model` to the element's
 * ISO `value` and re-emits `input` / `change`.
 *
 * ```vue
 * <DatePicker v-model="date" label="Date" :min="today" disabled-days="mon" expose />
 * ```
 */
export const DatePicker = defineComponent({
  name: 'WmcpDatePicker',
  props: {
    modelValue: String,
    label: String,
    name: String,
    placeholder: String,
    min: String,
    max: String,
    disabledDates: String,
    disabledDays: String,
    locale: String,
    firstDay: Number,
    required: { type: Boolean, default: undefined },
    disabled: { type: Boolean, default: undefined },
    helperText: String,
    requiredMessage: String,
    expose: { type: Boolean, default: undefined },
    toolName: String,
    toolDescription: String,
    schema: {
      type: Object as PropType<StandardSchemaV1<unknown, unknown>>,
      default: undefined,
    },
  },
  emits: ['update:modelValue', 'input', 'change'],
  setup(props, { emit }) {
    return () => {
      const bindings: Record<string, unknown> = {
        onInput: (e: Event) => {
          emit('update:modelValue', (e.target as HTMLInputElement).value);
          emit('input', e);
        },
        onChange: (e: Event) => emit('change', e),
      };
      for (const [key, value] of Object.entries(props)) {
        if (value === undefined) continue;
        if (key === 'modelValue') bindings.value = value;
        else bindings[key] = value;
      }
      return h(WmcpDatePicker.tagName, bindings);
    };
  },
});
