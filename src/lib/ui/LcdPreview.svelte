<script lang="ts">
  // Vorschau des Displays (320 × 240) nach dem Bild der Bedienungsanleitung, Kap. 4.1 „LCD“:
  // Statusleiste mit Symbolen, Datum/Uhrzeit auf blauem Balken, Seite A groß (Kanaltyp, Zeitschlitz, Leistung, Color Code),
  // Seite B kleiner, unten die Softkeys. Farben aus dem gewählten Farbpaket.
  import type { DisplaySettings, ColorPackage } from '../d890/settingswrite';

  let { d, pkg, gps = false, bluetooth = false }: { d: DisplaySettings; pkg: ColorPackage; gps?: boolean; bluetooth?: boolean } = $props();

  const CSS: Record<string, string> = {
    Orange: '#ff9a1f', Rot: '#ff3b30', Gelb: '#ffe14a', Grün: '#3ddc5a', Türkis: '#2ee6d6', Blau: '#3d8bff', Weiß: '#ffffff', Schwarz: '#000000',
  };
  // Beispielkanäle: A ein DMR-Repeater, B der APRS-Kanal
  const A = { type: 'DMR', slot: 'T1', power: 'H', cc: 'C01', name: 'OE2XZR Gais 70 D', freq: ['438.600', '00'], zone: 'OE2 Salzburg' };
  const B = { type: 'ANA', slot: '', power: 'H', cc: '', name: 'APRS', freq: ['144.800', '00'], zone: 'APRS' };
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  const stamp = `${two(now.getFullYear() % 100)}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}`;
  const dim = $derived(d.nightMode ? 0.55 : 0.75 + d.brightness * 0.05);
</script>

<svg class="lcd" viewBox="0 0 320 240" role="img" aria-label="Vorschau des Displays" style="filter: brightness({dim})">
  <rect width="320" height="240" fill="#000" />

  <!-- Statusleiste: Signal Hauptseite links; rechts GPS, Bluetooth, Posteingang, Akku, Signal Nebenseite -->
  <g fill="#fff">
    {#each [0, 1, 2, 3] as i (i)}<rect x={4 + i * 4} y={14 - i * 3} width="3" height={3 + i * 3} />{/each}
    {#each [0, 1, 2, 3] as i (i)}<rect x={300 + i * 4} y={14 - i * 3} width="3" height={3 + i * 3} />{/each}
  </g>
  {#if gps}<text x="196" y="15" class="icon" fill="#3ddc5a">⌖</text>{/if}
  {#if bluetooth}<text x="214" y="15" class="icon small" fill="#3d8bff">BT</text>{/if}
  <rect x="242" y="5" width="14" height="10" fill="none" stroke="#fff" stroke-width="1.4" />
  <path d="M242 5 l7 5 l7 -5" fill="none" stroke="#fff" stroke-width="1.2" />
  <rect x="266" y="5" width="22" height="10" fill="none" stroke="#fff" stroke-width="1.4" />
  <rect x="268" y="7" width="16" height="6" fill="#3ddc5a" /><rect x="288" y="8" width="2" height="4" fill="#fff" />

  <!-- Datum und Uhrzeit -->
  <rect y="19" width="320" height="20" fill="#0e3a57" />
  {#if d.showTime}<text x="8" y="34" class="t16" fill={CSS[pkg.standby]}>{stamp}</text>{/if}

  <!-- Seite A -->
  {#if d.dmrInfo.type}<rect x="6" y="44" width="36" height="14" fill="#1f6fd1" /><text x="9" y="55" class="t12" fill="#fff">{A.type}</text>{/if}
  {#if d.dmrInfo.slot}<rect x="196" y="44" width="22" height="14" fill="#1f6fd1" /><text x="199" y="55" class="t12" fill="#fff">{A.slot}</text>{/if}
  <rect x="8" y="64" width="15" height="15" fill="#d6332a" /><text x="11" y="76" class="t13" fill="#fff">{A.power}</text>
  {#if d.dmrInfo.colorCode}<text x="5" y="98" class="t14" fill="#fff">{A.cc}</text>{/if}
  {#if d.showFrequency}
    <text x="48" y="96" class="t34" fill={CSS[pkg.channel[0]]}>{A.freq[0]}<tspan class="t20">{A.freq[1]}</tspan></text>
  {:else}
    <text x="48" y="94" class="t22" fill={CSS[pkg.channel[0]]}>{A.name}</text>
  {/if}
  <text x="184" y="122" class="t17" text-anchor="middle" fill={CSS[pkg.zone[0]]}>{A.zone}</text>

  <!-- Seite B -->
  {#if d.subChannel}
    <text x="9" y="148" class="t12" fill="#fff">{B.type}</text>
    <rect x="8" y="156" width="15" height="15" fill="#d6332a" /><text x="11" y="168" class="t13" fill="#fff">{B.power}</text>
    {#if d.showFrequency}
      <text x="48" y="178" class="t26" fill={CSS[pkg.channel[1]]}>{B.freq[0]}<tspan class="t16">{B.freq[1]}</tspan></text>
    {:else}
      <text x="48" y="176" class="t20" fill={CSS[pkg.channel[1]]}>{B.name}</text>
    {/if}
    <text x="184" y="200" class="t15" text-anchor="middle" fill={CSS[pkg.zone[1]]}>{B.zone}</text>
  {/if}

  <!-- Softkeys -->
  <text x="6" y="232" class="t22" fill="#fff">Menu</text>
  <text x="160" y="232" class="t22" text-anchor="middle" fill="#fff">Zone⇕</text>
  <text x="314" y="232" class="t22" text-anchor="end" fill="#fff">List</text>
</svg>

<style>
  .lcd { width: 100%; max-width: 20rem; height: auto; display: block; border-radius: 6px; border: 6px solid #1b1d21; box-sizing: border-box; }
  text { font-family: 'DejaVu Sans Mono', ui-monospace, monospace; font-weight: 700; }
  .icon { font-size: 15px; }
  .icon.small { font-size: 11px; }
  .t12 { font-size: 12px; } .t13 { font-size: 13px; } .t14 { font-size: 14px; } .t15 { font-size: 15px; } .t16 { font-size: 16px; }
  .t17 { font-size: 17px; } .t20 { font-size: 20px; } .t22 { font-size: 22px; } .t26 { font-size: 26px; } .t34 { font-size: 34px; }
</style>
