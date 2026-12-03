<script lang="ts">
  // Startbild: eigenes Bild auf 160 × 128 bringen, ansehen, als BMP speichern oder ins Funkgerät schreiben.
  import { BOOT_IMAGE, bootImageRegions, decodeBootImage, encodeBootImage, imageToBootRgba, rgbaToBmp } from '../d890/bootimage';
  import { readRegions } from '../d890/write';
  import { radio } from '../radio/connection.svelte';
  import { startWrite, writeBusy } from '../d890/writejob.svelte';
  import WriteStatus from './WriteStatus.svelte';
  import { i18n, tr } from '../i18n.svelte';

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
      .catch(() => { raw = null; error = tr('Diese Datei kann der Browser nicht als Bild öffnen.', 'The browser cannot open this file as an image.'); });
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
      if (!current) error = tr('Im Funkgerät ist kein eigenes Startbild gespeichert.', 'There is no custom boot image stored in the radio.');
    } catch (e) {
      error = (e as Error).message;
    } finally {
      reading = false;
    }
  }

  async function writeToRadio() {
    if (!raw) return;
    if (!confirm(tr('Startbild ins Funkgerät schreiben?\n\nDas bisherige Bild wird vorher als Rückgängig-Datei gespeichert.\nDanach startet das Funkgerät neu.',
      'Write the boot image to the radio?\n\nThe previous picture is saved as an undo file first.\nThe radio restarts afterwards.'))) return;
    await startWrite('bootimage', bootImageRegions(raw), 'd890uv-startbild-vorher');
  }
</script>

<section class="card">
  <h2>{tr('Startbild', 'Boot image')}</h2>
  <p class="hint">{tr(`Das Bild, das beim Einschalten erscheint: ${W} × ${H} Pixel. Jedes Bild (JPEG, PNG, BMP …) wird passend verkleinert. Das Funkgerät zeigt 65 536 Farben; die Vorschau zeigt das Ergebnis genau so.`,
    `The picture shown at power-on: ${W} × ${H} pixels. Any picture (JPEG, PNG, BMP …) is scaled to fit. The radio shows 65,536 colours; the preview shows the result exactly like that.`)}</p>

  <div class="row">
    <label class="file">
      <input type="file" accept="image/*" onchange={pick} />
      <span class="button primary">{tr('Bild auswählen', 'Choose picture')}</span>
    </label>
    <fieldset>
      <label><input type="radio" bind:group={fit} value="cover" /> {tr('Ausfüllen (Ränder abschneiden)', 'Fill (crop edges)')}</label>
      <label><input type="radio" bind:group={fit} value="contain" /> {tr('Ganz zeigen', 'Show whole picture')}</label>
      {#if fit === 'contain'}
        <label>{tr('Randfarbe', 'Border colour')} <input type="color" bind:value={background} /></label>
      {/if}
    </fieldset>
  </div>

  <div class="row previews">
    <figure>
      <canvas width={W} height={H} use:draw={preview}></canvas>
      <figcaption>{file ? file.name : tr('Noch kein Bild ausgewählt', 'No picture chosen yet')}</figcaption>
    </figure>
    {#if current}
      <figure>
        <canvas width={W} height={H} use:draw={current}></canvas>
        <figcaption>{tr('Derzeit im Funkgerät', 'Currently in the radio')}</figcaption>
      </figure>
    {/if}
  </div>

  {#if error}<p class="note error">{error}</p>{/if}

  <div class="buttons">
    <button disabled={!preview} onclick={saveBmp}>{tr('Als BMP für die Original-Software speichern', 'Save as BMP for the original software')}</button>
    <button disabled={radio.state !== 'connected' || reading || writeBusy()} onclick={readCurrent}>
      {reading ? tr('Lese …', 'Reading …') : tr('Bild im Funkgerät ansehen', 'View picture in the radio')}
    </button>
    <button class="primary" disabled={!raw || radio.state !== 'connected' || writeBusy()}
            title={radio.state !== 'connected' ? tr('Zuerst oben mit dem Funkgerät verbinden', 'First connect to the radio at the top') : ''} onclick={writeToRadio}>
      {tr('Ins Funkgerät schreiben', 'Write to radio')}
    </button>
  </div>
  <WriteStatus kind="bootimage" what={tr('das Startbild', 'the boot image')} done={tr('Das Startbild steht vollständig im Funkgerät.', 'The boot image is completely in the radio.')} />

  <p class="note">{#if i18n.lang === 'de'}Damit das Bild erscheint, auf der Seite <b>Einstellungen → Einschalten → Anzeige beim Einschalten</b>
    „eigenes Bild“ wählen (ist vorausgewählt) und die Einstellungen ins Funkgerät schreiben. Am Gerät selbst lässt
    sich das nicht umstellen.{:else}For the picture to appear, select "own picture" on the page <b>Settings → Power-on → Power-on display</b>
    (preselected) and write the settings to the radio. This cannot be changed on the radio itself.{/if}</p>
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
