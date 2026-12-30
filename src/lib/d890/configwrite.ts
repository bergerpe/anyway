// Puts the configuration from the wizard (model/config.ts) into the tables of the AT-D890UV.
//
// Writing rule (docs/memory-map.md, "Schreiben"): on writing, the reserve slot of a table is erased and only
// what was written is applied. Anyway therefore reads every affected table completely, changes it and writes back
// all used (non-ff) blocks – exactly the way the original software writes its tables (round 7).
//
// Replaced are: all channels (bitmap), all zones and all scan lists (one per zone; they refer to channel numbers).
// Talk groups are added, existing ones stay. APRS (if chosen): call sign, SSID, symbol, path,
// frequency 1, interval, beacon (GPS or FIX), fixed positions; only the APRS channel transmits and receives APRS.
// Everything else (settings, contacts …) stays unchanged.

import { APRS_PATHS, APRS_TEXT_MAX, type AprsFix, type Channel, type RadioConfig, type Squelch } from '../model/config';
import type { Region } from './backup';
import { APRS } from './aprs';
import { SETTINGS } from './settings';
import { ADDR, CHANNEL_SIZE, CTCSS, TALKGROUP_SIZE, TALKGROUP_SLOTS, channelAddr } from './codeplug';
import { tr } from '../i18n.svelte';

export const SLOT = 0x40000; // Size of a table slot (table X, copy X ± 0x40000)
export const MAX_ZONES = 250;
export const MAX_SCAN_LISTS = 250;
/** Maximum channels per scan list: there is room for 231, but only what the original software wrote is tested – 50 to be careful. */
export const SCAN_MEMBERS = 50;
const SCAN_LIST_SIZE = 0x200;
const RADIO_ID_SIZE = 0x40;
const RADIO_ID_ACTIVE = 0x4000; // copy of entry 0
export const ZONE_MEMBERS = 0x200 / 2 - 1; // u16 list ending with ffff
const TG_PER_SLOT = Math.floor(SLOT / TALKGROUP_SIZE);
const RX_GROUP = 0x1c; // channel: RX group list (index, ff = none)
const RX_GROUP_LIST_SIZE = 0x120;
const RX_GROUP_MAX = 64;

const tableOf = (addr: number) => addr - (addr % 0x80000);

// Roaming (rounds 22/23): channels 0x40 each from ROAMING, usage bits +0x4000, zone usage bits +0x4080, zones 0x80 each from +0x5000
export const ROAMING = 0x02080000;
export const ROAMING_MEMBERS = 63; // member list of 0x40 bytes ending with ff
const ROAM_CH = 0x40, ROAM_ZONE = 0x80, ROAM_MAX_CH = 250, ROAM_MAX_ZONES = 64;
// Settings (tab "Auto repeater", rounds 3/23): active roaming zone, repeater check, start condition, auto roaming
const GPS_ROAMING = 0x2000;
const GPS_ROAMING_ON = 0x114;
const CUR_ROAM_ZONE = 0xdb, REPEATER_CHECK = 0xdc, ROAM_START = 0xdf, AUTO_ROAMING = 0xe6;

// ---------- Encoding of single entries ----------

const bcd = (value: number, digits = 8) => {
  const s = String(Math.round(value)).padStart(digits, '0');
  if (s.length > digits) throw new RangeError(tr(`${value} passt nicht in ${digits} BCD-Stellen`, `${value} does not fit into ${digits} BCD digits`));
  return Uint8Array.from({ length: digits / 2 }, (_, i) => parseInt(s.slice(i * 2, i * 2 + 2), 16));
};

function putUtf16(r: Uint8Array, o: number, text: string, bytes: number) {
  const t = text.slice(0, bytes / 2);
  for (let i = 0; i < bytes / 2; i++) {
    const v = i < t.length ? t.charCodeAt(i) : 0;
    r[o + i * 2] = v & 0xff;
    r[o + i * 2 + 1] = v >> 8;
  }
}

/** Tone → [kind (0 off, 1 CTCSS, 2 DCS), CTCSS index, DCS value]. DCS codes are octal digits (754 = D754). */
function toneFields(t: Squelch | undefined): [number, number, number] {
  if (!t) return [0, 0, 0]; // unused fields 0 like the original software (round 12)
  if (t.kind === 'ctcss') {
    const i = CTCSS.findIndex((hz) => Math.abs(hz - t.hz) < 0.05);
    if (i < 0) throw new RangeError(tr(`CTCSS ${t.hz} Hz gibt es am D890UV nicht`, `CTCSS ${t.hz} Hz is not available on the D890UV`));
    return [1, i, 0];
  }
  return [2, 0, parseInt(String(t.code), 8) + (t.inverted ? 0x200 : 0)];
}

const POWER = { low: 0, mid: 1, high: 2, turbo: 3 } as const;

