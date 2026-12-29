<script setup lang="ts">
const route = useRoute();

// Canonical URLs use the trailing-slash form: it's what Cloudflare Pages
// actually serves with a 200 (the bare path 308s to it). No query or hash.
const canonical = computed(() => {
  const path = route.path.replace(/\/+$/, '');
  return `https://webmcpui.com${path}/`;
});

useHead({ link: [{ rel: 'canonical', href: canonical }] });
useSeoMeta({ ogUrl: canonical });
</script>

<template>
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
</template>
