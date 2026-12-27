// Channel backup for Spark Studio (Radtel RT-950 PRO with SPARK firmware), format decoded in
// docs/spark-format.md: JSON with 999 channels and a SHA-256 checksum over the compact JSON.
// Spark Studio: load the file as a backup, set the group names in "Group names", write to the radio.

import type { Channel, Power, RadioConfig, Squelch } from '../model/config';
import type { DeviceProfile } from '../devices';
import { fitGroups, uniqueAscii, type ExportResult } from './common';
import { tr } from '../i18n.svelte';

/** Power codes as Spark Studio stores them (confirmed: MIN 8, LOW 3, HIGH 5, MAX 6) */
export const SPARK_POWER: Record<Power, number> = { low: 3, mid: 5, high: 5, turbo: 6 };
/** Icons in the order of Spark Studio's dropdown (0 = none) */
export const SPARK_ICONS = ['', 'Plane', 'Car', 'Boat', 'Train', 'Repeater', 'Satellite', 'Weather', 'Emergency', 'Home', 'Mountain',
  'Truck', 'Helicopter', 'Portable', 'Digital', 'Favorite', 'Work'] as const;
const ICON = (name: (typeof SPARK_ICONS)[number]) => SPARK_ICONS.indexOf(name);

/** Tone: 0 off, CTCSS Hz × 10, DCS 0x8000 (inverted 0xC000) + octal code */
export function sparkTone(t: Squelch | undefined): number {
  if (!t) return 0;
  if (t.kind === 'ctcss') return Math.round(t.hz * 10);
  return (t.inverted ? 0xc000 : 0x8000) + parseInt(String(t.code), 8);
}

interface SparkChannel {
  number: number; programmed: boolean; name: string; rxHz: number | null; txHz: number | null; rxTone: number | null;
  txTone: number | null; modulation: number | null; bandwidth: number | null; power: number | null; banks: string;
  scan: boolean | null; icon: number | null;
}

const empty = (number: number): SparkChannel => ({
  number, programmed: false, name: '', rxHz: null, txHz: null, rxTone: null, txTone: null, modulation: null, bandwidth: null,
  power: null, banks: '', scan: null, icon: null,
});

const hz = (mhz: number) => Math.round(mhz * 1e6);

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const sparkFileName = (date: Date) => `anyway-rt950-${date.toISOString().slice(0, 10)}.spkbackup`;

export async function exportSpark(config: RadioConfig, dev: DeviceProfile, now = new Date()): Promise<ExportResult> {
  // RX-only channels need the "TX Off" power code, which is not known yet: leave them out for now
  const keep = (c: Channel) => c.mode === 'fm' && c.txMHz != null;
  // All zones as groups; only the first 12 get a group number on the radio, the rest stays without group
  const fit = fitGroups(config, { groups: Infinity, perGroup: dev.channels, total: dev.channels }, keep, tr);
  const channels = Array.from({ length: dev.channels }, (_, i) => empty(i + 1));
  const groups: ExportResult['groups'] = [];
  const usedGroups = new Set<string>();
  const usedNames = new Set<string>();
  let n = 0, ungrouped = 0;
  fit.groups.forEach((g, gi) => {
    const bank = gi < dev.groups ? gi + 1 : 0;
    if (bank) groups.push({ number: bank, name: uniqueAscii(g.name, dev.groupNameLength, usedGroups), channels: g.channels.length });
    else ungrouped += g.channels.length;
    for (const c of g.channels) {
      channels[n] = {
        number: n + 1, programmed: true, name: uniqueAscii(c.name, dev.nameLength, usedNames),
        rxHz: hz(c.rxMHz), txHz: hz(c.txMHz!), rxTone: sparkTone(c.rxTone ?? undefined), txTone: sparkTone(c.txTone ?? undefined),
        modulation: 0, bandwidth: c.bandwidthKHz === 12.5 ? 1 : 0, power: SPARK_POWER[c.power], banks: bank ? `#${bank}` : '',
        scan: c.scan, icon: c.txMHz !== c.rxMHz ? ICON('Repeater') : 0,
      };
      n++;
    }
  });
  const notes = [...fit.notes];
  if (ungrouped) notes.push(tr(`Das Gerät kennt höchstens ${dev.groups} Gruppen; ${ungrouped} Kanäle stehen ohne Gruppe.`, `The radio has at most ${dev.groups} groups; ${ungrouped} channels are without a group.`));
  const rxOnly = config.channels.filter((c) => c.mode === 'fm' && c.txMHz == null).length;
  if (rxOnly) notes.push(tr(`${rxOnly} Kanäle nur zum Empfang weggelassen (noch nicht unterstützt).`, `${rxOnly} receive-only channels left out (not supported yet).`));
  // Key order matters: the checksum is taken over the compact JSON without the checksum field
  const body = { format: 'spark-studio-backup', version: 1, scope: 'channel-fields', createdAt: now.toISOString(), channelCount: dev.channels, channels };
  const checksum = { algorithm: 'SHA-256', value: await sha256(JSON.stringify(body)) };
  const content = JSON.stringify({ ...body, checksum }, null, 2);
  return { files: [{ name: sparkFileName(now), mime: 'application/json', content }], groups, channels: n, notes };
}
