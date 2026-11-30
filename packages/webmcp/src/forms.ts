/**
 * Declarative-form WebMCP tools, as a library.
 *
 * Chrome's origin trial turns an annotated `<form>` into one WebMCP tool:
 *
 * ```html
 * <form toolname="search-cars" tooldescription="Perform a car make/model search" toolautosubmit>
 *   <input name="make" toolparamdescription="The vehicle's make" required>
 *   <select name="fuel"><option value="ev">Electric</option>…</select>
 *   <button type="submit">Search</button>
 * </form>
 * ```
 *
 * The browser synthesizes an `inputSchema` from the form's controls (one
 * property per `name`, `required` → `required[]`, `<select>` → `enum` plus
 * `anyOf` of `{ const, title }`, descriptions from `toolparamdescription`,
 * then the `<label>`, then `aria-description`), fills the controls when the
 * agent calls the tool, and either focuses the submit button for the user or,
 * with `toolautosubmit`, submits.
 *
 * That API left the WebMCP spec in October 2026 ("future exploration") and the
 * W3C polyfill does not cover it, but it is the shape agents are being taught
 * to drive forms with. This module provides it on top of the *imperative* API
 * for any browser that has a `document.modelContext` (natively or via
 * `@w3c/webmcp-polyfill`), reading the same attributes, and steps aside when
 * the browser implements the declarative API itself.
 *
 * What cannot be polyfilled, and is documented as native-only:
 * `SubmitEvent.agentInvoked`, `SubmitEvent.respondWith()`, and the
 * `:tool-form-active` / `:tool-submit-active` pseudo-classes. In their place
 * this module sets `tool-form-active` / `tool-submit-active` *attributes* while
 * a form tool is running and dispatches `wmcp-tool-call` / `wmcp-tool-result`
 * events on the form.
 *
 * Any form control may take part in schema synthesis and filling by
 * implementing two optional methods (webmcpui's `<wmcp-*>` controls do):
 * `toolParameterSchema(): object` and `applyToolParameter(value): void |
 * Promise<void>`, plus an optional `validationMessage` string.
 */

import {
  exposeTool,
  sanitizeToolName,
  type ExposeToolOptions,
  type JSONSchema,
  type ToolDisposer,
  type WebMCPToolAnnotations,
  type WebMCPToolDefinition,
} from './index.js';

/** Options for {@link exposeForm}, {@link formInputSchema} and {@link runFormTool}. */
export interface FormToolOptions {
  /** Tool name; defaults to the form's `toolname` attribute. */
  name?: string;
  /** Tool description; defaults to the form's `tooldescription` attribute. */
  description?: string;
  /** Human-readable title for native agent UI. */
  title?: string;
  /** Submit after filling; defaults to the form's `toolautosubmit` attribute. */
  autoSubmit?: boolean;
  /** Spec annotations; `consequentialHint` defaults to `true` when auto-submitting. */
  annotations?: WebMCPToolAnnotations;
  /** Origins (beyond same-origin documents) allowed to call the tool. */
  exposedTo?: string[];
  /**
   * Register even when the browser implements the declarative API natively.
   * By default a form carrying `toolname` is left to the browser in that case.
   */
  force?: boolean;
  /**
   * Describe a control yourself. Return a property schema, `undefined` to fall
   * back to the built-in mapping, or `null` to leave the control out.
   */
  describeControl?: (control: Element) => JSONSchema | undefined | null;
}

/** One synthesized input property and the control(s) behind it. */
export interface FormField {
  name: string;
  schema: JSONSchema;
  required: boolean;
  controls: Element[];
}

/** The value a form tool returns to the agent. */
export interface FormToolResult {
  ok: boolean;
  message: string;
  error?: string;
  /** The properties that were applied, by name. */
  filled: Record<string, unknown>;
  /** Properties in the input that match no control. */
  ignored: string[];
  /** Controls that failed validation after filling. */
  invalid: { name: string; message: string }[];
  /** Whether the form was submitted (only with auto-submit). */
  submitted: boolean;
  /** Whether this tool submits on the agent's behalf. */
  autoSubmit: boolean;
}

