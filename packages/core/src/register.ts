import { WmcpInput } from './elements/input.js';
import { WmcpTextarea } from './elements/textarea.js';
import { WmcpSelect } from './elements/select.js';
import { WmcpCheckbox } from './elements/checkbox.js';
import { WmcpRadio, WmcpRadioGroup } from './elements/radio.js';
import { WmcpButton } from './elements/button.js';
import { WmcpDialog } from './elements/dialog.js';
import { WmcpMenu } from './elements/menu.js';
import { WmcpTabs } from './elements/tabs.js';
import { WmcpPopover } from './elements/popover.js';
import { WmcpToast } from './elements/toast.js';
import { WmcpForm } from './elements/form.js';
import { WmcpDatePicker } from './elements/date-picker.js';
import { WmcpSwitch } from './elements/switch.js';
import { WmcpBadge } from './elements/badge.js';
import { WmcpSeparator } from './elements/separator.js';
import { WmcpTooltip } from './elements/tooltip.js';
import { WmcpAlert } from './elements/alert.js';
import { WmcpProgress } from './elements/progress.js';
import { WmcpAvatar } from './elements/avatar.js';
import { WmcpCard } from './elements/card.js';
import { WmcpSkeleton } from './elements/skeleton.js';
import { WmcpSpinner } from './elements/spinner.js';
import { whenToolsReady } from '@webmcpui/webmcp';

interface WmcpElementCtor {
  readonly tagName: string;
  new (): HTMLElement;
}

/** Every custom element this package ships. */
const elements: WmcpElementCtor[] = [
  WmcpInput,
  WmcpTextarea,
  WmcpSelect,
  WmcpCheckbox,
  WmcpRadio,
  WmcpRadioGroup,
  WmcpDatePicker,
  WmcpButton,
  WmcpDialog,
  WmcpMenu,
  WmcpTabs,
  WmcpPopover,
  WmcpToast,
  WmcpForm,
  WmcpSwitch,
  WmcpBadge,
  WmcpSeparator,
  WmcpTooltip,
  WmcpAlert,
  WmcpProgress,
  WmcpAvatar,
  WmcpCard,
  WmcpSkeleton,
  WmcpSpinner,
];

/**
 * Register all webmcpui custom elements. Idempotent — safe to call more than
 * once and safe alongside the CDN bundle (already-defined tags are skipped).
 */
export function defineComponents(): void {
  if (typeof customElements === 'undefined') return;
  for (const ctor of elements) {
    if (!customElements.get(ctor.tagName)) {
      customElements.define(ctor.tagName, ctor);
    }
  }
  // Elements register their tools in connectedCallback, which runs on upgrade
  // — after this call, and after an agent that snapshots `getTools()` on load
  // may already have looked. Tell the host (spec `waitForToolsUntil`, Chrome
  // 160+) to hold "tools ready" until the document has parsed and the
  // upgrades have had a frame to run. No-op without a host.
  whenToolsReady(
    new Promise<void>((resolve) => {
      const settle = () =>
        typeof requestAnimationFrame === 'function'
          ? requestAnimationFrame(() => resolve())
          : resolve();
      if (typeof document !== 'undefined' && document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', settle, { once: true });
      } else {
        settle();
      }
    }),
  );
}
