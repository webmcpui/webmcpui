---
"@webmcpui/core": patch
---

`<wmcp-select>` and `<wmcp-radio-group>` leave disabled options out of their
tool's `enum`, so a disabled `"Choose…"` placeholder no longer publishes `""`
as an allowed value to agents.
