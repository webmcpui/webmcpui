---
"@webmcpui/core": minor
"@webmcpui/react": minor
"@webmcpui/vue": minor
"@webmcpui/tokens": minor
---

New `<wmcp-date-picker>`: a form-associated date field with a calendar
popover built on the W3C APG date-picker pattern (roving-tabindex grid,
arrow/Home/End/PageUp/PageDown keys, live month heading, Enter/Space select,
light dismiss). The value is always an ISO date. Availability rules — `min`,
`max`, `disabled-dates`, `disabled-days` — are enforced for people and for
agents alike, and published in the tool's schema description so an agent can
plan around them; a disallowed date is refused with the reason. Localized
month and weekday names via `Intl`, `locale` and `first-day` attributes.
`DatePicker` wrappers for React and Vue; `--date-picker-*` tokens.

`WmcpFormControl` gains a `constraintError()` hook, checked after `required`
and before the Standard Schema, for element-specific validity rules.
