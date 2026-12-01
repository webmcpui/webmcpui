---
"@webmcpui/core": patch
"@webmcpui/tokens": patch
---

`<wmcp-select>` draws its own chevron (`part="chevron"`, `--select-chevron`,
`--select-chevron-active`, `--select-chevron-size`) in place of the OS arrow,
pads the text so it never runs under it, and shows the placeholder option in
the muted placeholder colour.

`<wmcp-date-picker>` keeps its value on one line (ellipsis instead of wrapping)
in narrow fields.
