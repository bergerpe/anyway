// Dekodieren des AT-D890UV-Speichers. Nur Felder, die gegen den CSV-Export der
// Original-Software bestätigt sind (docs/memory-map.md).

import type { MemoryImage } from './backup';

export const ADDR = {
  channels: 0x01000000,
  channelBitmap: 0x03482a00, // 1 Bit je Kanal (Bit 0 = Kanal 1), auch VFO A/B (4001/4002)
  zoneBitmap: 0x03482c00,
  // Runde 12: +0x40 = Radio-IDs, +0x60 = Scanlisten (vorher vertauscht; beide standen immer auf gleich vielen Einträgen)
  radioIdBitmap: 0x03482c40,
  scanListBitmap: 0x03482c60,
  zoneNames: 0x03600000, // je 0x40 Bytes, Name UTF-16
  zoneMembers: 0x02000000, // je 0x200 Bytes: u16 Kanalindex (0 = Kanal 1), ffff = Ende
  zoneChannelA: 0x03500400, // u16 je Zone: Position in der Mitgliederliste
  zoneChannelB: 0x03500600,
  scanLists: 0x02100000, // je 0x200 Bytes
  rxGroupLists: 0x03780000, // Mitglieder u32 (Sprechgruppen-Index), Name bei +0x100
  contactHeader: 0x07000000, // u32 Anzahl, u32 Ende der Datensätze
  contactIndex: 0x07080000, // je 8 Bytes: u32 (BCD-ID << 1), u32 Offset des Datensatzes
  contactData: 0x07900000, // Datensätze variabler Länge
  talkgroups: 0x03a00000,
  // Reihenfolge der Sprechgruppen: u32-Index je Eintrag, ffffffff = Ende (Original-Software: 0, 1, 2 …; 0x9C40 Bytes)
  talkgroupOrder: 0x03900000,
  // Nachschlage-Index der Sprechgruppen, nach Schlüssel sortiert, je 8 Bytes: u32 (BCD-ID « 1 | 1 bei Gruppenruf), u32 Platz
  talkgroupLookup: 0x03f00000,
  radioIds: 0x03680000,
} as const;

export const CHANNEL_SIZE = 0x80;
export const CHANNELS = 4000; // dazu VFO A/B als 4001/4002
export const CHANNEL_BANK = 128; // Kanäle je Bank; Bänke im Abstand 0x80000 (Tabelle + Kopie)

/** Adresse von Kanal n (1-basiert, 4001/4002 = VFO A/B). */
export const channelAddr = (n: number) =>
  ADDR.channels + Math.floor((n - 1) / CHANNEL_BANK) * 0x80000 + ((n - 1) % CHANNEL_BANK) * CHANNEL_SIZE;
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
export const PTT_IDS = ['Off', 'Start', 'End', 'Start & End'] as const; // 3 vermutet
export const OPTIONAL_SIGNALS = ['Off', 'DTMF', '2Tone', '5Tone'] as const; // 2, 3 vermutet
/** Busy Lock bei analogen Kanälen; bei digitalen heißt 0 „Always“ (TX Permit, Werte 1–3 noch offen). */
export const BUSY_LOCKS = ['Off', 'Different CDT', 'Channel Free', '?'] as const;
export const DMR_MODES = ['Simplex', 'Repeater', 'Double Slot'] as const; // Werte wie im CSV-Export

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
  /** Ton als Text wie in der Original-Software: "88.5", "D023N", "D754I" oder null. */
  toneEncode: string | null;
  toneDecode: string | null;
  squelchTone: boolean; // Squelch Mode CTCSS/DCS statt Carrier
  customCtcssHz: number;
  reverse: boolean;
  talkAround: boolean;
  pttProhibit: boolean;
  callConfirm: boolean;
  pttId: (typeof PTT_IDS)[number];
  optionalSignal: (typeof OPTIONAL_SIGNALS)[number];
  busyLock: number; // 0 = Off bzw. Always, siehe BUSY_LOCKS
  workAlone: boolean;
  dmrMode: (typeof DMR_MODES)[number];
  smsForbid: boolean;
  excludeRoaming: boolean;
  autoScan: boolean;
  idleTx: boolean;
  aprsRx: boolean;
  correctHz: number; // Correct Frequency
  scanList: number | null; // Index, null = keine
  rxGroupList: number | null; // Index, null = keine
  colorCode: number; // RX Color Code
  txColorCode: number;
  timeslot: 1 | 2;
  talkgroupIndex: number;
}

export interface D890TalkGroup {
  index: number;
  id: number;
  name: string;
  raw0: number; // Ruftyp? (1 = Gruppenruf)
}

export interface D890Zone {
  index: number;
  name: string;
  members: number[]; // Kanalnummern (1-basiert)
  channelA: number | null; // Kanalnummer
  channelB: number | null;
}

