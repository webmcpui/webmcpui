/**
 * Public API for `@webmcpui/core` — agent-aware, framework-agnostic form
 * controls built on Lit.
 *
 * Importing this module does **not** register the custom elements; call
 * {@link defineComponents} to opt in (the CDN bundle does it automatically).
 * Each `<wmcp-*>` element is a good form control first and, when a WebMCP host
 * is present, exposes itself as a tool an agent can call.
 *
 * @example
 * ```ts
 * import { defineComponents } from '@webmcpui/core';
 * import '@webmcpui/tokens/css';
 *
 * defineComponents(); // registers <wmcp-input>, <wmcp-select>, …
 * ```
 *
 * @module
 */

export { WmcpFormControl, textFieldStyles } from './elements/form-control.js';
export { WmcpInput, type WmcpInputType } from './elements/input.js';
export { WmcpTextarea } from './elements/textarea.js';
export {
  WmcpSelect,
  type WmcpSelectItem,
  type WmcpSelectOption,
  type WmcpSelectOptionGroup,
} from './elements/select.js';
export { WmcpCheckbox } from './elements/checkbox.js';
export {
  WmcpRadio,
  WmcpRadioGroup,
  type WmcpRadioOption,
} from './elements/radio.js';
export {
  WmcpExposable,
  TOOL_NAME_SEPARATOR,
  joinToolName,
} from './elements/exposable.js';
export { WmcpAction } from './elements/action.js';
export {
  WmcpButton,
  type WmcpButtonVariant,
  type WmcpButtonSize,
  type WmcpButtonType,
} from './elements/button.js';
export { WmcpDialog } from './elements/dialog.js';
export { WmcpMenu, type WmcpMenuItem } from './elements/menu.js';
export { WmcpTabs, type WmcpTabInfo } from './elements/tabs.js';
export {
  WmcpPopover,
  type WmcpPopoverPlacement,
  type WmcpPopoverTrigger,
} from './elements/popover.js';
export {
  WmcpToast,
  type WmcpToastVariant,
  type WmcpToastOptions,
} from './elements/toast.js';
export { WmcpSwitch } from './elements/switch.js';
export { WmcpForm } from './elements/form.js';
export { WmcpDatePicker } from './elements/date-picker.js';
export { WmcpBadge, type WmcpBadgeVariant } from './elements/badge.js';
export { WmcpSeparator } from './elements/separator.js';
export { WmcpTooltip } from './elements/tooltip.js';
export { WmcpAlert, type WmcpAlertVariant } from './elements/alert.js';
export { WmcpProgress } from './elements/progress.js';
export { WmcpAvatar } from './elements/avatar.js';
export { WmcpCard } from './elements/card.js';
export { WmcpSkeleton } from './elements/skeleton.js';
export { WmcpSpinner } from './elements/spinner.js';
export { defineComponents } from './register.js';

// WebMCP exposure layer
export {
  exposeTool,
  getModelContext,
  isValidToolName,
  isWebMCPAvailable,
  sanitizeToolName,
  whenToolsReady,
  type ExposeToolOptions,
  type JSONSchema,
  type ToolDisposer,
  type WebMCP,
  type WebMCPToolAnnotations,
  type WebMCPToolDefinition,
  type WebMCPToolExecuteOptions,
  type WebMCPToolResult,
  type WebMCPToolResultContent,
} from '@webmcpui/webmcp';

// Form-level tools (declarative-API polyfill)
export {
  exposeForm,
  observeDeclarativeForms,
  formInputSchema,
  formToolDefinition,
  runFormTool,
  hasNativeDeclarativeForms,
  formToolOutputSchema,
  type FormToolOptions,
  type FormToolResult,
  type FormField,
} from '@webmcpui/webmcp/forms';

// Tool results
export {
  toolOk,
  toolFailed,
  toolResultSchema,
  type WmcpToolResult,
} from './tool-result.js';

// Standard Schema validation
export {
  validateStandard,
  isStandardSchema,
  type StandardSchemaV1,
  type ValidationOutcome,
} from './standard-schema.js';
