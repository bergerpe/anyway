// Dekodieren des AT-D890UV-Speichers. Nur Felder, die gegen den CSV-Export der
// Original-Software bestätigt sind (docs/memory-map.md).

import type { MemoryImage } from './backup';

export const ADDR = {
  channels: 0x01000000,
  talkgroups: 0x03a00000,
  radioIds: 0x03680000,
} as const;

export const CHANNEL_SIZE = 0x80;
export const CHANNEL_SLOTS = 2048; // dahinter (+0x40000) liegt die Kopie; Kanal 2049–4000: noch offen
export const TALKGROUP_SIZE = 200;
export const TALKGROUP_SLOTS = 10000;

export const CTCSS = [
  62.5, 67.0, 69.3, 71.9, 74.4, 77.0, 79.7, 82.5, 85.4, 88.5, 91.5, 94.8, 97.4, 100.0, 103.5, 107.2, 110.9,
  114.8, 118.8, 123.0, 127.3, 131.8, 136.5, 141.3, 146.2, 151.4, 156.7, 159.8, 162.2, 165.5, 167.9, 171.3,
  173.8, 177.3, 179.9, 183.5, 186.2, 189.9, 192.8, 196.6, 199.5, 203.5, 206.5, 210.7, 218.1, 225.7, 229.1,
  233.6, 241.8, 250.3, 254.1,
];
export const CHANNEL_TYPES = ['Analog', 'Digital', 'A+D TX A', 'D+A TX D'] as const;
export const POWERS = ['Low', 'Mid', 'High', 'Turbo'] as const;

export interface D890Channel {
  number: number; // 1-basiert wie in der Original-Software
  name: string;
  rxMHz: number;
  txMHz: number;
  type: (typeof CHANNEL_TYPES)[number];
  power: (typeof POWERS)[number];
  bandwidthKHz: 12.5 | 25;
  ctcssEncode: number | null; // Hz
  ctcssDecode: number | null;
  /** Codes, die noch nicht dekodiert sind (z. B. DCS) – Rohwert zur Anzeige. */
  toneRaw: { encodeKind: number; decodeKind: number };
  colorCode: number;
  timeslot: 1 | 2;
  talkgroupIndex: number;
}

export interface D890TalkGroup {
  index: number;
  id: number;
  name: string;
  raw0: number; // Ruftyp? (1 = Gruppenruf)
}

export interface D890Codeplug {
  channels: D890Channel[];
  talkgroups: D890TalkGroup[];
  radioId: { id: number; name: string } | null;
}

const bcd = (b: Uint8Array) => Number(Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''));
const isBcd = (b: Uint8Array) => b.every((x) => (x >> 4) < 10 && (x & 15) < 10);
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const erased = (b: Uint8Array) => b.every((x) => x === 0xff);

export function utf16(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i + 1 < b.length; i += 2) {
    const c = u16(b, i);
    if (c === 0 || c === 0xffff) break;
    s += String.fromCharCode(c);
  }
  return s;
}

const tone = (kind: number, idx: number) => (kind === 1 && idx < CTCSS.length ? CTCSS[idx] : null);

export function decodeChannel(r: Uint8Array, number: number): D890Channel | null {
  if (erased(r) || !isBcd(r.subarray(0, 8))) return null;
  const rx = bcd(r.subarray(0, 4)) / 1e5;
  const offset = bcd(r.subarray(4, 8)) / 1e5;
  const flags = r[0x08];
  const dir = flags >> 6; // 0 keine Ablage, 1 +, 2 −
  const tx = dir === 1 ? rx + offset : dir === 2 ? rx - offset : rx;
  const round5 = (x: number) => Math.round(x * 1e5) / 1e5;
  return {
    number,
    name: utf16(r.subarray(0x44, 0x64)),
    rxMHz: round5(rx),
    txMHz: round5(tx),
    type: CHANNEL_TYPES[flags & 3],
    power: POWERS[(flags >> 2) & 3],
    bandwidthKHz: flags & 0x10 ? 25 : 12.5,
    ctcssEncode: tone((r[0x09] >> 2) & 3, r[0x0a]),
    ctcssDecode: tone(r[0x09] & 3, r[0x0b]),
    toneRaw: { encodeKind: (r[0x09] >> 2) & 3, decodeKind: r[0x09] & 3 },
    colorCode: r[0x20],
    timeslot: r[0x21] & 1 ? 2 : 1,
    talkgroupIndex: u32(r, 0x14),
  };
}

export function decodeTalkGroup(r: Uint8Array, index: number): D890TalkGroup | null {
  if (erased(r) || r.every((x) => x === 0) || !isBcd(r.subarray(2, 6))) return null;
  const name = utf16(r.subarray(6, 6 + 64));
  if (!name) return null;
  return { index, id: bcd(r.subarray(2, 6)), name, raw0: r[0] };
}

export function decodeCodeplug(mem: MemoryImage): D890Codeplug {
  const channels: D890Channel[] = [];
  for (let i = 0; i < CHANNEL_SLOTS; i++) {
    const r = mem.read(ADDR.channels + i * CHANNEL_SIZE, CHANNEL_SIZE);
    if (!r) continue;
    const ch = decodeChannel(r, i + 1);
    if (ch) channels.push(ch);
  }

  const talkgroups: D890TalkGroup[] = [];
  for (let i = 0; i < TALKGROUP_SLOTS; i++) {
    const r = mem.read(ADDR.talkgroups + i * TALKGROUP_SIZE, TALKGROUP_SIZE);
    if (!r) break; // Tabelle endet mit dem gelesenen Bereich
    const tg = decodeTalkGroup(r, i);
    if (!tg) break; // Einträge liegen lückenlos hintereinander
    talkgroups.push(tg);
  }

  const id = mem.read(ADDR.radioIds, 0x24);
  const radioId = id && !erased(id) && isBcd(id.subarray(0, 4)) ? { id: bcd(id.subarray(0, 4)), name: utf16(id.subarray(4, 0x24)) } : null;

  return { channels, talkgroups, radioId };
}
