---
title: <wmcp-date-picker>
navTitle: Date picker
description: A date field with an accessible calendar popover, availability rules enforced for people and agents alike, and an ISO value.
group: Elements
groupOrder: 2
order: 6
---

# `<wmcp-date-picker>`

A form-associated date field: a button styled like a text input that opens a calendar in a native `popover`. Built on the W3C APG [date picker dialog](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/examples/datepicker-dialog/) pattern, so it is fully keyboard-operable and screen-reader-navigable out of the box.

```html
<wmcp-date-picker
  label="Reservation date"
  name="date"
  min="2026-12-01"
  max="2027-01-31"
  disabled-days="mon"
  required
  expose
></wmcp-date-picker>
```

The value is always an ISO date, `YYYY-MM-DD`: that is what the form submits, what `value` holds, and what an agent sends. People see it formatted for their locale (`Fri, Dec 5, 2026`) via `displayValue`.

## Element attributes

| Attribute | Type | Default | Description |
| --- | --- | --- | --- |
| `value` | `string` | `''` | The selected date as `YYYY-MM-DD`. |
| `min` | `string` | — | Earliest selectable date, `YYYY-MM-DD`. |
| `max` | `string` | — | Latest selectable date, `YYYY-MM-DD`. |
| `disabled-dates` | `string` | — | Dates that can't be picked: ISO dates separated by commas or spaces. |
| `disabled-days` | `string` | — | Weekdays that can't be picked: `0`–`6` (Sunday first) or names (`mon`, `tuesday`), comma-separated. |
| `locale` | `string` | browser | BCP 47 locale for month and weekday names. |
| `first-day` | `number` | locale | First day of the week, `0` Sunday to `6` Saturday. Defaults to the locale's week start where the browser knows it, else Sunday. |
| `placeholder` | `string` | `Pick a date` | Shown when no date is selected. |
| `open` | `boolean` | `false` | Whether the calendar is open (reflected). |

## Common attributes

Shared with every `<wmcp-*>` form control: `label`, `name`, `required`, `disabled`, `helper-text`, `required-message`, `expose`, `tool-name`, `tool-description`, `consequential`, and the `schema` property for [Standard Schema](/docs/validation) validation. Availability rules are checked before the schema runs.

## Keyboard

| Key | In the calendar |
| --- | --- |
| `←` `→` | Previous / next day |
| `↑` `↓` | Same day, previous / next week |
| `Home` `End` | First / last day of the week |
| `PageUp` `PageDown` | Previous / next month |
| `Shift` + `PageUp` / `PageDown` | Previous / next year |
| `Enter` `Space` | Select the focused day, close, return focus to the field |
| `Esc` | Close without changing the value |

Only one day is in the tab sequence at a time (a roving `tabindex`), the month heading is a live region so month changes are announced, and each day's accessible name is its full date. Unavailable days carry `aria-disabled` and cannot be selected.

## Methods and events

`show()` / `close()` open and close the calendar; `isAvailable(iso)` and `unavailableReason(iso)` expose the availability rules. The element fires `input` and `change` on selection and clear, and `open` / `close` for the calendar. `displayValue` is the formatted date.

## WebMCP tool

With `expose`, the element registers `fill-<name>` with a single `value` parameter:

```json
{
  "type": "string",
  "format": "date",
  "pattern": "^\\d{4}-\\d{2}-\\d{2}$",
  "description": "Reservation date as an ISO date, YYYY-MM-DD. Earliest 2026-12-01. Latest 2027-01-31. Not available on Monday."
}
```

The availability rules travel in the description, so an agent can plan around them before calling. If it calls with a date the rules refuse, the result says why:

```json
{ "ok": false, "message": "Set \"Reservation date\" but validation failed: 2026-12-07 is a Monday; not available on Monday.", "error": "2026-12-07 is a Monday; not available on Monday.", "field": "Reservation date", "value": "2026-12-07", "valid": false }
```

A malformed value (`"next friday"`) is refused with `Use the format YYYY-MM-DD.` An agent's fill goes through exactly the path a person's pick does, so the same validation, events and `invalid` state apply.

Inside a [`<wmcp-form>`](/docs/elements/form), the date picker contributes this same parameter to the form's single tool.

## Theming

```css
:root {
  --date-picker-selected-bg: var(--brand);
  --date-picker-selected-text: var(--brand-foreground);
  --date-picker-today-ring: var(--brand);
  --date-picker-cell-size: 2.5rem;
}
```

All tokens: `--date-picker-bg`, `-text`, `-border`, `-hover-bg`, `-selected-bg`, `-selected-text`, `-today-ring`, `-outside-text`, `-disabled-text`, `-weekday-text`, `-link-text`, `-radius`, `-cell-radius`, `-cell-size`, `-padding`, `-offset`, `-font-size`, `-heading-size`, `-weekday-size`. The field itself uses the shared `--input-*` tokens. Parts: `control` (the field button), `panel` (the calendar), `day` (each day button).

Browsers without CSS anchor positioning show the calendar centred in the viewport instead of anchored under the field.