/** `outputSchema` for {@link FormToolResult}. */
export const formToolOutputSchema: JSONSchema = {
  type: 'object',
  properties: {
    ok: { type: 'boolean', description: 'Whether the form was filled (and, with auto-submit, submitted) without validation errors.' },
    message: { type: 'string', description: 'What happened, or what did not and why.' },
    error: { type: 'string', description: 'Present when ok is false: the reason.' },
    filled: { type: 'object', description: 'The values that were applied, by field name.' },
    ignored: { type: 'array', items: { type: 'string' }, description: 'Input properties that matched no field.' },
    invalid: {
      type: 'array',
      items: {
        type: 'object',
        properties: { name: { type: 'string' }, message: { type: 'string' } },
        required: ['name', 'message'],
      },
      description: 'Fields that failed validation after filling.',
    },
    submitted: { type: 'boolean', description: 'Whether the form was submitted.' },
    autoSubmit: { type: 'boolean', description: 'Whether this tool submits on the agent’s behalf; otherwise the user reviews and submits.' },
  },
  required: ['ok', 'message', 'filled', 'ignored', 'invalid', 'submitted', 'autoSubmit'],
};

/**
 * Whether this browser implements the declarative form API itself. The only
 * detectable surface is `SubmitEvent.agentInvoked`, which ships with it.
 */
export function hasNativeDeclarativeForms(): boolean {
  return (
    typeof SubmitEvent !== 'undefined' && 'agentInvoked' in SubmitEvent.prototype
  );
}

// ---------------------------------------------------------------------------
// Schema synthesis
// ---------------------------------------------------------------------------

type DescribableControl = Element & {
  toolParameterSchema?: () => JSONSchema;
  applyToolParameter?: (value: unknown) => void | Promise<void>;
  validationMessage?: string;
  label?: string;
};

const SKIPPED_INPUT_TYPES = new Set([
  'hidden',
  'submit',
  'reset',
  'button',
  'image',
  'file',
  'password',
]);

function isControlCandidate(el: Element): el is DescribableControl {
  if (!el.getAttribute('name')) return false;
  if (el instanceof HTMLButtonElement || el instanceof HTMLFieldSetElement) return false;
  if (el instanceof HTMLOutputElement || el instanceof HTMLObjectElement) return false;
  if ((el as HTMLInputElement).disabled === true) return false;
  if (el instanceof HTMLInputElement && SKIPPED_INPUT_TYPES.has(el.type)) return false;
  return true;
}

