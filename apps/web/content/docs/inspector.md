---
title: Inspector
navTitle: Inspector
description: A workbench over the real document.modelContext — list the page's tools, call them like an agent, and read exactly what the host returns.
group: Getting started
groupOrder: 1
order: 6
---

# Inspector

[webmcpui.com/inspector](/inspector) is a page that drives the browser's own `document.modelContext` and shows you what an agent would see: every tool the page registered, the schema and annotations the host reports, and, for each call, the raw string the host returned or the exception it threw.

On a browser without WebMCP the [W3C polyfill](https://github.com/webmachinelearning/webmcp-polyfill) stands in and the page says so. On Chrome or Edge with the WebMCP origin trial (live for webmcpui.com), you are looking at the real host.

## The probe tools

The page registers five tools whose only job is to make host behaviour observable:

| Tool | What it does | What to look at |
| --- | --- | --- |
| `inspector-echo` | Returns its input as a plain object | The raw result string: the host's own serialization |
| `inspector-soft-fail` | Returns `{ ok: false, message }` | The message arrives intact. This is how webmcpui elements refuse. |
| `inspector-hard-fail` | Throws an `Error` | What the rejection becomes, and whether the message survives |
| `inspector-dom-fail` | Throws a `DOMException` named `NotSupportedError` | Whether the host keeps the name, the message, or neither |
| `inspector-slow` | Resolves after three seconds unless cancelled | What an aborted call looks like to the tool and the caller |

Two real elements, a `<wmcp-input>` and a `<wmcp-button>`, sit on the page too, so `fill-note` and `click-ping` appear with the schemas the library generates.

## Why this exists

The WebMCP spec says a rejected `execute()` surfaces to the caller as an `OperationError`, and the polyfill drops the thrown message. That is why webmcpui elements report failures *in the result* (`ok: false` plus a message) rather than by throwing: it is the only path guaranteed to carry a reason back to the agent. The inspector lets you confirm on a real host what the rejection path actually preserves, and **Copy report** produces a Markdown summary of the host, the user agent and every call, ready to paste into an issue.

## What Chrome 158 showed

Run on 1 December 2026 against Chrome 158 with the WebMCP origin trial, from the inspector on the Pages preview of this site:

| Probe | Chrome's own host returned |
| --- | --- |
| `inspector-echo` | The JSON string of the returned object, as the spec describes |
| `inspector-soft-fail` | `{"ok":false,"message":"Soft failure: … Every word of this reaches the caller."}` — intact |
| `inspector-hard-fail` (throws `Error`) | Rejected: `DOMException`, name `OperationError`, code 0, message `Tool execution failed.` |
| `inspector-dom-fail` (throws `DOMException` `NotSupportedError`) | Rejected: identical. The name and message were replaced. |
| `fill-note` | `{"ok":true,"message":"Set \"Note\" to \"tester\".",…}` — the element's result, verbatim |

Also observed: `toolchange` fires once per `registerTool()` rather than coalesced, and `Tool.source` is `null` for the page's own tools. Both match or differ from the polyfill as noted in the [gap analysis](https://github.com/webmcpui/webmcpui/blob/main/docs/webmcp-gap-analysis.md).

The conclusion for anyone writing tools: **a thrown error tells the agent nothing.** Return `{ ok: false, message }` and it reads why.