/**
 * One channel (128 bytes). Unknown bytes stay 0 as in channels the original software imported from a CSV;
 * unused tone fields 0, custom tone 251.1 Hz, TX CC 1 – byte-identical to round 12 except for the squelch mode.
 */
export function encodeChannel(ch: Channel, talkgroupIndex = 0): Uint8Array {
  if (ch.mode !== 'fm' && ch.mode !== 'dmr') throw new RangeError(tr(`${ch.name}: Betriebsart ${ch.mode} wird noch nicht geschrieben`, `${ch.name}: mode ${ch.mode} cannot be written yet`));
  const r = new Uint8Array(CHANNEL_SIZE);
  const rx = Math.round(ch.rxMHz * 1e5); // 10 Hz
  const tx = ch.txMHz == null ? rx : Math.round(ch.txMHz * 1e5);
  r.set(bcd(rx), 0);
  // offset; without an offset this holds the transmit frequency itself (original software, round 12)
  r.set(bcd(tx === rx ? tx : Math.abs(tx - rx)), 4);
  const dir = tx > rx ? 1 : tx < rx ? 2 : 0;
  const digital = ch.mode === 'dmr';
  if (isPmr446(ch.rxMHz)) { // PMR446: always Low and 12.5 kHz, regardless of the configuration
    if (digital) throw new RangeError(tr(`${ch.name}: PMR446 nur analog`, `${ch.name}: PMR446 analog only`));
    ch = { ...ch, power: 'low', bandwidthKHz: 12.5 };
  }
  r[0x08] = (digital ? 1 : 0) | (POWER[ch.power] << 2) | (!digital && ch.bandwidthKHz === 25 ? 0x10 : 0) | (dir << 6);

  const [encKind, encIdx, encDcs] = digital ? toneFields(null) : toneFields(ch.txTone);
  const [decKind, decIdx, decDcs] = digital ? toneFields(null) : toneFields(ch.rxTone);
  r[0x09] = decKind | (encKind << 2) | (ch.txMHz == null ? 0x20 : 0); // bit 5: PTT locked (receive only)
  r[0x0a] = encIdx;
  r[0x0b] = decIdx;
  r[0x0c] = encDcs & 0xff; r[0x0d] = encDcs >> 8;
  r[0x0e] = decDcs & 0xff; r[0x0f] = decDcs >> 8;
  r[0x10] = 2511 & 0xff; r[0x11] = 2511 >> 8; // custom CTCSS tone 251.1 Hz (default)

  new DataView(r.buffer).setUint32(0x14, digital ? talkgroupIndex : 0, true);
  r[0x1b] = 0xff; // no scan list
  r[0x1c] = 0xff; // no RX group list
  r[0x20] = digital ? (ch.dmr?.colorCode ?? 1) : 1;
  r[0x21] = (digital && ch.dmr?.timeslot === 2 ? 1 : 0) | (ch.aprs ? 0x20 : 0); // bit 5: APRS RX
  r[APRS_REPORT] = ch.aprs || ch.aprsBeacon ? 1 : 0; // APRS Report Type Analog (menu "Upload Type"), frequency 1
  if (ch.aprs) r[0x3b] |= 0x08; // APRS RX "On (mute)": received packets are silent (round 1, channel 14)
  // bit 1: DMR direct instead of via repeater; bit 2: no roaming (DMR without a repeater)
  r[0x34] = digital && tx === rx ? 0x02 | 0x04 : 0;
  r[0x43] = r[0x20];
  putUtf16(r, 0x44, ch.name, 0x20);
  return r;
}

/** PMR446 channels 446.00625–446.19375 MHz. */
export const isPmr446 = (mhz: number) => mhz > 446.0 && mhz < 446.2;

/**
 * Scan list (0x200 bytes, docs/memory-map.md): scan off, no priority channels, times in 0.1 s
 * (Look Back A 2.0 / B 3.0, Dropout 3.1, Dwell 3.1 s), name UTF-16 at 0x0E, members from 0x30 as channel index
 * (0 = channel 1) ending with ffff. Layout like the two scan lists of the original software from round 9.
 */
export function encodeScanList(name: string, channelNumbers: number[]): Uint8Array {
  const r = new Uint8Array(SCAN_LIST_SIZE).fill(0xff);
  const dv = new DataView(r.buffer);
  r[0] = 0; // Scan Mode Off
  r[1] = 0; // Priority Channel Select Off
  dv.setUint16(0x06, 20, true);
  dv.setUint16(0x08, 30, true);
  dv.setUint16(0x0a, 31, true);
  dv.setUint16(0x0c, 31, true);
  r.fill(0, 0x0e, 0x30);
  putUtf16(r, 0x0e, name, 0x20);
  channelNumbers.slice(0, SCAN_MEMBERS).forEach((n, k) => dv.setUint16(0x30 + k * 2, n - 1, true));
  r.fill(0, 0xf8); // from +0xF8 on the original software writes 00 (round 22)
  return r;
}

