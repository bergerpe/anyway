<script lang="ts">
  import Wizard from './lib/ui/Wizard.svelte';
  import Device from './lib/ui/Device.svelte';
  import Sources from './lib/ui/Sources.svelte';

  let tab = $state<'wizard' | 'device'>('wizard');
</script>

<header>
  <div class="brand">
    <strong>Anyway</strong>
    <span class="hint">AnyTone AT-D890UV programmieren – im Browser, auf jedem System</span>
  </div>
  <nav>
    <button class:active={tab === 'wizard'} onclick={() => (tab = 'wizard')}>Einrichten</button>
    <button class:active={tab === 'device'} onclick={() => (tab = 'device')}>Gerät</button>
  </nav>
</header>

<main>
  {#if tab === 'wizard'}
    <Wizard />
  {:else}
    <Device />
  {/if}
</main>

<footer>
  <Sources />
  <p class="hint">Anyway – PolyForm Noncommercial 1.0.0 · © 2026 Peter Berger, OE2PDR · Frühe Entwicklungsversion</p>
</footer>

<style>
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 1rem;
    padding: 0.9rem 1.5rem;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
  }
  .brand { display: flex; gap: 0.75rem; align-items: baseline; flex-wrap: wrap; }
  .brand strong { font-size: 1.25rem; }
  nav { display: flex; gap: 0.5rem; }
  nav button.active { background: var(--accent-soft); border-color: var(--accent); }
  main { max-width: 960px; margin: 2rem auto; padding: 0 1rem; }
  footer { max-width: 960px; margin: 3rem auto 2rem; padding: 0 1rem; }
</style>
