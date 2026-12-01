import * as React from 'react';
import { createComponent } from '@lit/react';
import { WmcpDatePicker } from '@webmcpui/core';
import { defineOnce } from './define.js';

defineOnce(WmcpDatePicker.tagName, WmcpDatePicker);

/**
 * `<DatePicker>` — a typed React wrapper over `<wmcp-date-picker>`. The
 * calendar popover, keyboard grid, availability rules (`min`, `max`,
 * `disabledDates`, `disabledDays`), form association and WebMCP `fill-*`
 * exposure live in core; this surfaces the props plus `onInput` / `onChange`.
 * The value is an ISO date (`YYYY-MM-DD`). Control it with `value` + `onInput`.
 */
export const DatePicker = createComponent({
  tagName: WmcpDatePicker.tagName,
  elementClass: WmcpDatePicker,
  react: React,
  events: {
    onInput: 'input',
    onChange: 'change',
    onOpen: 'open',
    onClose: 'close',
  },
});
DatePicker.displayName = 'DatePicker';
