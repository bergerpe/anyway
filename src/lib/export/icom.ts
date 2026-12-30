// Memory channels as CSV for the Icom ID-52 PLUS and ID-50 (import from the microSD card:
// MENU > SET > SD Card > Import/Export > Import > Memory CH, then restart the radio).
// Format: docs/icom-format.md (taken from the radio's own export, ID-52 PLUS):
// ";" separated, decimal comma, CRLF, ASCII, 20 columns.

import type { Channel, RadioConfig, Squelch } from '../model/config';
import type { DeviceProfile } from '../devices';
import { dcsLabel, fitGroups, uniqueAscii, type ExportResult } from './common';
import { tr } from '../i18n.svelte';

export const ICOM_HEADER = ['Group No', 'Group Name', 'CH No', 'Name', 'Frequency', 'Dup', 'Offset', 'TS', 'Mode', 'SKIP', 'TONE',
  'Repeater Tone', 'TSQL Frequency', 'DTCS Code', 'DTCS Polarity', 'DV SQL', 'DV CSQL Code', 'Your Call Sign', 'RPT1 Call Sign',
  'RPT2 Call Sign'];

const num = (v: number, digits: number) => v.toFixed(digits).replace('.', ',');
const two = (n: number) => String(n).padStart(2, '0');
const hz = (t: Squelch | undefined) => (t?.kind === 'ctcss' ? `${num(t.hz, 1)}Hz` : '88,5Hz');

/** TONE column: what the radio sends (T) and listens for (R) */
function toneMode(c: Channel): string {
  const tx = c.txTone, rx = c.rxTone;
  if (tx?.kind === 'dcs' || rx?.kind === 'dcs') return 'DTCS';
  if (tx?.kind === 'ctcss' && rx?.kind === 'ctcss') return tx.hz === rx.hz ? 'TSQL' : 'TONE(T)/TSQL(R)';
  if (tx?.kind === 'ctcss') return 'TONE';
  if (rx?.kind === 'ctcss') return 'TSQL';
  return 'OFF';
}

function row(c: Channel, group: number, groupName: string, ch: number, name: string): string[] {
  const tx = c.txMHz ?? c.rxMHz;
  const offset = Math.abs(tx - c.rxMHz);
  const dup = offset < 0.0000005 ? 'OFF' : tx < c.rxMHz ? 'DUP-' : 'DUP+';
  const dcs = c.txTone?.kind === 'dcs' ? c.txTone : c.rxTone?.kind === 'dcs' ? c.rxTone : null;
  const dv = c.mode === 'dstar';
  return [
    two(group), groupName, two(ch), name, num(c.rxMHz, 6), dup, num(dup === 'OFF' ? 0 : offset, 6), '12,5kHz',
    dv ? 'DV' : c.bandwidthKHz === 12.5 ? 'FM-N' : 'FM',
    c.scan ? 'OFF' : 'SKIP',
    // D-STAR rows leave the tone columns empty, FM rows the D-STAR columns (own export of an ID-50)
    ...(dv ? ['', '', '', '', ''] : [toneMode(c), hz(c.txTone), hz(c.rxTone?.kind === 'ctcss' ? c.rxTone : c.txTone),
      dcs ? dcsLabel(dcs.code) : '023', dcs?.inverted ? 'BOTH R' : 'BOTH N']),
    dv ? 'OFF' : '', dv ? '0' : '', dv ? 'CQCQCQ' : '', dv ? c.dstar?.rpt1 ?? '' : '', dv ? c.dstar?.rpt2 ?? '' : '',
  ];
}

/** File name: the radio does not list names with 24 or more characters */
export const icomFileName = (date: Date) => `Anyway_${date.toISOString().slice(0, 10).replace(/-/g, '')}.csv`;

export function exportIcom(config: RadioConfig, dev: DeviceProfile, now = new Date()): ExportResult {
  const keep = (c: Channel) => (c.mode === 'fm' && dev.modes.fm) || (c.mode === 'dstar' && dev.modes.dstar && !!c.dstar);
  const fit = fitGroups(config, { groups: dev.groups, perGroup: dev.channelsPerGroup, total: dev.channels }, keep, tr);
  const lines = [ICOM_HEADER];
  const usedGroups = new Set<string>();
  const groups: ExportResult['groups'] = [];
  fit.groups.forEach((g, gi) => {
    const groupName = uniqueAscii(g.name, dev.groupNameLength, usedGroups);
    const usedNames = new Set<string>();
    g.channels.forEach((c, ci) => lines.push(row(c, gi, groupName, ci, uniqueAscii(c.name, dev.nameLength, usedNames))));
    groups.push({ number: gi, name: groupName, channels: g.channels.length });
  });
  const content = lines.map((l) => l.join(';')).join('\r\n') + '\r\n';
  const notes = [...fit.notes];
  if (config.channels.some((c) => c.txMHz == null && keep(c)))
    notes.push(tr('Kanäle nur zum Empfang gibt es bei Icom nicht; sie sind mit Senden angelegt.', 'Icom has no receive-only channels; they were created with transmit.'));
  return { files: [{ name: icomFileName(now), mime: 'text/csv', content }], groups, channels: lines.length - 1, notes };
}

