<script setup lang="ts">
const title = 'WebMCP Inspector — webmcpui';
const description =
  'A workbench over the real document.modelContext: see the tools this page publishes, call them the way an agent would, and read exactly what the host returns.';

useSeoMeta({
  title,
  description,
  ogTitle: title,
  twitterTitle: title,
  ogDescription: description,
  twitterDescription: description,
});
</script>

<template>
  <section class="px-6 pb-24 pt-16">
    <div class="mx-auto max-w-6xl">
      <p class="font-mono text-sm text-muted-foreground">webmcpui / inspector</p>
      <h1 class="mt-3 max-w-3xl text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
        <span class="text-foreground">WebMCP Inspector.</span>{{ ' ' }}
        <span class="text-muted-foreground">The host, as the agent sees it.</span>
      </h1>
      <p class="mt-4 max-w-2xl text-muted-foreground">
        Every tool this page registers on <code class="font-mono text-foreground">document.modelContext</code>, with the
        schema and annotations the host reports. Call one with arguments the way an agent would, and read the raw
        string or the exception that came back. The probe tools are there to answer one question on a real browser:
        when a tool fails, what reaches the caller?
      </p>

      <div class="mt-10">
        <ClientOnly>
          <SiteInspector />
          <template #fallback>
            <div class="rounded-card border border-border bg-card" style="height: 28rem" />
          </template>
        </ClientOnly>
      </div>

      <div class="prose-sm mt-12 max-w-2xl text-sm text-muted-foreground">
        <h2 class="text-base font-semibold text-foreground">What to try</h2>
        <ol class="mt-2 list-decimal space-y-1 pl-5">
          <li>Execute <span class="font-mono">inspector-soft-fail</span>: the result arrives as a string with <span class="font-mono">ok: false</span> and its message intact.</li>
          <li>Execute <span class="font-mono">inspector-hard-fail</span> and <span class="font-mono">inspector-dom-fail</span>: the promise rejects. Compare the name and message the host kept with what the tool threw.</li>
          <li>Execute <span class="font-mono">inspector-slow</span> and press Cancel: that is an agent abandoning a call.</li>
          <li>Fill the Note field through <span class="font-mono">fill-note</span>, then click <span class="font-mono">click-ping</span>: real elements, real schemas.</li>
          <li>Press <strong>Copy report</strong> and paste it into an issue. On Chrome or Edge with the origin trial, that report is the ground truth this library is designed against.</li>
        </ol>
      </div>
    </div>
  </section>
</template>