/**
 * Auto TX Interval (APRS +0x0B): index n means 45 + 15·n seconds (as on other AnyTone models; matches
 * round 5: 120 s → 5). 600 s → 37.
 */
export function aprsIntervalIndex(seconds: number): number {
  return Math.min(255, Math.max(1, Math.round((seconds - 45) / 15)));
}

const MAX_FIXES = 8;
const APRS_POWER = 2; // APRS +0x3B: transmit power as in the channel (0 Lo, 1 Mi, 2 Hi, 3 Turbo); Lo often does not get through
const APRS_REPORT = 0x35; // channel: APRS Report Type (0 Off, 1 Analog), round 1
const UPLOAD_BEACON = 0x0d;
const APRS_TX_TONE = 0x0c; // APRS +0x0C: CPS "APRS TX Tone"; 0 = no beacon is sent (rounds 34/35), 1 = beacon sent and heard
const APRS_TEXT = 0x200;
const APRS_TEXT_BYTES = 0x60;
const SATE_LOCAL_KIND = 0x14e; // settings: beacon from GPS (0) or FIX 1–8
// Settings, round 15 (changed on the radio and compared): zone of side A/B (index), main side (0 = A)
const WORK_ZONE_A = 0x1f;
const WORK_ZONE_B = 0x20;
const MAIN_SIDE = 0x2c;
const DEC_PATH = 0x00; // APRS +0x00: Dec Path (0 = A, 1 = B), Runde 15

/**
 * Degrees → [degrees, minutes, hundredths of a minute, hemisphere (1 = S/W)], as FIX 1–8 store them. With `ambiguity`
 * the last digits are cut off (APRS position ambiguity): 1 → 0.1′, 2 → 1′, 3 → 10′.
 */
export function fixFields(deg: number, ambiguity: AprsFix['ambiguity'] = 0): [number, number, number, number] {
  let d = Math.floor(Math.abs(deg));
  let h = Math.round((Math.abs(deg) - d) * 6000);
  if (h >= 6000) { d++; h -= 6000; }
  const step = [1, 10, 100, 1000][ambiguity] ?? 1;
  h -= h % step;
  return [d, Math.floor(h / 100), h % 100, deg < 0 ? 1 : 0];
}

function putAscii(r: Uint8Array, o: number, text: string, bytes: number) {
  r.fill(0, o, o + bytes);
  for (let i = 0; i < Math.min(text.length, bytes); i++) r[o + i] = text.charCodeAt(i);
}

export function encodeTalkGroup(id: number, name: string, group = true): Uint8Array {
  const r = new Uint8Array(TALKGROUP_SIZE);
  r[0] = group ? 1 : 0;
  r.set(bcd(id), 2);
  putUtf16(r, 6, name, 0x20);
  return r;
}

// ---------- Tables ----------

/** Tables that have to be read and written. */
export function tablesFor(config: RadioConfig): number[] {
  const banks = [...channelNumbers(writableChannels(config)).values()].map((n) => tableOf(channelAddr(n)));
  const t = [...banks, tableOf(channelAddr(4001)), tableOf(ADDR.zoneMembers), tableOf(ADDR.zoneNames), tableOf(ADDR.channelBitmap), tableOf(ADDR.zoneChannelA), tableOf(SETTINGS)];
  if (config.talkgroups.length) t.push(tableOf(ADDR.talkgroupOrder), tableOf(ADDR.talkgroups), tableOf(ADDR.talkgroupLookup));
  if (config.rxGroup) t.push(tableOf(ADDR.rxGroupLists));
  if (config.owner.dmrId) t.push(tableOf(ADDR.radioIds));
  if (config.roaming?.enabled) t.push(tableOf(ROAMING));
  t.push(tableOf(ADDR.scanLists));
  return [...new Set(t)].sort((a, b) => a - b);
}

const writableChannels = (config: RadioConfig) => config.channels.filter((c) => c.mode === 'fm' || c.mode === 'dmr');

/** Number of each channel: fixed (Channel.number) or – older configurations – counted from 1 in order. */
export function channelNumbers(channels: Channel[]): Map<string, number> {
  const out = new Map<string, number>();
  const taken = new Set<number>();
  const fixed = channels.every((c) => c.number != null);
  channels.forEach((c, i) => {
    const n = fixed ? c.number! : i + 1;
    if (!Number.isInteger(n) || n < 1 || n > 4000) throw new RangeError(tr(`${c.name}: Kanalplatz ${n} gibt es nicht (1–4000)`, `${c.name}: channel number ${n} does not exist (1–4000)`));
    if (taken.has(n)) throw new RangeError(tr(`${c.name}: Kanalplatz ${n} ist doppelt vergeben`, `${c.name}: channel number ${n} is used twice`));
    taken.add(n);
    out.set(c.id, n);
  });
  return out;
}