function textOf(node: Element | null | undefined): string {
  return node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

/**
 * Chrome's order: `toolparamdescription`, the associated `<label>` (minus any
 * labelable descendants), then `aria-description`. We add the control's own
 * `label` property (webmcpui controls) and `placeholder` as last resorts.
 */
function describe(el: DescribableControl): string | undefined {
  const explicit = el.getAttribute('toolparamdescription');
  if (explicit) return explicit;
  const labels = (el as HTMLInputElement).labels;
  if (labels && labels.length > 0) {
    const label = labels[0]!.cloneNode(true) as HTMLElement;
    for (const inner of label.querySelectorAll('input, select, textarea, button, output')) {
      inner.remove();
    }
    const text = textOf(label);
    if (text) return text;
  }
  const aria = el.getAttribute('aria-description') || el.getAttribute('aria-label');
  if (aria) return aria;
  if (typeof el.label === 'string' && el.label) return el.label;
  const placeholder = el.getAttribute('placeholder');
  return placeholder || undefined;
}

function optionSchema(options: Iterable<HTMLOptionElement>): JSONSchema {
  const anyOf: JSONSchema[] = [];
  const values: string[] = [];
  for (const o of options) {
    if (o.disabled) continue;
    values.push(o.value);
    anyOf.push({ type: 'string', const: o.value, title: textOf(o) || o.value });
  }
  return { type: 'string', anyOf, enum: values };
}

function nativeSchema(el: DescribableControl): JSONSchema {
  if (el instanceof HTMLSelectElement) {
    const base = optionSchema(el.options);
    return el.multiple ? { type: 'array', items: base } : base;
  }
  if (el instanceof HTMLTextAreaElement) {
    const s: JSONSchema = { type: 'string' };
    if (el.maxLength > 0) s.maxLength = el.maxLength;
    return s;
  }
  if (el instanceof HTMLInputElement) {
    switch (el.type) {
      case 'number':
      case 'range': {
        const s: JSONSchema = { type: el.step && el.step !== 'any' && Number.isInteger(Number(el.step)) ? 'integer' : 'number' };
        if (el.min !== '') s.minimum = Number(el.min);
        if (el.max !== '') s.maximum = Number(el.max);
        return s;
      }
      case 'checkbox':
        return { type: 'boolean' };
      case 'email':
        return { type: 'string', format: 'email' };
      case 'url':
        return { type: 'string', format: 'uri' };
      case 'date':
        return { type: 'string', format: 'date' };
      case 'time':
        return { type: 'string', format: 'time' };
      case 'datetime-local':
        return { type: 'string', format: 'date-time' };
      default: {
        const s: JSONSchema = { type: 'string' };
        if (el.maxLength > 0) s.maxLength = el.maxLength;
        if (el.minLength > 0) s.minLength = el.minLength;
        if (el.pattern) s.pattern = el.pattern;
        return s;
      }
    }
  }
  // Unknown element with a name: assume a string value.
  return { type: 'string' };
}

/** Group the form's describable controls by `name`, in document order. */
export function formFields(
  form: HTMLFormElement,
  options: Pick<FormToolOptions, 'describeControl'> = {},
): FormField[] {
  const byName = new Map<string, DescribableControl[]>();
  for (const el of Array.from(form.elements)) {
    if (!isControlCandidate(el)) continue;
    const name = el.getAttribute('name')!;
    const list = byName.get(name) ?? [];
    list.push(el);
    byName.set(name, list);
  }

  const fields: FormField[] = [];
  for (const [name, controls] of byName) {
    const first = controls[0]!;
    const custom = options.describeControl?.(first);
    if (custom === null) continue;

    let schema: JSONSchema;
    const radios = controls.filter(
      (c): c is HTMLInputElement => c instanceof HTMLInputElement && c.type === 'radio',
    );
    const checkboxes = controls.filter(
      (c): c is HTMLInputElement => c instanceof HTMLInputElement && c.type === 'checkbox',
    );
    if (custom) {
      schema = { ...custom };
    } else if (radios.length > 0) {
      // A radio group: one enum over the group's values, titled by each label.
      const anyOf = radios.map((r) => ({
        type: 'string',
        const: r.value,
        title: describe(r) ?? r.value,
      }));
      schema = { type: 'string', anyOf, enum: radios.map((r) => r.value) };
    } else if (checkboxes.length > 1) {
      // Several checkboxes sharing a name: the set of checked values.
      const anyOf = checkboxes.map((c) => ({
        type: 'string',
        const: c.value,
        title: describe(c) ?? c.value,
      }));
      schema = {
        type: 'array',
        items: { type: 'string', anyOf, enum: checkboxes.map((c) => c.value) },
      };
    } else if (typeof first.toolParameterSchema === 'function') {
      schema = { ...first.toolParameterSchema() };
    } else {
      schema = nativeSchema(first);
    }

    if (schema.description === undefined) {
      const d =
        radios.length > 0
          ? describe(radios[0]!) && first.closest('fieldset')
            ? textOf(first.closest('fieldset')!.querySelector('legend'))
            : undefined
          : describe(first);
      if (d) schema.description = d;
    }

    const required = controls.some(
      (c) => c.hasAttribute('required') || (c as HTMLInputElement).required === true,
    );
    fields.push({ name, schema, required, controls });
  }
  return fields;
}

/** The JSON Schema Chrome would synthesize for this form (one property per control name). */
export function formInputSchema(
  form: HTMLFormElement,
  options: Pick<FormToolOptions, 'describeControl'> = {},
): JSONSchema {
  const properties: Record<string, JSONSchema> = {};
  const required: string[] = [];
  for (const field of formFields(form, options)) {
    properties[field.name] = field.schema;
    if (field.required) required.push(field.name);
  }
  const schema: JSONSchema = { type: 'object', properties };
  if (required.length > 0) schema.required = required;
  return schema;
}

// ---------------------------------------------------------------------------
// Filling and submitting
// ---------------------------------------------------------------------------

function fire(el: Element, type: string): void {
  el.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
}

async function applyToField(field: FormField, value: unknown): Promise<void> {
  const first = field.controls[0]! as DescribableControl;
  if (typeof first.applyToolParameter === 'function') {
    await first.applyToolParameter(value);
    return;
  }
  const radios = field.controls.filter(
    (c): c is HTMLInputElement => c instanceof HTMLInputElement && c.type === 'radio',
  );
  if (radios.length > 0) {
    const wanted = String(value);
    for (const r of radios) {
      const was = r.checked;
      r.checked = r.value === wanted;
      if (r.checked && !was) {
        fire(r, 'input');
        fire(r, 'change');
      }
    }
    return;
  }
  const checkboxes = field.controls.filter(
    (c): c is HTMLInputElement => c instanceof HTMLInputElement && c.type === 'checkbox',
  );
  if (checkboxes.length > 1) {
    const wanted = new Set((Array.isArray(value) ? value : [value]).map(String));
    for (const c of checkboxes) {
      const next = wanted.has(c.value);
      if (c.checked !== next) {
        c.checked = next;
        fire(c, 'input');
        fire(c, 'change');
      }
    }
    return;
  }
  if (first instanceof HTMLInputElement && first.type === 'checkbox') {
    first.checked = Boolean(value);
  } else if (first instanceof HTMLSelectElement && first.multiple) {
    const wanted = new Set((Array.isArray(value) ? value : [value]).map(String));
    for (const o of Array.from(first.options)) o.selected = wanted.has(o.value);
  } else if (
    first instanceof HTMLInputElement ||
    first instanceof HTMLSelectElement ||
    first instanceof HTMLTextAreaElement
  ) {
    first.value = value == null ? '' : String(value);
  } else {
    (first as unknown as { value?: unknown }).value = value == null ? '' : String(value);
  }
  fire(first, 'input');
  fire(first, 'change');
}

function validationMessageOf(el: DescribableControl): string {
  if (typeof el.validationMessage === 'string') return el.validationMessage;
  return '';
}

function isValid(el: DescribableControl): boolean {
  const native = el as unknown as { checkValidity?: () => boolean };
  if (typeof native.checkValidity === 'function') return native.checkValidity();
  return validationMessageOf(el) === '';
}

function submitButtonOf(form: HTMLFormElement): HTMLElement | null {
  for (const el of Array.from(form.elements)) {
    if (el instanceof HTMLButtonElement && el.type === 'submit') return el;
    if (el instanceof HTMLInputElement && (el.type === 'submit' || el.type === 'image')) return el;
    if ((el as HTMLElement & { type?: string }).type === 'submit') return el as HTMLElement;
  }
  return form.querySelector<HTMLElement>('[type="submit"]');
}

const ACTIVE_FORM_ATTR = 'tool-form-active';
const ACTIVE_SUBMIT_ATTR = 'tool-submit-active';

/**
 * Mark a form as "running" (the polyfill's stand-in for `:tool-form-active`)
 * until it submits, resets, or `clear()` is called.
 */
function markActive(form: HTMLFormElement): () => void {
  form.setAttribute(ACTIVE_FORM_ATTR, '');
  const submit = submitButtonOf(form);
  submit?.setAttribute(ACTIVE_SUBMIT_ATTR, '');
  const clear = () => {
    form.removeAttribute(ACTIVE_FORM_ATTR);
    submit?.removeAttribute(ACTIVE_SUBMIT_ATTR);
    form.removeEventListener('submit', clear);
    form.removeEventListener('reset', clear);
  };
  form.addEventListener('submit', clear);
  form.addEventListener('reset', clear);
  return clear;
}

/**
 * Fill `form` from `input` and either submit it (`autoSubmit`) or focus its
 * submit button for the user. This is what a form tool's `execute` does; it is
 * exported so `<wmcp-form>` and custom hosts can reuse it.
 */
export async function runFormTool(
  form: HTMLFormElement,
  input: Record<string, unknown>,
  options: FormToolOptions = {},
  signal?: AbortSignal,
): Promise<FormToolResult> {
  const autoSubmit = options.autoSubmit ?? form.hasAttribute('toolautosubmit');
  const toolName = options.name ?? form.getAttribute('toolname') ?? '';
  const result: FormToolResult = {
    ok: false,
    message: '',
    filled: {},
    ignored: [],
    invalid: [],
    submitted: false,
    autoSubmit,
  };
  const finish = (ok: boolean, message: string, error?: string): FormToolResult => {
    result.ok = ok;
    result.message = message;
    if (!ok) result.error = error ?? message;
    form.dispatchEvent(
      new CustomEvent('wmcp-tool-result', {
        bubbles: true,
        composed: true,
        detail: { name: toolName, result },
      }),
    );
    return result;
  };

  if (signal?.aborted) {
    return finish(false, 'The call was cancelled before the form was filled.', 'Cancelled.');
  }

  form.dispatchEvent(
    new CustomEvent('wmcp-tool-call', {
      bubbles: true,
      composed: true,
      detail: { name: toolName, input },
    }),
  );

  const fields = formFields(form, options);
  const byName = new Map(fields.map((f) => [f.name, f]));
  markActive(form);

  for (const [key, value] of Object.entries(input ?? {})) {
    const field = byName.get(key);
    if (!field) {
      result.ignored.push(key);
      continue;
    }
    await applyToField(field, value);
    result.filled[key] = value;
  }

  for (const field of fields) {
    const el = field.controls[0]! as DescribableControl;
    if (!isValid(el)) {
      result.invalid.push({
        name: field.name,
        message: validationMessageOf(el) || 'Invalid value.',
      });
    }
  }

  const count = Object.keys(result.filled).length;
  const noun = `${count} field${count === 1 ? '' : 's'}`;

  if (signal?.aborted) {
    return finish(false, `Filled ${noun}, then the call was cancelled before submitting.`, 'Cancelled.');
  }

  if (result.invalid.length > 0) {
    const list = result.invalid.map((i) => `${i.name}: ${i.message}`).join('; ');
    submitButtonOf(form)?.focus();
    return finish(
      false,
      `Filled ${noun}, but ${result.invalid.length} failed validation and the form was not submitted — ${list}`,
      'Validation failed.',
    );
  }

  if (!autoSubmit) {
    submitButtonOf(form)?.focus();
    return finish(
      true,
      `Filled ${noun}. The form is ready for the user to review and submit; it was not submitted.`,
    );
  }

  let submitted = false;
  const witness = () => {
    submitted = true;
  };
  form.addEventListener('submit', witness, { once: true, capture: true });
  try {
    form.requestSubmit();
  } finally {
    form.removeEventListener('submit', witness, { capture: true });
  }
  result.submitted = submitted;
  return submitted
    ? finish(true, `Filled ${noun} and submitted the form.`)
    : finish(false, `Filled ${noun}, but the form did not submit.`, 'Form did not submit.');
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

/**
 * Build the imperative tool definition for a form: name and description from
 * the options or the `toolname` / `tooldescription` attributes, the
 * synthesized `inputSchema`, {@link formToolOutputSchema}, and an `execute`
 * that runs {@link runFormTool}. Throws if no name or description is available.
 */
export function formToolDefinition(
  form: HTMLFormElement,
  options: FormToolOptions = {},
): WebMCPToolDefinition {
  const rawName = options.name ?? form.getAttribute('toolname') ?? '';
  const description = options.description ?? form.getAttribute('tooldescription') ?? '';
  if (!rawName) throw new Error('A form tool needs a name: pass options.name or set toolname on the form.');
  if (!description) {
    throw new Error('A form tool needs a description: pass options.description or set tooldescription on the form.');
  }
  const autoSubmit = options.autoSubmit ?? form.hasAttribute('toolautosubmit');
  const annotations: WebMCPToolAnnotations = {
    ...(autoSubmit ? { consequentialHint: true } : {}),
    ...options.annotations,
  };
  const definition: WebMCPToolDefinition = {
    name: sanitizeToolName(rawName),
    description,
    inputSchema: formInputSchema(form, options),
    outputSchema: formToolOutputSchema,
    execute: (input, { signal }) =>
      runFormTool(form, input as Record<string, unknown>, { ...options, autoSubmit }, signal),
  };
  if (options.title) definition.title = options.title;
  if (Object.keys(annotations).length > 0) definition.annotations = annotations;
  return definition;
}

const noopDisposer: ToolDisposer = Object.assign(() => {}, {
  ready: Promise.resolve(false),
});

/**
 * Expose a `<form>` as one WebMCP tool, the way Chrome's declarative API would.
 * Reads `toolname`, `tooldescription` and `toolautosubmit` (overridable via
 * `options`), synthesizes the schema from the controls, and registers through
 * {@link exposeTool}. A no-op when there is no host, and — unless `force` —
 * when the browser implements the declarative API natively and the form
 * carries `toolname` (the browser already registered it).
 *
 * The registration is a snapshot: call the returned disposer and expose again
 * when the form's controls change, or use {@link observeDeclarativeForms}.
 */
export function exposeForm(
  form: HTMLFormElement,
  options: FormToolOptions = {},
): ToolDisposer {
  if (!options.force && hasNativeDeclarativeForms() && form.hasAttribute('toolname')) {
    return noopDisposer;
  }
  const exposeOptions: ExposeToolOptions = {};
  if (options.exposedTo) exposeOptions.exposedTo = options.exposedTo;
  return exposeTool(formToolDefinition(form, options), exposeOptions);
}

/**
 * Polyfill the declarative API for a whole document: expose every
 * `<form toolname tooldescription>` under `root`, re-expose a form when its
 * tool attributes or controls change, and unregister it when it is removed.
 * Returns a function that stops observing and unregisters everything. A no-op
 * (still returning a disposer) when the browser has native support.
 */
export function observeDeclarativeForms(
  root: ParentNode = document,
  options: Omit<FormToolOptions, 'name' | 'description' | 'autoSubmit'> = {},
): () => void {
  if (!options.force && hasNativeDeclarativeForms()) return () => {};

  const registered = new Map<HTMLFormElement, { disposer: ToolDisposer; signature: string }>();

  const signatureOf = (form: HTMLFormElement) =>
    JSON.stringify([
      form.getAttribute('toolname'),
      form.getAttribute('tooldescription'),
      form.hasAttribute('toolautosubmit'),
      formInputSchema(form, options),
    ]);

  const sync = () => {
    const forms = new Set(
      Array.from(root.querySelectorAll<HTMLFormElement>('form[toolname][tooldescription]')),
    );
    for (const [form, entry] of registered) {
      if (!forms.has(form) || !form.isConnected) {
        entry.disposer();
        registered.delete(form);
      }
    }
    for (const form of forms) {
      const signature = signatureOf(form);
      const entry = registered.get(form);
      if (entry && entry.signature === signature) continue;
      entry?.disposer();
      if (!form.getAttribute('toolname') || !form.getAttribute('tooldescription')) continue;
      registered.set(form, { disposer: exposeForm(form, { ...options, force: true }), signature });
    }
  };

  sync();
  const observer =
    typeof MutationObserver === 'function' ? new MutationObserver(sync) : undefined;
  observer?.observe(root instanceof Document ? root.documentElement : (root as Node), {
    childList: true,
    subtree: true,
    attributes: true,
  });

  return () => {
    observer?.disconnect();
    for (const entry of registered.values()) entry.disposer();
    registered.clear();
  };
}
