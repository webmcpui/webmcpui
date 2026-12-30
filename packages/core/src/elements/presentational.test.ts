import { fixture, html, expect } from '@open-wc/testing';
import { defineComponents } from '../register.js';
import type { WmcpBadge } from './badge.js';
import type { WmcpSeparator } from './separator.js';
import type { WmcpAlert } from './alert.js';
import type { WmcpProgress } from './progress.js';
import type { WmcpAvatar } from './avatar.js';
import type { WmcpTooltip } from './tooltip.js';
import type { WmcpCard } from './card.js';
import type { WmcpSkeleton } from './skeleton.js';
import type { WmcpSpinner } from './spinner.js';

before(() => defineComponents());

describe('presentational elements', () => {
  it('wmcp-badge renders its slotted content and reflects variant', async () => {
    const el = await fixture<WmcpBadge>(
      html`<wmcp-badge variant="destructive">3 failed</wmcp-badge>`,
    );
    expect(customElements.get('wmcp-badge')).to.exist;
    expect(el.getAttribute('variant')).to.equal('destructive');
    expect(el.shadowRoot!.querySelector('slot')).to.exist;
    expect(el.textContent?.trim()).to.equal('3 failed');
  });

  it('wmcp-separator registers with role=separator', async () => {
    const el = await fixture<WmcpSeparator>(html`<wmcp-separator></wmcp-separator>`);
    expect(customElements.get('wmcp-separator')).to.exist;
    expect(el.getAttribute('role')).to.equal('separator');
  });

  it('wmcp-separator marks vertical orientation for a11y', async () => {
    const el = await fixture<WmcpSeparator>(
      html`<wmcp-separator orientation="vertical"></wmcp-separator>`,
    );
    expect(el.getAttribute('aria-orientation')).to.equal('vertical');
  });

  it('wmcp-alert renders title + message and roles by severity', async () => {
    const err = await fixture<WmcpAlert>(
      html`<wmcp-alert variant="error" title="Failed">Card declined</wmcp-alert>`,
    );
    expect(err.getAttribute('role')).to.equal('alert');
    expect(err.shadowRoot!.querySelector('.title')?.textContent).to.equal('Failed');
    const info = await fixture<WmcpAlert>(html`<wmcp-alert>Heads up</wmcp-alert>`);
    expect(info.getAttribute('role')).to.equal('status');
  });

  it('wmcp-alert re-evaluates role when variant changes at runtime', async () => {
    // Regression: role was set once in connectedCallback and went stale on an
    // info→error escalation, so the error was never announced assertively.
    const el = await fixture<WmcpAlert>(html`<wmcp-alert>Heads up</wmcp-alert>`);
    expect(el.getAttribute('role')).to.equal('status');
    el.variant = 'error';
    await el.updateComplete;
    expect(el.getAttribute('role')).to.equal('alert');
    el.variant = 'info';
    await el.updateComplete;
    expect(el.getAttribute('role')).to.equal('status');
  });

  it('wmcp-separator syncs aria-orientation when orientation changes', async () => {
    // Regression: aria-orientation was set once and not cleared when flipped
    // back to horizontal.
    const el = await fixture<WmcpSeparator>(
      html`<wmcp-separator orientation="vertical"></wmcp-separator>`,
    );
    await el.updateComplete;
    expect(el.getAttribute('aria-orientation')).to.equal('vertical');
    el.orientation = 'horizontal';
    await el.updateComplete;
    expect(el.hasAttribute('aria-orientation')).to.be.false;
  });

  it('wmcp-progress wires progressbar a11y from value/max', async () => {
    const el = await fixture<WmcpProgress>(
      html`<wmcp-progress value="30" max="120"></wmcp-progress>`,
    );
    await el.updateComplete;
    expect(el.getAttribute('role')).to.equal('progressbar');
    expect(el.getAttribute('aria-valuenow')).to.equal('30');
    expect(el.getAttribute('aria-valuemax')).to.equal('120');
    // Indeterminate when value is omitted.
    const ind = await fixture<WmcpProgress>(html`<wmcp-progress></wmcp-progress>`);
    await ind.updateComplete;
    expect(ind.hasAttribute('aria-valuenow')).to.be.false;
  });

  it('wmcp-progress clamps aria-valuenow to max and survives max<=0', async () => {
    // Regression: aria-valuenow was reported unclamped (could exceed max) and the
    // width calc divided by max with no guard for max<=0 (NaN/Infinity).
    const over = await fixture<WmcpProgress>(
      html`<wmcp-progress value="200" max="100"></wmcp-progress>`,
    );
    await over.updateComplete;
    expect(over.getAttribute('aria-valuenow')).to.equal('100');
    const bar = over.shadowRoot!.querySelector('.bar') as HTMLElement;
    expect(bar.style.width).to.equal('100%');

    const zeroMax = await fixture<WmcpProgress>(
      html`<wmcp-progress value="10" max="0"></wmcp-progress>`,
    );
    await zeroMax.updateComplete;
    const zbar = zeroMax.shadowRoot!.querySelector('.bar') as HTMLElement;
    // No NaN/Infinity in the width; bar collapses to 0.
    expect(zbar.style.width === '0%' || zbar.style.width === '').to.be.true;
    expect(zeroMax.getAttribute('aria-valuenow')).to.equal('0');
  });

  it('wmcp-avatar shows the image, falling back to text on error', async () => {
    const el = await fixture<WmcpAvatar>(
      html`<wmcp-avatar src="/x.png" alt="Ada" fallback="AD"></wmcp-avatar>`,
    );
    expect(el.shadowRoot!.querySelector('img')).to.exist;
    el.shadowRoot!.querySelector('img')!.dispatchEvent(new Event('error'));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('img')).to.not.exist;
    expect(el.shadowRoot!.textContent).to.contain('AD');
  });

  it('wmcp-tooltip is a hover-mode popover (role=tooltip)', async () => {
    const el = await fixture<WmcpTooltip>(
      html`<wmcp-tooltip label="Help">Tip</wmcp-tooltip>`,
    );
    expect(customElements.get('wmcp-tooltip')).to.exist;
    expect(el.trigger).to.equal('hover');
    expect(el.shadowRoot!.querySelector('.panel')!.getAttribute('role')).to.equal(
      'tooltip',
    );
  });

  it('wmcp-card is a presentational surface that slots its content', async () => {
    const el = await fixture<WmcpCard>(
      html`<wmcp-card><h3>Title</h3><p>Body</p></wmcp-card>`,
    );
    expect(customElements.get('wmcp-card')).to.exist;
    expect(el.shadowRoot!.querySelector('slot')).to.exist;
    // No agent surface — a card exposes no WebMCP tool.
    expect(el.hasAttribute('role')).to.be.false;
    expect(el.textContent).to.contain('Body');
  });

  it('wmcp-skeleton is decorative and hidden from assistive tech', async () => {
    const el = await fixture<WmcpSkeleton>(html`<wmcp-skeleton></wmcp-skeleton>`);
    expect(customElements.get('wmcp-skeleton')).to.exist;
    expect(el.getAttribute('aria-hidden')).to.equal('true');
  });

  it('wmcp-spinner is role=status and mirrors its label to aria-label', async () => {
    const el = await fixture<WmcpSpinner>(html`<wmcp-spinner></wmcp-spinner>`);
    await el.updateComplete;
    expect(el.getAttribute('role')).to.equal('status');
    expect(el.getAttribute('aria-label')).to.equal('Loading…');
    el.label = 'Saving…';
    await el.updateComplete;
    expect(el.getAttribute('aria-label')).to.equal('Saving…');
  });

  it('card, alert, badge and spinner keep their box under a page-level reset', async () => {
    // Regression: the box was painted on :host, which any document rule beats,
    // so a reset such as Tailwind's preflight stripped padding and border.
    const reset = document.createElement('style');
    reset.textContent =
      '*, ::before, ::after { box-sizing: border-box; border: 0 solid; margin: 0; padding: 0; }';
    document.head.append(reset);
    try {
      const card = await fixture<WmcpCard>(html`<wmcp-card>Body</wmcp-card>`);
      const alert = await fixture<WmcpAlert>(html`<wmcp-alert>Heads up</wmcp-alert>`);
      const badge = await fixture<WmcpBadge>(html`<wmcp-badge>New</wmcp-badge>`);
      const spinner = await fixture<WmcpSpinner>(html`<wmcp-spinner></wmcp-spinner>`);
      const [cardBase, alertBase, badgeBase, spinnerBase] = await Promise.all(
        [card, alert, badge, spinner].map(async (el) => {
          await el.updateComplete;
          const base = el.shadowRoot!.querySelector('.base')!;
          expect(base.getAttribute('part')).to.equal('base');
          return getComputedStyle(base);
        }),
      );
      expect(cardBase.paddingTop).to.equal('20px');
      expect(cardBase.borderTopWidth).to.equal('1px');
      expect(alertBase.paddingLeft).to.equal('16px');
      expect(alertBase.borderLeftWidth).to.equal('3px');
      expect(badgeBase.paddingLeft).to.equal('8px');
      expect(badgeBase.borderTopWidth).to.equal('1px');
      expect(spinnerBase.borderTopWidth).to.equal('2px');
    } finally {
      reset.remove();
    }
  });
});
