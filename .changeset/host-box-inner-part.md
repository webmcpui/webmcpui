---
"@webmcpui/core": patch
---

`<wmcp-card>`, `<wmcp-alert>`, `<wmcp-badge>` and `<wmcp-spinner>` now draw their padding, border and background on an inner `part="base"` element instead of the host. A page-level CSS reset (Tailwind v4's preflight zeroes padding and border on `*`) can no longer strip them. All custom properties are unchanged. If you styled the host's padding, border or background directly, use the custom properties or `::part(base)` instead.

`<wmcp-badge variant="outline">` now has a transparent fill. It was inheriting the primary background, which made its text unreadable.
