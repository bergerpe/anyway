// CHIRP CSV: the common format for analogue radios. CHIRP itself reads it for every radio it supports, and the tools
// of the alternative RT-950 PRO firmwares import it too (Ferrite Console, Spark Studio). Format: docs/chirp-format.md.
// The format has no groups: there is one file with all channels and one per group, and the group is in the comment.

import type { Channel, Power, RadioConfig, Squelch } from '../model/config';
import type { DeviceProfile } from '../devices';
import { ascii, dcsLabel, fitGroups, uniqueAscii, type ExportFile, type ExportResult } from './common';
import { tr } from '../i18n.svelte';

/** Column order of chirp_common.Memory.CSV_FORMAT */
export const CHIRP_HEADER = ['Location', 'Name', 'Frequency', 'Duplex', 'Offset', 'Tone', 'rToneFreq', 'cToneFreq', 'DtcsCode',
  'DtcsPolarity', 'RxDtcsCode', 'CrossMode', 'Mode', 'TStep', 'Skip', 'Power', 'Comment', 'URCALL', 'RPT1CALL', 'RPT2CALL', 'DVCODE'];

/** CHIRP picks the nearest level of the radio; an empty value would make it reject the row */
const POWER: Record<Power, string> = { low: '1.0W', mid: '5.0W', high: '5.0W', turbo: '5.0W' };

/** Tone columns: Tone, rToneFreq (sent), cToneFreq (heard), DtcsCode, DtcsPolarity, RxDtcsCode, CrossMode */
export function chirpTone(tx: Squelch | undefined, rx: Squelch | undefined): string[] {
  const hz = (t: Squelch | undefined, other: Squelch | undefined) => (t?.kind === 'ctcss' ? t.hz : other?.kind === 'ctcss' ? other.hz : 88.5).toFixed(1);
  const code = (t: Squelch | undefined, other: Squelch | undefined) => dcsLabel(t?.kind === 'dcs' ? t.code : other?.kind === 'dcs' ? other.code : 23);
  const pol = (t: Squelch | undefined) => (t?.kind === 'dcs' && t.inverted ? 'R' : 'N');
  const kind = (t: Squelch | undefined) => (t?.kind === 'ctcss' ? 'Tone' : t?.kind === 'dcs' ? 'DTCS' : '');
  let mode = '', cross = 'Tone->Tone';
  if (tx?.kind === 'ctcss' && !rx) mode = 'Tone';
  else if (tx?.kind === 'ctcss' && rx?.kind === 'ctcss' && tx.hz === rx.hz) mode = 'TSQL';
  else if (tx?.kind === 'dcs' && rx?.kind === 'dcs' && tx.code === rx.code) mode = 'DTCS';
  else if (tx || rx) { mode = 'Cross'; cross = `${kind(tx)}->${kind(rx)}`; }
  return [mode, hz(tx, rx), hz(rx, tx), code(tx, rx), pol(tx) + pol(rx), code(rx, tx), cross];
}

function row(c: Channel, location: number, name: string, group: string): string[] {
  const shift = c.txMHz == null ? 0 : c.txMHz - c.rxMHz;
  const same = Math.abs(shift) < 0.0000005;
  // Different bands: CHIRP calls it "split" and takes the transmit frequency instead of the offset
  const split = Math.abs(shift) > 70;
  const duplex = c.txMHz == null ? 'off' : same ? '' : split ? 'split' : shift < 0 ? '-' : '+';
  const offset = same ? 0 : split ? c.txMHz! : Math.abs(shift);
  const comment = [group, c.source?.callsign].filter(Boolean).join(' ');
  return [String(location), name, c.rxMHz.toFixed(6), duplex, offset.toFixed(6), ...chirpTone(c.txTone, c.rxTone),
    c.bandwidthKHz === 12.5 ? 'NFM' : 'FM', '12.50', c.scan ? '' : 'S', POWER[c.power], comment, '', '', '', ''];
}

const quote = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const csv = (rows: string[][]) => [CHIRP_HEADER, ...rows].map((r) => r.map(quote).join(',')).join('\r\n') + '\r\n';

/** The first file has all channels, the others one group each; the channel numbers are the same in both. */
export function exportChirp(config: RadioConfig, dev: DeviceProfile, now = new Date()): ExportResult {
  const fit = fitGroups(config, { groups: dev.groups, perGroup: dev.channelsPerGroup, total: dev.channels }, (c) => c.mode === 'fm', tr);
  const base = `Anyway_${now.toISOString().slice(0, 10).replace(/-/g, '')}`;
  const all: string[][] = [];
  const files: ExportFile[] = [];
  const groups: ExportResult['groups'] = [];
  const usedGroups = new Set<string>(), usedNames = new Set<string>();
  fit.groups.forEach((g, i) => {
    const group = uniqueAscii(g.name, dev.groupNameLength, usedGroups);
    const rows = g.channels.map((c, k) => row(c, all.length + k + 1, uniqueAscii(c.name, dev.nameLength, usedNames), group));
    all.push(...rows);
    files.push({ name: `${base}_${String(i + 1).padStart(2, '0')}_${ascii(group, 99).replace(/[^A-Za-z0-9]+/g, '-')}.csv`, mime: 'text/csv', content: csv(rows) });
    groups.push({ number: i + 1, name: group, channels: rows.length });
  });
  return { files: [{ name: `${base}.csv`, mime: 'text/csv', content: csv(all) }, ...files], groups, channels: all.length, notes: fit.notes };
}