export interface ConfigPlan {
  /** New table contents (SLOT bytes each, from the table address). */
  tables: Map<number, Uint8Array>;
  notes: string[];
}

/**
 * Puts the configuration into the tables as read. For each table (from `tablesFor`) `old` holds the complete
 * slot of SLOT bytes. Returns new copies; `old` stays unchanged (for the undo file).
 */
export function applyConfig(old: Map<number, Uint8Array>, config: RadioConfig): ConfigPlan {
  const tables = new Map([...old].map(([a, d]) => [a, d.slice()]));
  const notes: string[] = [];
  const at = (addr: number, len: number) => {
    const t = tables.get(tableOf(addr));
    if (!t || t.length < SLOT) throw new Error(tr(`Tabelle 0x${tableOf(addr).toString(16)} wurde nicht vollständig gelesen`, `Table 0x${tableOf(addr).toString(16)} was not read completely`));
    const o = addr - tableOf(addr);
    if (o + len > SLOT) throw new RangeError(tr(`0x${addr.toString(16)} liegt außerhalb der Tabelle`, `0x${addr.toString(16)} lies outside the table`));
    return t.subarray(o, o + len);
  };

  const channels = writableChannels(config);
  const skipped = config.channels.length - channels.length;
  if (skipped) notes.push(tr(`${skipped} Kanäle (AM/NXDN) werden noch nicht geschrieben.`, `${skipped} channels (AM/NXDN) cannot be written yet.`));
  if (channels.length > 4000) throw new RangeError(tr('Mehr als 4000 Kanäle', 'More than 4000 channels'));

  // Talk groups: keep existing ones, append missing ones (entries have no gaps, ff after them)
  const tgIndex = new Map<number, number>();
  if (config.talkgroups.length) {
    let count = 0;
    // The list ends at the first invalid entry. Remains can follow: the original software pads the last
    // block with 00 (13 talk groups → 8 zero bytes at +0xA28); the new entry overwrites them.
    for (; count < TG_PER_SLOT; count++) {
      const r = at(ADDR.talkgroups + count * TALKGROUP_SIZE, TALKGROUP_SIZE);
      const s = Array.from(r.subarray(2, 6), (b) => b.toString(16).padStart(2, '0')).join('');
      if (!/^\d{8}$/.test(s) || Number(s) === 0) break; // ff, zero bytes or garbage
      if (!tgIndex.has(Number(s))) tgIndex.set(Number(s), count);
    }
    if (config.talkgroupsReplace) {
      // The list from the wizard replaces the previous one, in this order (= order on the radio)
      at(ADDR.talkgroups, Math.max(count, config.talkgroups.length) * TALKGROUP_SIZE).fill(0xff);
      tgIndex.clear();
      count = 0;
    }
    for (const tg of config.talkgroups) {
      if (tgIndex.has(tg.id)) continue;
      if (count >= TG_PER_SLOT) throw new RangeError(tr('Sprechgruppen-Tabelle voll', 'Talk group table full'));
      at(ADDR.talkgroups + count * TALKGROUP_SIZE, TALKGROUP_SIZE).set(encodeTalkGroup(tg.id, tg.name, tg.kind === 'group'));
      tgIndex.set(tg.id, count++);
    }
    // Order list (rounds 7/12: the original software always writes it, 0 … n−1). If it is missing or too short,
    // the radio shows only some of the talk groups or wrong names (round 34).
    const order = at(ADDR.talkgroupOrder, TALKGROUP_SLOTS * 4);
    order.fill(0xff);
    const dv = new DataView(order.buffer, order.byteOffset, order.byteLength);
    for (let i = 0; i < count; i++) dv.setUint32(i * 4, i, true);
    // Lookup index (round 35): the radio looks up the name for an ID here, not in the table. When outdated it showed
    // "2322 → Vorarlberg" (old position 12). Key as in the contact index, bit 0 = group call.
    const lookup = at(ADDR.talkgroupLookup, TALKGROUP_SLOTS * 8);
    lookup.fill(0xff);
    const lv = new DataView(lookup.buffer, lookup.byteOffset, lookup.byteLength);
    const tgs = at(ADDR.talkgroups, count * TALKGROUP_SIZE);
    Array.from({ length: count }, (_, i) => {
      const r = tgs.subarray(i * TALKGROUP_SIZE);
      const bcdId = ((r[2] << 24) | (r[3] << 16) | (r[4] << 8) | r[5]) >>> 0;
      return { key: (bcdId * 2 + (r[0] === 1 ? 1 : 0)) >>> 0, i };
    }).sort((a, b) => a.key - b.key).forEach(({ key, i }, k) => { lv.setUint32(k * 8, key, true); lv.setUint32(k * 8 + 4, i, true); });
  }

  // Channels to their numbers; new bitmap for 1–4000 only, VFO A/B (4001/4002) stay
  const number = channelNumbers(channels);
  for (const c of channels) {
    const tg = c.dmr ? tgIndex.get(c.dmr.talkgroup) : undefined;
    if (c.mode === 'dmr' && tg == null) throw new Error(tr(`${c.name}: Sprechgruppe ${c.dmr?.talkgroup} fehlt in der Liste`, `${c.name}: talk group ${c.dmr?.talkgroup} is missing from the list`));
    const r = at(channelAddr(number.get(c.id)!), CHANNEL_SIZE);
    r.set(encodeChannel(c, tg ?? 0));
    if (c.mode === 'dmr' && config.rxGroup) r[RX_GROUP] = 0; // RX group list 1
  }

  // RX group list 1 (round 2): u32 indexes into the talk group table, ffffffff = end, name at +0x100
  if (config.rxGroup) {
    const g = at(ADDR.rxGroupLists, RX_GROUP_LIST_SIZE);
    g.fill(0xff, 0, 0x100);
    const dv = new DataView(g.buffer, g.byteOffset, g.byteLength);
    config.rxGroup.talkgroups.map((id) => tgIndex.get(id)).filter((i): i is number => i != null).slice(0, RX_GROUP_MAX)
      .forEach((i, k) => dv.setUint32(k * 4, i, true));
    putUtf16(g, 0x100, config.rxGroup.name, 0x20);
  }
  const usedNumbers = new Set(number.values());
  // VFO A/B (4001/4002): only the power is set to Hi, everything else stays
  for (const n of [4001, 4002]) {
    const r = at(channelAddr(n) + 0x08, 1);
    if (r[0] !== 0xff) r[0] = (r[0] & ~0x0c) | (POWER.high << 2);
    // After replacing the talk groups the VFO must not point past the end of the list
    const v = at(channelAddr(n), CHANNEL_SIZE);
    const dv = new DataView(v.buffer, v.byteOffset + 0x14, 4);
    if (config.talkgroupsReplace && v[0] !== 0xff && dv.getUint32(0, true) >= tgIndex.size) dv.setUint32(0, 0, true);
  }
  const bitmap = at(ADDR.channelBitmap, 500);
  for (let n = 1; n <= 4000; n++) {
    const bit = 1 << ((n - 1) & 7);
    if (usedNumbers.has(n)) bitmap[(n - 1) >> 3] |= bit;
    else bitmap[(n - 1) >> 3] &= ~bit;
  }

  // Replace the zones
  const zones = config.zones.slice(0, MAX_ZONES);
  if (config.zones.length > MAX_ZONES) notes.push(tr(`Nur die ersten ${MAX_ZONES} Zonen werden geschrieben.`, `Only the first ${MAX_ZONES} zones are written.`));
  const zoneBits = at(ADDR.zoneBitmap, 32);
  zoneBits.fill(0);
  zones.forEach((z, i) => {
    const members = z.channelIds.map((id) => number.get(id)).filter((n): n is number => n != null).slice(0, ZONE_MEMBERS);
    const m = at(ADDR.zoneMembers + i * 0x200, 0x200);
    m.fill(0xff);
    members.forEach((n, k) => { m[k * 2] = (n - 1) & 0xff; m[k * 2 + 1] = (n - 1) >> 8; });
    const name = at(ADDR.zoneNames + i * 0x40, 0x40);
    name.fill(0xff);
    putUtf16(name, 0, z.name, 0x20);
    // Keep the channel selected on the radio (position in the zone) as long as it exists; otherwise the first/second channel
    const keep = (base: number, fallback: number) => {
      const p = at(base + i * 2, 2);
      const cur = p[0] | (p[1] << 8);
      const v = cur < members.length ? cur : Math.min(fallback, Math.max(0, members.length - 1));
      p.set([v & 0xff, v >> 8]);
    };
    keep(ADDR.zoneChannelA, 0);
    keep(ADDR.zoneChannelB, 1);
    if (members.length) zoneBits[i >> 3] |= 1 << (i & 7);
  });
  // Clear the slots of former zones, so that nothing old remains
  for (let i = zones.length; i < MAX_ZONES; i++) {
    at(ADDR.zoneMembers + i * 0x200, 0x200).fill(0xff);
    at(ADDR.zoneNames + i * 0x40, 0x40).fill(0xff);
  }
  // Own DMR ID: entry 0 of the radio ID list (the channels refer to it) and its copy at +0x4000,
  // as the original software writes it (round 12). Further entries stay.
  if (config.owner.dmrId) {
    const id = config.owner.dmrId;
    if (!Number.isInteger(id) || id < 1 || id > 16776415) throw new RangeError(tr(`DMR-ID ${id} ist ungültig`, `DMR ID ${id} is invalid`));
    const entry = new Uint8Array(RADIO_ID_SIZE);
    entry.set(bcd(id), 0);
    putUtf16(entry, 4, config.owner.callsign || String(id), 0x20);
    at(ADDR.radioIds, RADIO_ID_SIZE).set(entry);
    at(ADDR.radioIds + RADIO_ID_ACTIVE, RADIO_ID_SIZE).set(entry);
    at(ADDR.radioIdBitmap, 1)[0] |= 1;
  }

  // Scan lists: one per zone with the same name, made of the channels to be scanned. The previous ones are
  // replaced because they refer to channel numbers. Each channel refers to the list of its first zone.
  const scanBits = at(ADDR.scanListBitmap, 32);
  scanBits.fill(0);
  const scanIds = new Set(channels.filter((c) => c.scan).map((c) => c.id));
  let lists = 0;
  for (const z of zones) {
    const all = z.channelIds.filter((id) => scanIds.has(id)).map((id) => number.get(id)).filter((n): n is number => n != null);
    if (!all.length || lists >= MAX_SCAN_LISTS) continue;
    if (all.length > SCAN_MEMBERS) notes.push(tr(`Scanliste „${z.name}“: nur die ersten ${SCAN_MEMBERS} von ${all.length} Kanälen.`, `Scan list "${z.name}": only the first ${SCAN_MEMBERS} of ${all.length} channels.`));
    const members = all.slice(0, SCAN_MEMBERS);
    at(ADDR.scanLists + lists * SCAN_LIST_SIZE, SCAN_LIST_SIZE).set(encodeScanList(z.name, members));
    for (const n of members) {
      const ref = at(channelAddr(n) + 0x1b, 1);
      if (ref[0] === 0xff) ref[0] = lists;
    }
    scanBits[lists >> 3] |= 1 << (lists & 7);
    lists++;
  }
  for (let i = lists; i < MAX_SCAN_LISTS; i++) at(ADDR.scanLists + i * SCAN_LIST_SIZE, SCAN_LIST_SIZE).fill(0xff);

  // GPS roaming (settings +0x2000, 32 × 0x10, round 6): on, zone, latitude/longitude like FIX, radius u16 in metres at +0x0C.
  // Free entries are 00 like the original software.
  // Without a list in the configuration the old one is cleared as well: its entries point to zones by index, and
  // those were just replaced – left in place, the radio would switch to wrong or missing zones.
  // Main switch "GPS Roaming" (round 24): off by default – while it is on, the radio picks the zone itself and blocks
  // changing the main side ("GPS Roaming working"). It can be switched on by key or menu.
  at(SETTINGS + GPS_ROAMING_ON, 1)[0] = config.gpsRoaming?.on ? 1 : 0;
  const roamTable = at(SETTINGS + GPS_ROAMING, 32 * 0x10);
  roamTable.fill(0);
  (config.gpsRoaming?.entries ?? []).slice(0, 32).forEach((g, i) => {
    const zi = zones.findIndex((z) => z.id === g.zoneId);
    if (zi < 0) throw new Error(tr(`GPS-Roaming: Zone ${g.zoneId} fehlt`, `GPS roaming: zone ${g.zoneId} is missing`));
    const r = roamTable.subarray(i * 0x10, (i + 1) * 0x10);
    r[0] = 1;
    r[1] = zi;
    r.set(fixFields(g.lat), 2);
    r.set(fixFields(g.lon), 6);
    const m = Math.min(65000, Math.round(g.radiusKm * 1000));
    r[0x0c] = m & 0xff; r[0x0d] = m >> 8;
  });
  // The selected zones of side A and B must exist too
  for (const o of [WORK_ZONE_A, WORK_ZONE_B]) {
    const z = at(SETTINGS + o, 1);
    if (z[0] >= zones.length) z[0] = 0;
  }

  // DMR roaming: one roaming channel per DMR repeater (offset) with its colour code, time slot from the channel ("No Use"),
  // all in one zone, which becomes the active one. Previous roaming channels and zones are replaced.
  if (config.roaming?.enabled) {
    const seen = new Set<string>();
    const reps = channels.filter((c) => c.mode === 'dmr' && !c.hotspot && c.txMHz != null && c.txMHz !== c.rxMHz)
      .filter((c) => { const k = `${c.rxMHz}/${c.txMHz}/${c.dmr?.colorCode}`; return !seen.has(k) && !!seen.add(k); });
    if (reps.length > ROAMING_MEMBERS) notes.push(tr(`Roaming: nur die ersten ${ROAMING_MEMBERS} von ${reps.length} DMR-Repeatern.`, `Roaming: only the first ${ROAMING_MEMBERS} of ${reps.length} DMR repeaters.`));
    const list = reps.slice(0, ROAMING_MEMBERS);
    for (let i = 0; i < ROAM_MAX_CH; i++) {
      const r = at(ROAMING + i * ROAM_CH, ROAM_CH);
      const c = list[i];
      if (!c) { r.fill(0xff); continue; }
      r.fill(0);
      r.set(bcd(Math.round(c.rxMHz * 1e5)), 0);
      r.set(bcd(Math.round(c.txMHz! * 1e5)), 4);
      r[0x08] = c.dmr?.colorCode ?? 16;
      r[0x09] = 2; // time slot "No Use": from the current channel
      putUtf16(r, 0x0a, c.name.replace(/ TS[12]\b/, ''), 0x20);
    }
    const chBits = at(ROAMING + 0x4000, 32);
    chBits.fill(0);
    list.forEach((_, i) => (chBits[i >> 3] |= 1 << (i & 7)));
    const zoneBits = at(ROAMING + 0x4080, 8);
    zoneBits.fill(0);
    zoneBits[0] = 1;
    for (let z = 0; z < ROAM_MAX_ZONES; z++) at(ROAMING + 0x5000 + z * ROAM_ZONE, ROAM_ZONE).fill(0xff);
    const zone = at(ROAMING + 0x5000, ROAM_ZONE);
    list.forEach((_, i) => (zone[i] = i));
    zone.fill(0, 0x40);
    putUtf16(zone, 0x40, 'DMR Repeater', 0x20);
    const set = (o: number, v: number) => (at(SETTINGS + o, 1)[0] = v);
    set(CUR_ROAM_ZONE, 0);
    // Automatic only on request (off by default): repeater check and auto roaming, start "out of range" (confirmed in round 23)
    const auto = config.roaming.auto ? 1 : 0;
    set(REPEATER_CHECK, auto);
    set(AUTO_ROAMING, auto);
    if (auto) set(ROAM_START, 1);
  }

  // APRS (docs/memory-map.md, "APRS"). Digital APRS channels stay.
  if (config.aprs?.enabled) {
    const a = config.aprs;
    const call = a.callsign.trim().toUpperCase();
    if (!/^[A-Z0-9]{3,6}$/.test(call)) throw new RangeError(tr(`APRS: Rufzeichen „${a.callsign}“ passt nicht (3–6 Buchstaben/Ziffern)`, `APRS: call sign "${a.callsign}" does not fit (3–6 letters/digits)`));
    if (!Number.isInteger(a.ssid) || a.ssid < 0 || a.ssid > 15) throw new RangeError(tr(`APRS: SSID ${a.ssid} ist ungültig`, `APRS: SSID ${a.ssid} is invalid`));
    if (a.symbol.length !== 2) throw new RangeError(tr(`APRS: Symbol „${a.symbol}“ braucht Tabelle und Zeichen`, `APRS: symbol "${a.symbol}" needs table and character`));
    if (!(APRS_PATHS as readonly string[]).includes(a.path)) throw new RangeError(tr(`APRS: Pfad „${a.path}“ ist nicht erlaubt`, `APRS: path "${a.path}" is not allowed`));
    if (a.fixes.length > MAX_FIXES) throw new RangeError(tr(`APRS: höchstens ${MAX_FIXES} feste Positionen`, `APRS: at most ${MAX_FIXES} fixed positions`));
    const b = at(APRS, 0x100);
    b[0x0b] = aprsIntervalIndex(a.beaconIntervalS);
    putAscii(b, 0x1d, call, 6);
    b[0x23] = a.ssid;
    putAscii(b, 0x24, a.path, 0x15);
    b[0x3b] = APRS_POWER;
    b[APRS_TX_TONE] = 1; // must be on: with 0 the radio sends no beacon at all (round 35)
    b[0x39] = a.symbol.charCodeAt(0);
    b[0x3a] = a.symbol.charCodeAt(1);
    b.set(bcd(Math.round(a.frequencyMHz * 1e5)), 0xac); // Transmit frequency 1, the APRS channel refers to it (index 0)
    a.fixes.forEach((f, i) => {
      if (!(Math.abs(f.lat) <= 90 && Math.abs(f.lon) <= 180)) throw new RangeError(tr(`APRS: Position „${f.name}“ ist ungültig`, `APRS: position "${f.name}" is invalid`));
      const lat = fixFields(f.lat, f.ambiguity), lon = fixFields(f.lon, f.ambiguity);
      if (i === 0) { b.set(lat, 0x0e); b.set(lon, 0x12); return; }
      // FIX 2–8: 7 bytes per field side by side
      [...lat, ...lon].forEach((v, k) => (b[0xcd + k * 7 + i - 1] = v));
    });
    if (a.text !== undefined) {
      // Upload Text (APRS +0x200): UTF-16, padded with 00 to 0x60 bytes like the original software (round 5)
      if (a.text.length > APRS_TEXT_MAX || !/^[\x20-\x7e]*$/.test(a.text)) throw new RangeError(tr(`APRS: Bakentext höchstens ${APRS_TEXT_MAX} Zeichen ohne Umlaute`, `APRS: beacon text at most ${APRS_TEXT_MAX} characters, no accented letters`));
      putUtf16(at(APRS + APRS_TEXT, APRS_TEXT_BYTES), 0, a.text, APRS_TEXT_BYTES);
    }
    const beacon = a.beacon === 'gps' ? 0 : a.beacon + 1;
    if (beacon > a.fixes.length) throw new RangeError(tr('APRS: Bake verweist auf eine feste Position, die es nicht gibt', 'APRS: beacon refers to a fixed position that does not exist'));
    // Upload Beacon (APRS +0x0D: 0 GPS, 1 fixed position) and which fixed position (settings 0x14E, round 22)
    b[UPLOAD_BEACON] = beacon ? 1 : 0;
    at(SETTINGS + SATE_LOCAL_KIND, 1)[0] = beacon;

    // Side B on the APRS channel (first channel of its zone), talking happens on A
    const aprsZone = zones.findIndex((z) => z.channelIds.some((id) => channels.find((c) => c.id === id)?.aprs));
    if (aprsZone >= 0) {
      const z = zones[aprsZone];
      const pos = z.channelIds.findIndex((id) => channels.find((c) => c.id === id)?.aprs);
      at(ADDR.zoneChannelB + aprsZone * 2, 2).set([pos & 0xff, pos >> 8]);
      at(SETTINGS + WORK_ZONE_B, 1)[0] = aprsZone;
      const zoneA = at(SETTINGS + WORK_ZONE_A, 1);
      if (zoneA[0] === aprsZone) zoneA[0] = 0;
      at(SETTINGS + MAIN_SIDE, 1)[0] = 0;
      at(APRS + DEC_PATH, 1)[0] = 1; // decode APRS on side B
    } else notes.push(tr('APRS: kein APRS-Kanal in den Zonen – Seite B bleibt, wie sie ist.', 'APRS: no APRS channel in the zones – side B stays as it is.'));
  }
  return { tables, notes };
}