export interface D890ScanList {
  index: number;
  name: string;
  members: number[]; // Kanalnummern
  priorityChannel1: number | null; // Kanalnummer, null = Off
  priorityChannel2: number | null;
  prioritySelect: number; // 0 Off, 1 Priority Channel Select1, …
  lookBackA: number; // Sekunden
  lookBackB: number;
  dropoutDelay: number;
  dwellTime: number;
}

export interface D890RxGroupList {
  index: number;
  name: string;
  talkgroups: number[]; // Indizes in der Sprechgruppen-Tabelle
}

export interface D890Contact {
  id: number;
  callsign: string;
  name: string;
  city: string;
  state: string;
  country: string;
  remarks: string;
  callType: number; // Rohwert, 0 = Private Call (bisher einziges Beispiel)
  callAlert: number; // 0 = None
}

export interface D890Codeplug {
  channels: D890Channel[];
  talkgroups: D890TalkGroup[];
  radioId: { id: number; name: string } | null;
  radioIds: { index: number; id: number; name: string }[];
  zones: D890Zone[];
  scanLists: D890ScanList[];
  rxGroupLists: D890RxGroupList[];
  contacts: D890Contact[];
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

/** DCS: Code als Oktalziffern im Wert (u16 LE), +512 = invertiert. */
export const dcs = (v: number) => `D${(v & 0x1ff).toString(8).padStart(3, '0')}${v & 0x200 ? 'I' : 'N'}`;

function toneText(kind: number, ctcssIdx: number, dcsValue: number): string | null {
  if (kind === 1) return ctcssIdx < CTCSS.length ? CTCSS[ctcssIdx].toFixed(1) : `CTCSS #${ctcssIdx}`;
  if (kind === 2) return dcs(dcsValue);
  return kind ? `? (${kind})` : null;
}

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
    toneEncode: toneText((r[0x09] >> 2) & 3, r[0x0a], u16(r, 0x0c)),
    toneDecode: toneText(r[0x09] & 3, r[0x0b], u16(r, 0x0e)),
    squelchTone: !!(r[0x19] & 0x10),
    customCtcssHz: u16(r, 0x10) / 10,
    reverse: !!(r[0x09] & 0x10),
    talkAround: !!(r[0x09] & 0x80),
    pttProhibit: !!(r[0x09] & 0x20),
    callConfirm: !!(r[0x09] & 0x40),
    pttId: PTT_IDS[r[0x19] & 3],
    optionalSignal: OPTIONAL_SIGNALS[(r[0x1a] >> 4) & 3],
    busyLock: r[0x1a] & 3,
    workAlone: !!(r[0x21] & 0x80),
    // 0x34 Bit 1 = direkt statt über Repeater, 0x21 Bit 2 = Double Slot (DCDM)
    dmrMode: !(r[0x34] & 0x02) ? 'Repeater' : r[0x21] & 0x04 ? 'Double Slot' : 'Simplex',
    smsForbid: !!(r[0x3b] & 0x04),
    excludeRoaming: !!(r[0x34] & 0x04),
    autoScan: !!(r[0x34] & 0x10),
    idleTx: !!(r[0x34] & 0x20),
    aprsRx: !!(r[0x21] & 0x20),
    correctHz: r[0x39] * 10,
    scanList: r[0x1b] === 0xff ? null : r[0x1b],
    rxGroupList: r[0x1c] === 0xff ? null : r[0x1c],
    colorCode: r[0x20],
    txColorCode: r[0x43],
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
  // Belegte Kanäle laut Bitmap; fehlt sie in der Sicherung, alle Plätze prüfen.
  const bitmap = mem.read(ADDR.channelBitmap, Math.ceil(CHANNELS / 8));
  const channels: D890Channel[] = [];
  for (let n = 1; n <= CHANNELS; n++) {
    if (bitmap && !(bitmap[(n - 1) >> 3] & (1 << ((n - 1) & 7)))) continue;
    const r = mem.read(channelAddr(n), CHANNEL_SIZE);
    if (!r) continue;
    const ch = decodeChannel(r, n);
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

  const radioIds: D890Codeplug['radioIds'] = [];
  for (const i of used(mem, ADDR.radioIdBitmap, 250)) {
    const r = mem.read(ADDR.radioIds + i * 0x40, 0x24);
    if (r && !erased(r) && isBcd(r.subarray(0, 4))) radioIds.push({ index: i, id: bcd(r.subarray(0, 4)), name: utf16(r.subarray(4, 0x24)) });
  }

  const zones: D890Zone[] = [];
  for (const i of used(mem, ADDR.zoneBitmap, 250)) {
    const name = mem.read(ADDR.zoneNames + i * 0x40, 0x20);
    if (!name || erased(name)) continue;
    const members = u16List(mem.read(ADDR.zoneMembers + i * 0x200, 0x200)).map((x) => x + 1);
    const pick = (base: number) => {
      const p = mem.read(base + i * 2, 2);
      return p ? (members[u16(p, 0)] ?? null) : null;
    };
    zones.push({ index: i, name: utf16(name), members, channelA: pick(ADDR.zoneChannelA), channelB: pick(ADDR.zoneChannelB) });
  }

  const scanLists: D890ScanList[] = [];
  for (const i of used(mem, ADDR.scanListBitmap, 250)) {
    const r = mem.read(ADDR.scanLists + i * 0x200, 0x200);
    if (!r || erased(r.subarray(0, 0x30))) continue;
    const prio = (o: number) => (u16(r, o) === 0xffff ? null : u16(r, o));
    scanLists.push({
      index: i,
      name: utf16(r.subarray(0x0e, 0x2e)),
      members: u16List(r.subarray(0x30)).map((x) => x + 1),
      prioritySelect: r[0x01],
      priorityChannel1: prio(0x02),
      priorityChannel2: prio(0x04),
      lookBackA: u16(r, 0x06) / 10,
      lookBackB: u16(r, 0x08) / 10,
      dropoutDelay: u16(r, 0x0a) / 10,
      dwellTime: u16(r, 0x0c) / 10,
    });
  }

  // RX-Gruppenlisten: bisher nur ein Beispiel, daher nur die erste (Abstand weiterer Listen unbekannt)
  const rxGroupLists: D890RxGroupList[] = [];
  const g = mem.read(ADDR.rxGroupLists, 0x120);
  if (g && !erased(g.subarray(0x100, 0x120))) {
    const tgs: number[] = [];
    for (let o = 0; o < 0x100; o += 4) {
      const v = u32(g, o);
      if (v === 0xffffffff) break;
      tgs.push(v);
    }
    rxGroupLists.push({ index: 0, name: utf16(g.subarray(0x100, 0x120)), talkgroups: tgs });
  }

  return {
    channels, talkgroups, radioId: radioIds[0] ? { id: radioIds[0].id, name: radioIds[0].name } : null, radioIds,
    zones, scanLists, rxGroupLists, contacts: decodeContacts(mem),
  };
}

/** Indizes der gesetzten Bits; fehlt die Bitmap in der Sicherung, alle Plätze. */
function used(mem: MemoryImage, bitmapAddr: number, max: number): number[] {
  const bm = mem.read(bitmapAddr, Math.ceil(max / 8));
  return Array.from({ length: max }, (_, i) => i).filter((i) => !bm || bm[i >> 3] & (1 << (i & 7)));
}

function u16List(b: Uint8Array | null): number[] {
  const out: number[] = [];
  for (let o = 0; b && o + 1 < b.length; o += 2) {
    const v = u16(b, o);
    if (v === 0xffff) break;
    out.push(v);
  }
  return out;
}

/** Digitale Kontakte: Kopf, sortierter Index und Datensätze variabler Länge. */
export function decodeContacts(mem: MemoryImage): D890Contact[] {
  const head = mem.read(ADDR.contactHeader, 8);
  if (!head || erased(head)) return [];
  const count = u32(head, 0);
  const contacts: D890Contact[] = [];
  for (let i = 0; i < count; i++) {
    // Index in Abschnitten zu 32 000 Einträgen (contacts.ts)
    const idx = mem.read(ADDR.contactIndex + Math.floor(i / 32000) * 0x80000 + (i % 32000) * 8, 8);
    if (!idx) break;
    const rec = readRecord(mem, u32(idx, 4));
    if (rec) contacts.push(rec);
  }
  return contacts;
}

/** Datensätze liegen in Abschnitten zu 200 000 Bytes (siehe contacts.ts); `off` zählt fortlaufend. */
const contactAddr = (off: number) => ADDR.contactData + Math.floor(off / 200000) * 0x80000 + (off % 200000);

function readRecord(mem: MemoryImage, off: number): D890Contact | null {
  const head = new Uint8Array(6);
  for (let i = 0; i < 6; i++) {
    const b = mem.read(contactAddr(off + i), 1);
    if (!b) return null;
    head[i] = b[0];
  }
  if (!isBcd(head.subarray(2, 6))) return null;
  // sechs nullterminierte UTF-16-Texte: Name, Stadt, Rufzeichen, Bundesland, Land, Bemerkung
  const texts: string[] = [];
  let p = off + 6;
  while (texts.length < 6) {
    let t = '';
    for (;;) {
      const c = mem.read(contactAddr(p), 2);
      p += 2;
      if (!c) return null;
      const v = u16(c, 0);
      if (v === 0 || v === 0xffff) break;
      t += String.fromCharCode(v);
      if (t.length > 64) return null;
    }
    texts.push(t);
  }
  const [name, city, callsign, state, country, remarks] = texts;
  return { id: bcd(head.subarray(2, 6)), callsign, name, city, state, country, remarks, callType: head[0], callAlert: head[1] };
}
