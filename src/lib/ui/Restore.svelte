<script lang="ts">
  // Restore a full backup to the radio: 1. compare (read current state, save it as undo file), 2. write.
  import { radio, withLink } from '../radio/connection.svelte';
  import { createBackup, serializeBackup, type Backup } from '../d890/backup';
  import { incompatibleReason, planRestore } from '../d890/restore';
  import { saveFile, startPlannedWrite, writeJob } from '../d890/writejob.svelte';
  import { onDestroy } from 'svelte';
  import WriteStatus from './WriteStatus.svelte';
  import { i18n, tr } from '../i18n.svelte';

  let { backup }: { backup: Backup } = $props();

  // The radio's state read in step 1, valid only for that connection and that backup
  let compared = $state<{ current: Backup; link: unknown; backup: Backup } | null>(null);
  const current = $derived(compared && compared.link === radio.link && compared.backup === backup ? compared.current : null);
  let includeUnknown = $state(false);
  let reading = $state<{ done: number; total: number } | null>(null);
  let abort: AbortController | null = null;
  let error = $state<string | null>(null);

  const incompatible = $derived(radio.identity ? incompatibleReason(backup.radio, radio.identity) : null);
  const plan = $derived(current ? planRestore(backup.regions, current.regions, includeUnknown) : null);
  const blocks = $derived(plan ? plan.regions.reduce((s, r) => s + r.data.length / 16, 0) : 0);
  const unknownCount = $derived(plan ? plan.changes.filter((c) => c.action === 'unknown').length : 0);
  // ~1,700 blocks per second (contacts, round 8: 15,291 blocks in 9 s)
  const minutes = $derived(Math.max(1, Math.ceil(blocks / 1700 / 60)));
  const hex = (a: number) => `0x${a.toString(16).toUpperCase().padStart(8, '0')}`;
  const locale = $derived(i18n.lang === 'en' ? 'en-GB' : 'de-AT');

  // Leaving the page would hide the progress and the result: stop reading and free the cable
  onDestroy(() => abort?.abort());

  async function compare() {
    const link = radio.link;
    if (!link || radio.busy) return;
    error = null; compared = null;
    abort = new AbortController();
    reading = { done: 0, total: 1 };
    try {
      const b = (await withLink((l, id) => createBackup(l, id, (phase, done, total) => (reading = { done: phase === 'scan' ? done / total / 2 : 0.5 + done / total / 2, total: 1 }), abort!.signal)))!;
      const stamp = b.createdAt.slice(0, 16).replace(/[:T]/g, '-');
      saveFile(`d890uv-vor-wiederherstellung-${stamp}.json`, serializeBackup(b));
      compared = { current: b, link, backup };
    } catch (e) {
      error = e instanceof DOMException && e.name === 'AbortError' ? tr('Abgebrochen.', 'Cancelled.') : (e as Error).message;
    } finally {
      reading = null; abort = null;
    }
  }

  async function restore() {
    if (!plan?.regions.length) return;
    const ok = confirm(tr(
      `Sicherung vom ${new Date(backup.createdAt).toLocaleString(locale)} ins Funkgerät schreiben?\n\n${plan.changes.filter((c) => c.action === 'write').length} Bereiche, etwa ${minutes} min. Der bisherige Stand liegt als Rückgängig-Datei in den Downloads.`,
      `Write the backup of ${new Date(backup.createdAt).toLocaleString(locale)} to the radio?\n\n${plan.changes.filter((c) => c.action === 'write').length} areas, about ${minutes} min. The previous state is in your downloads as an undo file.`));
    if (!ok) return;
    const regions = plan.regions;
    compared = null; // after the write the radio has a new state
    await startPlannedWrite('restore', regions);
  }
</script>

