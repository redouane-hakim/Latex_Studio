<script lang="ts">
  import { onMount } from 'svelte';
  import { localStudio, invoke } from './lib/transport';
  import CompilePanel from './components/CompilePanel.svelte';
  import { isLanguage } from './lib/i18n-core';
  import { i18n } from './lib/i18n.svelte';
  let theme = $state(localStorage.getItem('latexed.theme') ?? 'dark');
  let ready = $state(false);
  onMount(() => {
    if (localStudio)
      void invoke<{ theme?: string; language?: string }>('prefs_read')
        .then((p) => {
          if (p.theme) theme = p.theme;
          if (p.language && isLanguage(p.language)) i18n.set(p.language);
        })
        .catch(() => {})
        .finally(() => (ready = true));
  });
  $effect(() => {
    if (ready && localStudio) {
      void invoke('prefs_write', { theme, language: i18n.language }).catch(() => {});
    }
  });
  $effect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('latexed.theme', theme);
    document.documentElement.lang = i18n.language;
    document.documentElement.dir = i18n.direction;
    document.title = 'LaTeXed Studio';
  });
</script>

<a class="skip" href="#workspace">{i18n.t('a11y.skipToContent')}</a>
<main tabindex="-1" id="workspace"><CompilePanel bind:theme /></main>
