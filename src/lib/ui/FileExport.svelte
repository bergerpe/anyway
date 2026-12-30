<script lang="ts">
  // Result page for radios that are programmed with files: Icom (microSD card) and any analogue radio (CHIRP CSV).
  // Everything is computed in the browser; nothing is sent anywhere.
  import type { RadioConfig } from '../model/config';
  import type { DeviceProfile } from '../devices';
  import type { NutsRegion, RepeaterEntry } from '../data/repeaters';
  import { resolvePosition, type WizardAnswers } from '../planner';
  import { exportIcom } from '../export/icom';
  import { exportChirp } from '../export/chirp';
  import { exportRepeaterList, keepFromIcomList, planRepeaterList, type RptGroup } from '../export/icomrpt';
  import type { ExportFile } from '../export/common';
  import { tr } from '../i18n.svelte';

  let { config, answers, dev, repeaters, regions }: {
    config: RadioConfig; answers: WizardAnswers; dev: DeviceProfile; repeaters: RepeaterEntry[]; regions: Record<string, NutsRegion>;
  } = $props();

  // Optional: an existing Icom repeater list (export from the radio or the list from Icom's website)
  let icomList = $state<{ name: string; groups: RptGroup[]; kept: number; dropped: number } | null>(null);
  let icomError = $state<string | null>(null);
  async function loadIcomList(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    icomError = null;
    if (!file) return;
    try {
      const text = new TextDecoder('windows-1252').decode(await file.arrayBuffer());
      icomList = { name: file.name, ...keepFromIcomList(text, repeaters) };
    } catch (err) { icomList = null; icomError = (err as Error).message; }
  }

  const memory = $derived(dev.transfer === 'sd-card' ? exportIcom(config, dev) : null);
  const rpt = $derived.by(() => {
    if (!dev.repeaterList) return null;
    const hs = answers.hotspot && answers.hotspot.kind !== 'none' && answers.modes.dstar ? answers.hotspot : undefined;
    const groups = planRepeaterList({ country: answers.region, position: resolvePosition(answers), callsign: answers.callsign, data: repeaters,
      regions, hotspot: hs, dvSimplex: !!answers.modes.dstar && answers.features.simplex });
    return exportRepeaterList([...groups, ...(icomList?.groups ?? [])], dev);
  });
  const chirp = $derived(dev.transfer === 'chirp' ? exportChirp(config, dev) : null);

  function save(f: ExportFile) {
    const url = URL.createObjectURL(new Blob([f.content], { type: f.mime }));
    Object.assign(document.createElement('a'), { href: url, download: f.name }).click();
    URL.revokeObjectURL(url);
  }
  const folder = $derived(dev.sdFolder ?? dev.name);
</script>