<section class="restore">
  <span class="label">{tr('Ins Funkgerät zurückschreiben', 'Restore to the radio')}</span>
  {#if radio.state !== 'connected'}
    {#if writeJob.kind !== 'restore'}<p class="hint">{tr('Funkgerät verbinden, um diese Sicherung zurückzuschreiben.', 'Connect the radio to restore this backup.')}</p>{/if}
  {:else if incompatible}
    <p class="note error">{incompatible} {tr('Zurückschreiben ist deshalb gesperrt.', 'Restoring is therefore blocked.')}</p>
  {:else if reading}
    <p>{tr('Lese den aktuellen Stand des Funkgeräts …', 'Reading the current state of the radio …')} <progress value={reading.done}></progress>
      <button onclick={() => abort?.abort()}>{tr('Abbrechen', 'Cancel')}</button></p>
  {:else if !plan}
    <p class="hint">{tr('Schritt 1: Den aktuellen Stand lesen (ca. 3 Minuten) und mit der Sicherung vergleichen. Der aktuelle Stand wird dabei als Rückgängig-Datei gespeichert. Es wird nichts verändert.',
      'Step 1: read the current state (about 3 minutes) and compare it with the backup. The current state is saved as an undo file. Nothing is changed.')}</p>
    <button onclick={compare} disabled={radio.busy}>{tr('Vergleichen', 'Compare')}</button>
  {:else if !plan.changes.length}
    <p class="note">{tr('Das Funkgerät hat bereits genau den Stand dieser Sicherung – es gibt nichts zu schreiben.', 'The radio already has exactly the state of this backup – there is nothing to write.')}</p>
  {:else}
    <p class="hint">{tr('Schritt 2: Diese Bereiche unterscheiden sich und werden geschrieben. Alles andere bleibt unverändert.', 'Step 2: these areas differ and will be written. Everything else stays unchanged.')}</p>
    <table>
      <thead><tr><th>{tr('Adresse', 'Address')}</th><th>{tr('Inhalt', 'Content')}</th><th>{tr('Aktion', 'Action')}</th></tr></thead>
      <tbody>
        {#each plan.changes as c (c.addr)}
          <tr class={c.action}>
            <td>{hex(c.addr)}</td>
            <td>{c.name ?? tr('unbekannt', 'unknown')}</td>
            <td>{c.action === 'write' ? tr(`schreiben (${c.blocks.toLocaleString(locale)} Blöcke)`, `write (${c.blocks.toLocaleString(locale)} blocks)`)
              : c.action === 'unknown' ? tr('übersprungen', 'skipped')
              : c.action === 'cannot-clear' ? tr('bleibt: in der Sicherung leer, Leeren nicht möglich', 'stays: empty in the backup, cannot be emptied')
              : `${tr('Fehler', 'error')}: ${c.reason}`}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    {#if unknownCount || includeUnknown}
      <label class="check"><input type="checkbox" bind:checked={includeUnknown} />
        {tr('Auch Bereiche schreiben, deren Inhalt Anyway nicht kennt (nicht erprobt)', 'Also write areas whose content Anyway does not know (untested)')}</label>
    {/if}
    {#if plan.regions.length}
      <button class="primary" onclick={restore} disabled={radio.busy}>{tr(`Zurückschreiben (ca. ${minutes} min)`, `Restore (about ${minutes} min)`)}</button>
    {/if}
  {/if}
  {#if error}<p class="note error">{error}</p>{/if}
  <WriteStatus kind="restore" what={tr('die Sicherung', 'the backup')} done={tr('das Funkgerät hat die Sicherung vollständig übernommen.', 'the radio has fully applied the backup.')} />
</section>

<style>
  .restore { margin-top: 1.2rem; padding-top: 1rem; border-top: 1px solid var(--border); }
  table { margin: 0.6rem 0; font-size: 0.9em; }
  tr.unknown td, tr.cannot-clear td { color: var(--muted); }
  tr.error td { color: var(--danger, #e06c75); }
  .check { display: block; margin: 0.6rem 0; }
  progress { vertical-align: middle; }
</style>
