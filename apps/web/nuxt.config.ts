import { readdirSync, readFileSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';

// --- Google tags ------------------------------------------------------------
// Google Tag Manager container for webmcpui.com. GA4 lives INSIDE GTM (a
// "Google Tag" with the G-… measurement ID, published from the GTM UI), so
// analytics changes never need a site deploy. An empty ID omits the snippet
// entirely — set it once the container exists.
const GTM_ID = 'GTM-WBFMN73R';
// Search Console fallback: the `google-site-verification` meta token. Not
// needed when verifying a Domain property over DNS (the recommended path) or
// via the GTM container above; empty omits the tag.
const GOOGLE_SITE_VERIFICATION = '';
// Keep tracking out of `nuxt dev`; `nuxt build`/`generate` run as production.
const isProdBuild = process.env.NODE_ENV === 'production';

// Every <wmcp-*> tag @webmcpui/core ships, read from each element class's
// `static tagName` so a new element needs no edit here. Read from source, not
// imported: `nuxt prepare` runs on install, before core is built.
const ELEMENTS_DIR = new URL('../../packages/core/src/elements/', import.meta.url);
const WMCP_TAGS = readdirSync(ELEMENTS_DIR).flatMap((file) =>
  Array.from(
    readFileSync(new URL(file, ELEMENTS_DIR), 'utf8').matchAll(
      /static readonly tagName(?:: string)? = '(wmcp-[a-z-]+)'/g,
    ),
    (match) => match[1]!,
  ),
);

// https://nuxt.com/docs/api/configuration/nuxt-config
/**
 * WebMCP origin-trial tokens (see app.head.meta below).
 * - Chrome, https://webmcpui.com (+ subdomains), expires 2027-03-30
 * - Chrome, https://webmcpui.pages.dev (+ subdomains: PR previews), expires 2027-03-30
 * - Edge, https://webmcpui.com (+ subdomains), expires 2027-01-14
 * - Edge, https://webmcpui.pages.dev (+ subdomains: PR previews), expires 2027-01-14
 */
const ORIGIN_TRIAL_TOKENS = [
  'Agpq2qx4bPSK2E+mZoxRMM/rigXkxH/67UGcVDGt1C7XMkxkDg/54todf16iGx/JzDyLpYc0ahUeGtl/qAQHiQ8AAABfeyJvcmlnaW4iOiJodHRwczovL3dlYm1jcHVpLmNvbTo0NDMiLCJmZWF0dXJlIjoiV2ViTUNQIiwiZXhwaXJ5IjoxODA2MzY0ODAwLCJpc1N1YmRvbWFpbiI6dHJ1ZX0=',
  'Ar8pDtBg5aojOl6ikszObS87VQck2wNI2wvkAjX+Ba3pJe+Uou52Y2Wio6Vp2CFUuPo+3m1cOZewkt2TAmmD+gwAAABleyJvcmlnaW4iOiJodHRwczovL3dlYm1jcHVpLnBhZ2VzLmRldjo0NDMiLCJmZWF0dXJlIjoiV2ViTUNQIiwiZXhwaXJ5IjoxODA2MzY0ODAwLCJpc1N1YmRvbWFpbiI6dHJ1ZX0=',
  'A5YyxfLgv+4SY8dOnQPhG+HUdFvnWjbokGHiynSWK8++39VJAYsD+2Te9yGVJVwIhSg3FnkbmXO87Xh35+jMJqkAAABfeyJvcmlnaW4iOiJodHRwczovL3dlYm1jcHVpLmNvbTo0NDMiLCJmZWF0dXJlIjoiV2ViTUNQIiwiZXhwaXJ5IjoxNzk5OTU2OTQwLCJpc1N1YmRvbWFpbiI6dHJ1ZX0=',
  'AyjveduGHhBtKN5EBbLFHZpbLczxdUGc29d4vGSurjtgH5YXnIH7wFvLszx+k29I/rk8RryUGYDDHgXPpg1JZSAAAABleyJvcmlnaW4iOiJodHRwczovL3dlYm1jcHVpLnBhZ2VzLmRldjo0NDMiLCJmZWF0dXJlIjoiV2ViTUNQIiwiZXhwaXJ5IjoxNzk5OTU3MDY4LCJpc1N1YmRvbWFpbiI6dHJ1ZX0=',
];

export default defineNuxtConfig({
  compatibilityDate: '2025-01-01',
  devtools: { enabled: true },

  experimental: {
    defaults: {
      // Cloudflare Pages serves the trailing-slash URL with a 200 and 308s the
      // bare path, so every internal link (markdown links too) renders with it.
      nuxtLink: { trailingSlash: 'append' },
    },
  },

  modules: ['@nuxt/content', '@nuxtjs/color-mode', '@nuxt/icon', '@nuxt/fonts'],

  content: {
    // Code blocks: Shiki themes for light + dark, driven by the `.dark` class.
    build: {
      markdown: {
        highlight: {
          // Ayu Dark for dark mode (the dark-first default). Ayu *Light* fails
          // WCAG AA on our near-white code background (strings/tags/attrs land
          // ~2.0–2.4:1, well under 4.5:1), so the light pair is GitHub's
          // contrast-tuned light theme instead.
          theme: {
            default: 'github-light-default',
            dark: 'ayu-dark',
          },
          langs: ['html', 'ts', 'js', 'bash', 'json', 'vue', 'css'],
        },
      },
    },
  },

  // <wmcp-*> tags written straight into markdown: without this the MDC renderer
  // takes them for component names and emits <WmcpCard>, which never upgrades.
  mdc: {
    components: { customElements: WMCP_TAGS },
  },

  css: [
    // Component theme tokens (defines :root + .dark CSS custom properties that
    // the <wmcp-*> elements consume). Loaded before our Tailwind layer so the
    // site can reference the same variables.
    '@webmcpui/tokens/css',
    '~/assets/css/main.css',
  ],

  // The <wmcp-*> custom elements are real DOM custom elements, not Vue
  // components — tell the Vue compiler to leave them alone.
  vue: {
    compilerOptions: {
      isCustomElement: (tag) => tag.startsWith('wmcp-'),
    },
  },

  colorMode: {
    classSuffix: '', // emit `.dark` / `.light` (matches the token CSS selectors)
    preference: 'dark',
    fallback: 'dark',
  },

  fonts: {
    families: [
      { name: 'Inter', provider: 'google' },
      { name: 'JetBrains Mono', provider: 'google' },
    ],
  },

  icon: {
    mode: 'svg',
    // Bundle every icon used in source into the client so the site is fully
    // static — no runtime /api/_nuxt_icon fetch (which a server function would
    // otherwise have to serve).
    clientBundle: {
      scan: true,
      includeCustomCollections: true,
    },
    serverBundle: false,
  },

  vite: {
    plugins: [tailwindcss()],
  },

  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      title: 'webmcpui — agent-aware web components',
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },

        // WebMCP origin-trial tokens: one <meta http-equiv="origin-trial"> per
        // token. A browser uses the first token valid for its origin and
        // ignores the rest, so every origin's token can ship on every page.
        // Tokens are public by design (they bind a feature to an origin and an
        // expiry, nothing secret). Renew at developer.chrome.com/origintrials
        // and developer.microsoft.com/microsoft-edge/origin-trials.
        // One <meta http-equiv="origin-trial"> per token. The head manager
        // dedupes meta tags by their http-equiv value, which silently kept
        // only the last token; a unique key per entry keeps all of them.
        ...ORIGIN_TRIAL_TOKENS.map((content, i) => ({
          key: `origin-trial-${i}`,
          'http-equiv': 'origin-trial',
          content,
        })),
        {
          name: 'description',
          content:
            'Framework-agnostic, WebMCP-native web components. Form primitives your AI agent can fill — with Standard Schema validation and design tokens.',
        },

        // Open Graph (Facebook, LinkedIn, Slack, Discord, iMessage). The image
        // URL must be absolute for scrapers to resolve it.
        { property: 'og:type', content: 'website' },
        { property: 'og:site_name', content: 'webmcpui' },
        {
          property: 'og:title',
          content: 'webmcpui — agent-aware web components',
        },
        {
          property: 'og:description',
          content:
            'Framework-agnostic, WebMCP-native web components. Form primitives your AI agent can fill — with Standard Schema validation and design tokens.',
        },
        { property: 'og:image', content: 'https://webmcpui.com/og.png' },
        { property: 'og:image:width', content: '1200' },
        { property: 'og:image:height', content: '630' },
        {
          property: 'og:image:alt',
          content: 'webmcpui — agent-aware web components for the WebMCP era',
        },

        // Twitter / X large-image card.
        { name: 'twitter:card', content: 'summary_large_image' },
        {
          name: 'twitter:title',
          content: 'webmcpui — agent-aware web components',
        },
        {
          name: 'twitter:description',
          content:
            'Framework-agnostic, WebMCP-native web components. Form primitives your AI agent can fill — with Standard Schema validation and design tokens.',
        },
        { name: 'twitter:image', content: 'https://webmcpui.com/og.png' },

        // Search Console URL-prefix verification (only when a token is set —
        // see GOOGLE_SITE_VERIFICATION above).
        ...(GOOGLE_SITE_VERIFICATION
          ? [
              {
                name: 'google-site-verification',
                content: GOOGLE_SITE_VERIFICATION,
              },
            ]
          : []),

        // Name used by pinned tabs and home-screen shortcuts.
        { name: 'application-name', content: 'webmcpui' },
        { name: 'apple-mobile-web-app-title', content: 'webmcpui' },
      ],
      // Google Search needs a crawlable favicon that is a multiple of 48px and
      // linked from the home page.
      link: [
        { rel: 'icon', href: '/favicon.ico', sizes: '48x48' },
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        {
          rel: 'icon',
          type: 'image/png',
          sizes: '96x96',
          href: '/favicon-96x96.png',
        },
        {
          rel: 'apple-touch-icon',
          sizes: '180x180',
          href: '/apple-touch-icon.png',
        },
        { rel: 'manifest', href: '/site.webmanifest' },
      ],
      script: [
        // Google AdSense site verification.
        {
          src: 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-2861080570176925',
          async: true,
          crossorigin: 'anonymous',
        },
        // Google Tag Manager (production builds only, and only once GTM_ID is
        // set). GA4 page views — including SPA navigations after hydration —
        // come from the Google Tag configured inside the container.
        ...(GTM_ID && isProdBuild
          ? [
              {
                innerHTML:
                  `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});` +
                  `var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';` +
                  `j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})` +
                  `(window,document,'script','dataLayer','${GTM_ID}');`,
              },
            ]
          : []),
      ],
      noscript: [
        // GTM's no-JS fallback, right after <body> opens.
        ...(GTM_ID && isProdBuild
          ? [
              {
                innerHTML: `<iframe src="https://www.googletagmanager.com/ns.html?id=${GTM_ID}" height="0" width="0" style="display:none;visibility:hidden"></iframe>`,
                tagPosition: 'bodyOpen' as const,
              },
            ]
          : []),
      ],
    },
  },

  // Static site: prerender everything to plain HTML for Cloudflare Pages.
  nitro: {
    preset: 'cloudflare-pages',
    prerender: {
      crawlLinks: true,
      routes: ['/'],
    },
  },
});