{#if dev.transfer === 'sd-card' && memory && rpt}
  <h3>{tr('Dateien für die microSD-Karte', 'Files for the microSD card')}</h3>
  <div class="file">
    <div class="head">
      <div><strong>{tr('Speicherkanäle', 'Memory channels')}</strong>
        <span class="hint">{tr(`${memory.channels} Kanäle in ${memory.groups.length} Gruppen`, `${memory.channels} channels in ${memory.groups.length} groups`)}</span></div>
      <button class="primary" onclick={() => save(memory.files[0])}>{memory.files[0].name}</button>
    </div>
    <p class="hint">{tr('Ordner auf der Karte', 'Folder on the card')}: <span class="mono">{folder}/Csv/MemoryCh/</span></p>
    <ul class="groups">{#each memory.groups as g (g.number)}<li><span class="mono">{String(g.number).padStart(2, '0')}</span> {g.name}</li>{/each}</ul>
  </div>
  <div class="file">
    <div class="head">
      <div><strong>{tr('Repeaterliste', 'Repeater list')}</strong>
        <span class="hint">{tr(`${rpt.entries} Einträge in ${rpt.groups.length} Gruppen, mit Standort für „Near Repeater“`, `${rpt.entries} entries in ${rpt.groups.length} groups, with positions for "Near Repeater"`)}</span></div>
      <button class="primary" onclick={() => save(rpt.file)}>{rpt.file.name}</button>
    </div>
    <p class="hint">{tr('Ordner auf der Karte', 'Folder on the card')}: <span class="mono">{folder}/Csv/RptList/</span></p>
    <ul class="groups">{#each rpt.groups as g (g.number)}<li><span class="mono">{g.number}</span> {g.name}</li>{/each}</ul>
  </div>
  {#each [...memory.notes, ...rpt.notes] as n (n)}<p class="note">{n}</p>{/each}

  <details>
    <summary>{tr('Bestehende Icom-Repeaterliste übernehmen (optional)', 'Keep an existing Icom repeater list (optional)')}</summary>
    <p class="hint">{tr('Der Import ersetzt die ganze Repeaterliste im Gerät. Wer D-STAR-Repeater aus Ländern braucht, für die Anyway keine D-STAR-Daten hat (z. B. Deutschland), lädt hier die bisherige Liste: den Export aus dem Gerät (Csv/RptList) oder die Liste von der Icom-Website. Anyway übernimmt daraus nur, was in den eigenen Daten fehlt; die Datei bleibt im Browser.',
      'The import replaces the whole repeater list in the radio. If you need D-STAR repeaters from countries for which Anyway has no D-STAR data (e.g. Germany), load your previous list here: the export from the radio (Csv/RptList) or the list from the Icom website. Anyway only takes what is missing from its own data; the file stays in the browser.')}</p>
    <input type="file" accept=".csv,text/csv" onchange={loadIcomList} />
    {#if icomError}<p class="note error">{icomError}</p>{/if}
    {#if icomList}<p class="hint">{tr(`${icomList.name}: ${icomList.kept} Einträge übernommen (${icomList.groups.map((g) => g.name).join(', ')}), ${icomList.dropped} durch aktuelle Daten ersetzt.`,
      `${icomList.name}: ${icomList.kept} entries kept (${icomList.groups.map((g) => g.name).join(', ')}), ${icomList.dropped} replaced by current data.`)}
      <button class="link" onclick={() => (icomList = null)}>{tr('Entfernen', 'Remove')}</button></p>{/if}
  </details>

  <h3>{tr('So kommen die Daten ins Gerät', 'How to get the data into the radio')}</h3>
  <ol class="steps">
    <li>{tr('Zuerst sichern: MENU › SET › SD Card › Save Setting.', 'Back up first: MENU › SET › SD Card › Save Setting.')}</li>
    <li>{tr('Einmal prüfen: MENU › SET › SD Card › Import/Export › CSV Format › Separator/Decimal muss „Sep [;] Dec [,]“ sein – so sind die Dateien aufgebaut.',
      'Check once: MENU › SET › SD Card › Import/Export › CSV Format › Separator/Decimal must be "Sep [;] Dec [,]" – that is how the files are built.')}</li>
    <li>{tr(`Karte in den Computer stecken und die beiden Dateien in die Ordner oben kopieren (${folder}/Csv/MemoryCh und ${folder}/Csv/RptList).`,
      `Put the card into the computer and copy the two files into the folders above (${folder}/Csv/MemoryCh and ${folder}/Csv/RptList).`)}</li>
    <li>{tr('Karte zurück ins Gerät: MENU › SET › SD Card › Import/Export › Import › Memory CH, die Datei wählen, „YES“.', 'Card back into the radio: MENU › SET › SD Card › Import/Export › Import › Memory CH, pick the file, "YES".')}</li>
    <li>{tr('Ebenso › Import › Repeater List mit der zweiten Datei. Danach das Gerät aus- und einschalten.', 'Likewise › Import › Repeater List with the second file. Then switch the radio off and on.')}</li>
    <li>{tr('Unterwegs: [DR] 1 Sekunde halten, „FROM“ wählen, „Near Repeater“ – das Gerät zeigt die nächsten D-STAR- und FM-Repeater (bis 160 km, braucht GPS oder die letzte Position).',
      'On the move: hold [DR] for 1 second, select "FROM", "Near Repeater" – the radio shows the nearest D-STAR and FM repeaters (up to 160 km, needs GPS or the last position).')}</li>
  </ol>
  <p class="hint">{tr('Ohne GPS: die Speicherkanäle (Taste [V/M]) mit den Gruppen deiner Regionen, Simplex und Hotspot.', 'Without GPS: the memory channels (key [V/M]) with the groups of your regions, simplex and hotspot.')}</p>

{:else if chirp}
  <h3>{tr('Dateien im CHIRP-Format', 'Files in CHIRP format')}</h3>
  <div class="file">
    <div class="head">
      <div><strong>{tr('Alle Kanäle', 'All channels')}</strong>
        <span class="hint">{tr(`${chirp.channels} Kanäle`, `${chirp.channels} channels`)}</span></div>
      <button class="primary" onclick={() => save(chirp.files[0])}>{chirp.files[0].name}</button>
    </div>
  </div>
  {#if chirp.groups.length > 1}
    <p>{tr('Das Format kennt keine Gruppen. Willst du je Gruppe eine eigene Zone, importiere diese Dateien einzeln:', 'The format has no groups. If you want one zone per group, import these files one by one:')}</p>
    <table class="names"><tbody>
      {#each chirp.groups as g, i (g.number)}<tr><td>{g.name}</td><td class="hint">{g.channels} {tr('Kanäle', 'channels')}</td>
        <td><button aria-label={tr(`Speichern: ${g.name}`, `Save: ${g.name}`)} onclick={() => save(chirp.files[i + 1])}>{tr('Speichern', 'Save')}</button></td></tr>{/each}
    </tbody></table>
  {/if}
  {#each chirp.notes as n (n)}<p class="note">{n}</p>{/each}
  <h3>{tr('So kommen die Daten ins Gerät', 'How to get the data into the radio')}</h3>
  <p>{tr('Sichere zuerst die bisherigen Kanäle. Danach:', 'Back up your current channels first. Then:')}</p>
  <ul class="steps">
    <li><strong>CHIRP:</strong> {tr('Gerät auslesen, dann File › Import from file und die CSV-Datei wählen. Anschließend ins Gerät schreiben.', 'Download from the radio, then File › Import from file and pick the CSV file. Then upload to the radio.')}</li>
    <li><strong>Ferrite Console:</strong> {tr('File › Import CHIRP / RepeaterBook… Du kannst die Kanäle in eine neue Zone legen, nach Kanalnummer einfügen oder alle ersetzen.', 'File › Import CHIRP / RepeaterBook… You can add the channels in a new zone, merge them by channel number or replace all.')}</li>
    <li><strong>Spark Studio:</strong> {tr('Unter „Channels“ die Datei als CHIRP-CSV importieren (ab Studio 0.1.6).', 'Import the file as CHIRP CSV under "Channels" (Studio 0.1.6 or later).')}</li>
  </ul>
  <p class="hint">{tr('Prüfe nach dem Import ein paar Kanäle: Ablage, Subton und Sendeleistung.', 'Check a few channels after the import: offset, tone and transmit power.')}</p>
{/if}

<style>
  .file { margin: 0.6rem 0; padding: 0.6rem 0.8rem; border: 1px solid var(--border); border-radius: var(--radius); }
  .file .head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0.6rem; }
  .file .head > div { display: flex; flex-direction: column; gap: 0.1rem; }
  .file .head button { white-space: nowrap; }
  .file p { margin: 0.4rem 0 0; }
  .groups { display: flex; flex-wrap: wrap; gap: 0.3rem; list-style: none; padding: 0; margin: 0.5rem 0 0; font-size: 0.85em; }
  .groups li { padding: 0.1em 0.5em; border: 1px solid var(--border); border-radius: var(--radius); white-space: nowrap; }
  .groups .mono { color: var(--muted); }
  .names { margin: 0.4rem 0; width: auto; }
  .names td { padding: 0.2rem 1rem 0.2rem 0; }
  .steps { padding-left: 1.4rem; }
  .steps li { margin: 0.25rem 0; }
  h3 { margin: 1rem 0 0.4rem; font-size: 1rem; }
  .link { background: none; border: 0; padding: 0; color: var(--accent); cursor: pointer; text-decoration: underline; font: inherit; }
  details { margin: 0.6rem 0; border: 1px solid var(--border); border-radius: var(--radius); padding: 0.45rem 0.8rem; }
  summary { cursor: pointer; }
</style>