/**
 * Marks the radio itself puts into every table slot (round 11): `22 33 44 55` at +0x3FBF4 and
 * `55 55 aa aa` at +0x3FFFC. The original software never writes them – nor does Anyway.
 */
export const SLOT_MARKERS: [number, number[]][] = [[0x3fbf4, [0x22, 0x33, 0x44, 0x55]], [0x3fffc, [0x55, 0x55, 0xaa, 0xaa]]];

/** Copy without the slot marks; other data in their blocks would be unknown → error. */
function withoutMarkers(data: Uint8Array): Uint8Array {
  const d = data.slice();
  for (const [o, mark] of SLOT_MARKERS) {
    if (o + mark.length > d.length) continue;
    const block = o - (o % 16);
    for (let i = block; i < block + 16; i++) {
      const isMark = i >= o && i < o + mark.length && d[i] === mark[i - o];
      if (d[i] !== 0xff && !isMark) throw new Error(tr(`Unbekannte Daten neben der Platz-Markierung bei +0x${i.toString(16)}`, `Unknown data next to the slot marker at +0x${i.toString(16)}`));
      d[i] = 0xff;
    }
  }
  return d;
}

/**
 * Used (non-ff) 16-byte blocks of a table as contiguous regions – the way the original software writes.
 * The slot marks of the radio are not written.
 */
export function usedRegions(addr: number, raw: Uint8Array): Region[] {
  const data = withoutMarkers(raw);
  const out: Region[] = [];
  let start = -1;
  for (let o = 0; o <= data.length; o += 16) {
    const used = o < data.length && data.subarray(o, o + 16).some((b) => b !== 0xff);
    if (used && start < 0) start = o;
    if (!used && start >= 0) {
      out.push({ addr: addr + start, data: data.slice(start, o) });
      start = -1;
    }
  }
  return out;
}

/** All regions to write, tables in ascending order; with `old` only tables that change. */
export function planRegions(tables: Map<number, Uint8Array>, old?: Map<number, Uint8Array>): Region[] {
  const same = (a: Uint8Array, b?: Uint8Array) => !!b && a.length === b.length && a.every((x, i) => x === b[i]);
  return [...tables].sort(([a], [b]) => a - b).filter(([a, d]) => !same(d, old?.get(a))).flatMap(([a, d]) => usedRegions(a, d));
}
