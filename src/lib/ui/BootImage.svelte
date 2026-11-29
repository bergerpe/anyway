<script lang="ts">
  // Startbild: eigenes Bild auf 160 × 128 bringen, ansehen, als BMP speichern oder ins Funkgerät schreiben.
  import { BOOT_IMAGE, bootImageRegions, decodeBootImage, encodeBootImage, imageToBootRgba, rgbaToBmp } from '../d890/bootimage';
  import { readRegions } from '../d890/write';
  import { radio } from '../radio/connection.svelte';
  import { startWrite, writeBusy } from '../d890/writejob.svelte';
  import WriteStatus from './WriteStatus.svelte';

  const { width: W, height: H } = BOOT_IMAGE;

  let file = $state<File | null>(null);
  let fit = $state<'cover' | 'contain'>('cover');
  let background = $state('#000000');
  let raw = $state<Uint8Array | null>(null); // Gerätedaten des neuen Bildes
  let current = $state<Uint8ClampedArray | null>(null); // Bild im Funkgerät
  let error = $state<string | null>(null);
  let reading = $state(false);

  // Neu berechnen, wenn Datei oder Optionen sich ändern
  $effect(() => {
    const f = file, mode = fit, bg = background;
    if (!f) { raw = null; return; }
    imageToBootRgba(f, mode, bg)
      .then((rgba) => { raw = encodeBootImage(rgba); error = null; })
      .catch(() => { raw = null; error = 'Diese Datei kann der Browser nicht als Bild öffnen.'; });
  });

  // Vorschau zeigt, was das Gerät tatsächlich darstellt (nach der Umwandlung in 65 536 Farben)
  const preview = $derived(raw ? decodeBootImage(raw) : null);

  function draw(canvas: HTMLCanvasElement, rgba: Uint8ClampedArray | null) {
    const paint = (px: Uint8ClampedArray | null) => {
      const ctx = canvas.getContext('2d')!;
      if (px) ctx.putImageData(new ImageData(new Uint8ClampedArray(px), W, H), 0, 0);
      else ctx.clearRect(0, 0, W, H);
    };
    paint(rgba);
    return { update: paint };
  }

  function pick(e: Event) {
    file = (e.currentTarget as HTMLInputElement).files?.[0] ?? null;
  }

  function saveBmp() {
    if (!preview) return;
    const url = URL.createObjectURL(new Blob([rgbaToBmp(preview) as BlobPart], { type: 'image/bmp' }));
    Object.assign(document.createElement('a'), { href: url, download: 'startbild-160x128.bmp' }).click();
    URL.revokeObjectURL(url);
  }

  async function readCurrent() {
    const link = radio.link;
    if (!link) return;
    reading = true;
    error = null;
    try {
      const [r] = await readRegions(link, [{ addr: BOOT_IMAGE.addr, data: new Uint8Array(BOOT_IMAGE.size) }]);
      current = r.data.every((b) => b === 0xff) ? null : decodeBootImage(r.data);
      if (!current) error = 'Im Funkgerät ist kein eigenes Startbild gespeichert.';
    } catch (e) {
      error = (e as Error).message;
    } finally {
      reading = false;
    }
  }

  async function writeToRadio() {
    if (!raw) return;
    if (!confirm('Startbild ins Funkgerät schreiben?\n\nDas bisherige Bild wird vorher als Rückgängig-Datei gespeichert.\nDanach startet das Funkgerät neu.')) return;
    await startWrite('bootimage', bootImageRegions(raw), 'd890uv-startbild-vorher');
  }
</script>

<section class="card">
  <h2>Startbild</h2>
  <p class="hint">Das Bild, das beim Einschalten erscheint: {W} × {H} Pixel. Jedes Bild (JPEG, PNG, BMP …) wird
    passend verkleinert. Das Funkgerät zeigt 65 536 Farben; die Vorschau zeigt das Ergebnis genau so.</p>

  <div class="row">
    <label class="file">
      <input type="file" accept="image/*" onchange={pick} />
      <span class="button primary">Bild auswählen</span>
    </label>
    <fieldset>
      <label><input type="radio" bind:group={fit} value="cover" /> Ausfüllen (Ränder abschneiden)</label>
      <label><input type="radio" bind:group={fit} value="contain" /> Ganz zeigen</label>
      {#if fit === 'contain'}
        <label>Randfarbe <input type="color" bind:value={background} /></label>
      {/if}
    </fieldset>
  </div>

  <div class="row previews">
    <figure>
      <canvas width={W} height={H} use:draw={preview}></canvas>
      <figcaption>{file ? file.name : 'Noch kein Bild ausgewählt'}</figcaption>
    </figure>
    {#if current}
      <figure>
        <canvas width={W} height={H} use:draw={current}></canvas>
        <figcaption>Derzeit im Funkgerät</figcaption>
      </figure>
    {/if}
  </div>

  {#if error}<p class="note error">{error}</p>{/if}

  <div class="buttons">
    <button disabled={!preview} onclick={saveBmp}>Als BMP für die Original-Software speichern</button>
    <button disabled={radio.state !== 'connected' || reading || writeBusy()} onclick={readCurrent}>
      {reading ? 'Lese …' : 'Bild im Funkgerät ansehen'}
    </button>
    <button class="primary" disabled={!raw || radio.state !== 'connected' || writeBusy()}
            title={radio.state !== 'connected' ? 'Zuerst oben mit dem Funkgerät verbinden' : ''} onclick={writeToRadio}>
      Ins Funkgerät schreiben
    </button>
  </div>
  <WriteStatus kind="bootimage" what="das Startbild" done="Das Startbild steht vollständig im Funkgerät." />

  <p class="note">Damit das Bild erscheint, auf der Seite <b>Einstellungen → Einschalten → Anzeige beim Einschalten</b>
    „eigenes Bild“ wählen (ist vorausgewählt) und die Einstellungen ins Funkgerät schreiben. Am Gerät selbst lässt
    sich das nicht umstellen.</p>
</section>

<style>
  .row { display: flex; gap: 1.5rem; flex-wrap: wrap; align-items: flex-start; margin-bottom: 1rem; }
  .file input { display: none; }
  .file .button { display: inline-block; padding: 0.45em 1em; border-radius: var(--radius); cursor: pointer; }
  .button.primary { background: var(--accent); color: var(--accent-text); font-weight: 600; }
  fieldset { border: 0; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.3em; }
  figure { margin: 0; }
  canvas { width: 320px; max-width: 100%; aspect-ratio: 160 / 128; image-rendering: pixelated; background: #000;
    border-radius: 6px; display: block; }
  figcaption { font-size: 0.85em; opacity: 0.75; margin-top: 0.3em; }
  .buttons { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-bottom: 0.8rem; }
  .error { border-left-color: #dc2626; }
</style>
