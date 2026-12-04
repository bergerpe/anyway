// Konfiguration aus dem Assistenten (model/config.ts) in die Tabellen des AT-D890UV einsetzen.
//
// Schreibregel (docs/memory-map.md, „Schreiben“): Beim Schreiben wird der Reserveplatz einer Tabelle gelöscht und
// nur das Geschriebene übernommen. Deshalb liest Anyway jede betroffene Tabelle vollständig, ändert sie und schreibt
// alle belegten (nicht ff) Blöcke zurück – genau so, wie die Original-Software ihre Tabellen schreibt (Runde 7).
//
// Ersetzt werden: alle Kanäle (Bitmap), alle Zonen und alle Scanlisten (je Zone eine; sie verweisen auf Kanalnummern).
// Sprechgruppen werden ergänzt, vorhandene bleiben. APRS (falls gewählt): Rufzeichen, SSID, Symbol, Pfad,
// Frequenz 1, Intervall, Bake (GPS oder FIX), feste Positionen; nur der APRS-Kanal sendet und empfängt APRS.
// Alles andere (Einstellungen, Kontakte …) bleibt unverändert.

import { APRS_PATHS, APRS_TEXT_MAX, type AprsFix, type Channel, type RadioConfig, type Squelch } from '../model/config';
import type { Region } from './backup';
import { APRS } from './aprs';
import { SETTINGS } from './settings';
import { ADDR, CHANNEL_BANK, CHANNEL_SIZE, CTCSS, TALKGROUP_SIZE, TALKGROUP_SLOTS, channelAddr } from './codeplug';
import { tr } from '../i18n.svelte';

export const SLOT = 0x40000; // Größe eines Tabellenplatzes (Tabelle X, Kopie X ± 0x40000)
export const MAX_ZONES = 250;
export const MAX_SCAN_LISTS = 250;
/** Höchstzahl Kanäle je Scanliste: Platz wäre für 231, geprüft ist nur, was die Original-Software schrieb – vorsichtig 50. */
export const SCAN_MEMBERS = 50;
const SCAN_LIST_SIZE = 0x200;
const RADIO_ID_SIZE = 0x40;
const RADIO_ID_ACTIVE = 0x4000; // Kopie von Eintrag 0
export const ZONE_MEMBERS = 0x200 / 2 - 1; // u16-Liste mit ffff-Ende
const TG_PER_SLOT = Math.floor(SLOT / TALKGROUP_SIZE);
const RX_GROUP = 0x1c; // Kanal: RX-Gruppenliste (Index, ff = keine)
const RX_GROUP_LIST_SIZE = 0x120;
const RX_GROUP_MAX = 64;

const tableOf = (addr: number) => addr - (addr % 0x80000);

// Roaming (Runde 22/23): Kanäle je 0x40 ab ROAMING, Belegung +0x4000, Zonen-Belegung +0x4080, Zonen je 0x80 ab +0x5000
export const ROAMING = 0x02080000;
export const ROAMING_MEMBERS = 63; // Mitgliederliste 0x40 Bytes mit ff-Ende
const ROAM_CH = 0x40, ROAM_ZONE = 0x80, ROAM_MAX_CH = 250, ROAM_MAX_ZONES = 64;
// Einstellungen (Reiter „Auto repeater“, Runde 3/23): aktive Roaming-Zone, Repeater-Prüfung, Startbedingung, Auto-Roaming
const GPS_ROAMING = 0x2000;
const GPS_ROAMING_ON = 0x114;
const CUR_ROAM_ZONE = 0xdb, REPEATER_CHECK = 0xdc, ROAM_START = 0xdf, AUTO_ROAMING = 0xe6;

// ---------- Kodierung einzelner Einträge ----------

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

/** Ton → [Art (0 aus, 1 CTCSS, 2 DCS), CTCSS-Index, DCS-Wert]. DCS-Codes sind Oktalziffern (754 = D754). */
function toneFields(t: Squelch | undefined): [number, number, number] {
  if (!t) return [0, 0, 0]; // unbenutzte Felder 0 wie die Original-Software (Runde 12)
  if (t.kind === 'ctcss') {
    const i = CTCSS.findIndex((hz) => Math.abs(hz - t.hz) < 0.05);
    if (i < 0) throw new RangeError(tr(`CTCSS ${t.hz} Hz gibt es am D890UV nicht`, `CTCSS ${t.hz} Hz is not available on the D890UV`));
    return [1, i, 0];
  }
  return [2, 0, parseInt(String(t.code), 8) + (t.inverted ? 0x200 : 0)];
}

const POWER = { low: 0, mid: 1, high: 2, turbo: 3 } as const;

/**
 * Ein Kanal (128 Bytes). Unbekannte Bytes bleiben 0 wie bei Kanälen, die die Original-Software aus einer CSV
 * importiert hat; unbenutzte Tonfelder 0, eigener Ton 251,1 Hz, TX-CC 1 – byte-gleich mit Runde 12 bis auf den Squelch-Modus.
 */
export function encodeChannel(ch: Channel, talkgroupIndex = 0): Uint8Array {
  if (ch.mode !== 'fm' && ch.mode !== 'dmr') throw new RangeError(tr(`${ch.name}: Betriebsart ${ch.mode} wird noch nicht geschrieben`, `${ch.name}: mode ${ch.mode} cannot be written yet`));
  const r = new Uint8Array(CHANNEL_SIZE);
  const rx = Math.round(ch.rxMHz * 1e5); // 10 Hz
  const tx = ch.txMHz == null ? rx : Math.round(ch.txMHz * 1e5);
  r.set(bcd(rx), 0);
  // Ablage; ohne Ablage steht hier die Sendefrequenz selbst (Original-Software, Runde 12)
  r.set(bcd(tx === rx ? tx : Math.abs(tx - rx)), 4);
  const dir = tx > rx ? 1 : tx < rx ? 2 : 0;
  const digital = ch.mode === 'dmr';
  if (isPmr446(ch.rxMHz)) { // PMR446: immer Low und 12,5 kHz, unabhängig von der Konfiguration
    if (digital) throw new RangeError(tr(`${ch.name}: PMR446 nur analog`, `${ch.name}: PMR446 analog only`));
    ch = { ...ch, power: 'low', bandwidthKHz: 12.5 };
  }
  r[0x08] = (digital ? 1 : 0) | (POWER[ch.power] << 2) | (!digital && ch.bandwidthKHz === 25 ? 0x10 : 0) | (dir << 6);

  const [encKind, encIdx, encDcs] = digital ? toneFields(null) : toneFields(ch.txTone);
  const [decKind, decIdx, decDcs] = digital ? toneFields(null) : toneFields(ch.rxTone);
  r[0x09] = decKind | (encKind << 2) | (ch.txMHz == null ? 0x20 : 0); // Bit 5: PTT gesperrt (nur Empfang)
  r[0x0a] = encIdx;
  r[0x0b] = decIdx;
  r[0x0c] = encDcs & 0xff; r[0x0d] = encDcs >> 8;
  r[0x0e] = decDcs & 0xff; r[0x0f] = decDcs >> 8;
  r[0x10] = 2511 & 0xff; r[0x11] = 2511 >> 8; // eigener CTCSS-Ton 251,1 Hz (Vorgabe)

  new DataView(r.buffer).setUint32(0x14, digital ? talkgroupIndex : 0, true);
  r[0x1b] = 0xff; // keine Scanliste
  r[0x1c] = 0xff; // keine RX-Gruppenliste
  r[0x20] = digital ? (ch.dmr?.colorCode ?? 1) : 1;
  r[0x21] = (digital && ch.dmr?.timeslot === 2 ? 1 : 0) | (ch.aprs ? 0x20 : 0); // Bit 5: APRS RX
  r[APRS_REPORT] = ch.aprs || ch.aprsBeacon ? 1 : 0; // APRS Report Type Analog (Menü „Upload Type“), Frequenz 1
  if (ch.aprs) r[0x3b] |= 0x08; // APRS RX „On (mute)“: empfangene Pakete stumm (Runde 1, Kanal 14)
  // Bit 1: DMR direkt statt über Repeater; Bit 2: nicht roamen (DMR ohne Repeater)
  r[0x34] = digital && tx === rx ? 0x02 | 0x04 : 0;
  r[0x43] = r[0x20];
  putUtf16(r, 0x44, ch.name, 0x20);
  return r;
}

/** PMR446-Kanäle 446,00625–446,19375 MHz. */
export const isPmr446 = (mhz: number) => mhz > 446.0 && mhz < 446.2;

/**
 * Scanliste (0x200 Bytes, docs/memory-map.md): Suchlauf aus, keine Prioritätskanäle, Zeiten in 0,1 s
 * (Look Back A 2,0 / B 3,0, Dropout 3,1, Dwell 3,1 s), Name UTF-16 bei 0x0E, Mitglieder ab 0x30 als Kanalindex
 * (0 = Kanal 1) mit ffff-Ende. Aufbau wie die beiden Scanlisten der Original-Software aus Runde 9.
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
  r.fill(0, 0xf8); // ab +0xF8 schreibt die Original-Software 00 (Runde 22)
  return r;
}

/**
 * Auto TX Interval (APRS +0x0B): Index n bedeutet 45 + 15·n Sekunden (wie bei anderen AnyTone-Modellen; passt zu
 * Runde 5: 120 s → 5). 600 s → 37.
 */
export function aprsIntervalIndex(seconds: number): number {
  return Math.min(255, Math.max(1, Math.round((seconds - 45) / 15)));
}

const MAX_FIXES = 8;
const APRS_POWER = 2; // APRS +0x3B: Sendeleistung wie im Kanal (0 Lo, 1 Mi, 2 Hi, 3 Turbo); Lo kommt oft nicht durch
const APRS_REPORT = 0x35; // Kanal: APRS Report Type (0 Off, 1 Analog), Runde 1
const UPLOAD_BEACON = 0x0d;
const APRS_TX_TONE = 0x0c; // APRS +0x0C: CPS "APRS TX Tone"; 0 = no beacon is sent (rounds 34/35), 1 = beacon sent and heard
const APRS_TEXT = 0x200;
const APRS_TEXT_BYTES = 0x60;
const SATE_LOCAL_KIND = 0x14e; // Einstellungen: Bake aus GPS (0) oder FIX 1–8
// Einstellungen, Runde 15 (am Gerät umgestellt und verglichen): Zone von Seite A/B (Index), Hauptseite (0 = A)
const WORK_ZONE_A = 0x1f;
const WORK_ZONE_B = 0x20;
const MAIN_SIDE = 0x2c;
const DEC_PATH = 0x00; // APRS +0x00: Dec Path (0 = A, 1 = B), Runde 15

/**
 * Grad → [Grad, Minuten, Hundertstelminuten, Halbkugel (1 = S/W)], wie FIX 1–8 sie speichern. Mit `ambiguity`
 * werden die hinteren Stellen abgeschnitten (APRS-Positionsunschärfe): 1 → 0,1′, 2 → 1′, 3 → 10′.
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

// ---------- Tabellen ----------

/** Tabellen, die gelesen und geschrieben werden müssen. */
export function tablesFor(config: RadioConfig): number[] {
  const banks = [...channelNumbers(writableChannels(config)).values()].map((n) => tableOf(channelAddr(n)));
  const t = [...banks, tableOf(channelAddr(4001)), tableOf(ADDR.zoneMembers), tableOf(ADDR.zoneNames), tableOf(ADDR.channelBitmap), tableOf(ADDR.zoneChannelA)];
  if (config.talkgroups.length) t.push(tableOf(ADDR.talkgroupOrder), tableOf(ADDR.talkgroups), tableOf(ADDR.talkgroupLookup));
  if (config.rxGroup) t.push(tableOf(ADDR.rxGroupLists));
  if (config.owner.dmrId) t.push(tableOf(ADDR.radioIds));
  if (config.roaming?.enabled) t.push(tableOf(ROAMING));
  t.push(tableOf(ADDR.scanLists));
  return [...new Set(t)].sort((a, b) => a - b);
}

const writableChannels = (config: RadioConfig) => config.channels.filter((c) => c.mode === 'fm' || c.mode === 'dmr');

/** Kanalplatz je Kanal: feste Nummer (Channel.number) oder – ältere Konfigurationen – der Reihe nach ab 1. */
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
  /** Neue Tabelleninhalte (je SLOT Bytes, ab Tabellenadresse). */
  tables: Map<number, Uint8Array>;
  notes: string[];
}

/**
 * Konfiguration in die gelesenen Tabellen einsetzen. `old` enthält je Tabelle (aus `tablesFor`) den vollständigen
 * Platz von SLOT Bytes. Gibt neue Kopien zurück; `old` bleibt unverändert (für die Rückgängig-Datei).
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

  // Sprechgruppen: vorhandene behalten, fehlende hinten anfügen (Einträge liegen lückenlos, dahinter ff)
  const tgIndex = new Map<number, number>();
  if (config.talkgroups.length) {
    let count = 0;
    // Liste endet am ersten ungültigen Eintrag. Dahinter kann ein Rest stehen: Die Original-Software füllt den letzten
    // Block mit 00 auf (13 Sprechgruppen → 8 Nullbytes bei +0xA28); der neue Eintrag überschreibt ihn.
    for (; count < TG_PER_SLOT; count++) {
      const r = at(ADDR.talkgroups + count * TALKGROUP_SIZE, TALKGROUP_SIZE);
      const s = Array.from(r.subarray(2, 6), (b) => b.toString(16).padStart(2, '0')).join('');
      if (!/^\d{8}$/.test(s) || Number(s) === 0) break; // ff, Nullbytes oder Müll
      if (!tgIndex.has(Number(s))) tgIndex.set(Number(s), count);
    }
    if (config.talkgroupsReplace) {
      // Liste aus dem Assistenten ersetzt die bisherige, in dieser Reihenfolge (= Reihenfolge am Gerät)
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
    // Reihenfolge-Liste (Runde 7/12: die Original-Software schreibt sie immer mit, 0 … n−1). Fehlt sie oder ist sie
    // kürzer, zeigt das Gerät nur einen Teil der Sprechgruppen bzw. falsche Namen (Runde 34).
    const order = at(ADDR.talkgroupOrder, TALKGROUP_SLOTS * 4);
    order.fill(0xff);
    const dv = new DataView(order.buffer, order.byteOffset, order.byteLength);
    for (let i = 0; i < count; i++) dv.setUint32(i * 4, i, true);
    // Nachschlage-Index (Runde 35): Das Gerät sucht den Namen zur ID hier, nicht in der Tabelle. Veraltet zeigte es
    // „2322 → Vorarlberg“ (alter Platz 12). Schlüssel wie beim Kontakt-Index, Bit 0 = Gruppenruf.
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

  // Kanäle auf ihre Plätze; Bitmap nur für 1–4000 neu, VFO A/B (4001/4002) bleiben
  const number = channelNumbers(channels);
  for (const c of channels) {
    const tg = c.dmr ? tgIndex.get(c.dmr.talkgroup) : undefined;
    if (c.mode === 'dmr' && tg == null) throw new Error(tr(`${c.name}: Sprechgruppe ${c.dmr?.talkgroup} fehlt in der Liste`, `${c.name}: talk group ${c.dmr?.talkgroup} is missing from the list`));
    const r = at(channelAddr(number.get(c.id)!), CHANNEL_SIZE);
    r.set(encodeChannel(c, tg ?? 0));
    if (c.mode === 'dmr' && config.rxGroup) r[RX_GROUP] = 0; // RX-Gruppenliste 1
  }

  // RX-Gruppenliste 1 (Runde 2): u32-Indizes in die Sprechgruppen-Tabelle, ffffffff = Ende, Name bei +0x100
  if (config.rxGroup) {
    const g = at(ADDR.rxGroupLists, RX_GROUP_LIST_SIZE);
    g.fill(0xff, 0, 0x100);
    const dv = new DataView(g.buffer, g.byteOffset, g.byteLength);
    config.rxGroup.talkgroups.map((id) => tgIndex.get(id)).filter((i): i is number => i != null).slice(0, RX_GROUP_MAX)
      .forEach((i, k) => dv.setUint32(k * 4, i, true));
    putUtf16(g, 0x100, config.rxGroup.name, 0x20);
  }
  const usedNumbers = new Set(number.values());
  // VFO A/B (4001/4002): nur die Leistung auf Hi, sonst bleibt alles
  for (const n of [4001, 4002]) {
    const r = at(channelAddr(n) + 0x08, 1);
    if (r[0] !== 0xff) r[0] = (r[0] & ~0x0c) | (POWER.high << 2);
    // Nach dem Ersetzen der Sprechgruppen darf der VFO nicht hinter das Listenende zeigen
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

  // Zonen ersetzen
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
    // Am Gerät gewählten Kanal (Position in der Zone) behalten, solange es ihn gibt; sonst erster/zweiter Kanal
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
  // Plätze früherer Zonen leeren, damit nichts Altes stehen bleibt
  for (let i = zones.length; i < MAX_ZONES; i++) {
    at(ADDR.zoneMembers + i * 0x200, 0x200).fill(0xff);
    at(ADDR.zoneNames + i * 0x40, 0x40).fill(0xff);
  }
  // Eigene DMR-ID: Eintrag 0 der Radio-ID-Liste (auf ihn verweisen die Kanäle) und seine Kopie bei +0x4000,
  // wie die Original-Software sie schreibt (Runde 12). Weitere Einträge bleiben.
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

  // Scanlisten: je Zone eine mit gleichem Namen aus den Kanälen, die gescannt werden sollen. Die bisherigen werden
  // ersetzt, weil sie auf Kanalnummern verweisen. Jeder Kanal verweist auf die Liste seiner ersten Zone.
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

  // GPS-Roaming (Einstellungen +0x2000, 32 × 0x10, Runde 6): an, Zone, Breite/Länge wie FIX, Radius u16 in Metern bei +0x0C.
  // Nur bei regionalen Zonen; freie Einträge 00 wie die Original-Software.
  if (config.gpsRoaming) {
    // Hauptschalter „GPS Roaming“ (Runde 24): standardmäßig aus – solange er an ist, bestimmt das Gerät die Zone selbst
    // und sperrt den Wechsel der Hauptseite („GPS Roaming working“). Einschalten per Taste oder Menü.
    at(SETTINGS + GPS_ROAMING_ON, 1)[0] = config.gpsRoaming.on ? 1 : 0;
    const list = config.gpsRoaming.entries.slice(0, 32);
    const tbl = at(SETTINGS + GPS_ROAMING, 32 * 0x10);
    tbl.fill(0);
    list.forEach((g, i) => {
      const zi = zones.findIndex((z) => z.id === g.zoneId);
      if (zi < 0) throw new Error(tr(`GPS-Roaming: Zone ${g.zoneId} fehlt`, `GPS roaming: zone ${g.zoneId} is missing`));
      const r = tbl.subarray(i * 0x10, (i + 1) * 0x10);
      r[0] = 1;
      r[1] = zi;
      r.set(fixFields(g.lat), 2);
      r.set(fixFields(g.lon), 6);
      const m = Math.min(65000, Math.round(g.radiusKm * 1000));
      r[0x0c] = m & 0xff; r[0x0d] = m >> 8;
    });
  }

  // DMR-Roaming: je DMR-Repeater (Ablage) ein Roaming-Kanal mit seinem Color Code, Zeitschlitz vom Kanal („No Use“),
  // alle in einer Zone; sie wird die aktive. Bisherige Roaming-Kanäle und -Zonen werden ersetzt.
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
      r[0x09] = 2; // Zeitschlitz „No Use“: vom aktuellen Kanal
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
    // Automatik nur auf Wunsch (Standard aus): Repeater-Prüfung und Auto-Roaming, Start „außer Reichweite“ (Runde 23 bestätigt)
    const auto = config.roaming.auto ? 1 : 0;
    set(REPEATER_CHECK, auto);
    set(AUTO_ROAMING, auto);
    if (auto) set(ROAM_START, 1);
  }

  // APRS (docs/memory-map.md, „APRS“). Digitale APRS-Kanäle bleiben.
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
    b.set(bcd(Math.round(a.frequencyMHz * 1e5)), 0xac); // Sendefrequenz 1, auf sie verweist der APRS-Kanal (Index 0)
    a.fixes.forEach((f, i) => {
      if (!(Math.abs(f.lat) <= 90 && Math.abs(f.lon) <= 180)) throw new RangeError(tr(`APRS: Position „${f.name}“ ist ungültig`, `APRS: position "${f.name}" is invalid`));
      const lat = fixFields(f.lat, f.ambiguity), lon = fixFields(f.lon, f.ambiguity);
      if (i === 0) { b.set(lat, 0x0e); b.set(lon, 0x12); return; }
      // FIX 2–8: je Feld 7 Bytes nebeneinander
      [...lat, ...lon].forEach((v, k) => (b[0xcd + k * 7 + i - 1] = v));
    });
    if (a.text !== undefined) {
      // Upload Text (APRS +0x200): UTF-16, mit 00 aufgefüllt auf 0x60 Bytes wie die Original-Software (Runde 5)
      if (a.text.length > APRS_TEXT_MAX || !/^[\x20-\x7e]*$/.test(a.text)) throw new RangeError(tr(`APRS: Bakentext höchstens ${APRS_TEXT_MAX} Zeichen ohne Umlaute`, `APRS: beacon text at most ${APRS_TEXT_MAX} characters, no accented letters`));
      putUtf16(at(APRS + APRS_TEXT, APRS_TEXT_BYTES), 0, a.text, APRS_TEXT_BYTES);
    }
    const beacon = a.beacon === 'gps' ? 0 : a.beacon + 1;
    if (beacon > a.fixes.length) throw new RangeError(tr('APRS: Bake verweist auf eine feste Position, die es nicht gibt', 'APRS: beacon refers to a fixed position that does not exist'));
    // Upload Beacon (APRS +0x0D: 0 GPS, 1 feste Position) und welche feste Position (Einstellungen 0x14E, Runde 22)
    b[UPLOAD_BEACON] = beacon ? 1 : 0;
    at(SETTINGS + SATE_LOCAL_KIND, 1)[0] = beacon;

    // Seite B auf den APRS-Kanal (erster Kanal seiner Zone), gesprochen wird auf A
    const aprsZone = zones.findIndex((z) => z.channelIds.some((id) => channels.find((c) => c.id === id)?.aprs));
    if (aprsZone >= 0) {
      const z = zones[aprsZone];
      const pos = z.channelIds.findIndex((id) => channels.find((c) => c.id === id)?.aprs);
      at(ADDR.zoneChannelB + aprsZone * 2, 2).set([pos & 0xff, pos >> 8]);
      at(SETTINGS + WORK_ZONE_B, 1)[0] = aprsZone;
      const zoneA = at(SETTINGS + WORK_ZONE_A, 1);
      if (zoneA[0] === aprsZone || zoneA[0] >= zones.length) zoneA[0] = 0;
      at(SETTINGS + MAIN_SIDE, 1)[0] = 0;
      at(APRS + DEC_PATH, 1)[0] = 1; // APRS auf Seite B dekodieren
    } else notes.push(tr('APRS: kein APRS-Kanal in den Zonen – Seite B bleibt, wie sie ist.', 'APRS: no APRS channel in the zones – side B stays as it is.'));
  }
  return { tables, notes };
}

/**
 * Markierungen, die das Funkgerät selbst in jeden Tabellenplatz setzt (Runde 11): `22 33 44 55` bei +0x3FBF4 und
 * `55 55 aa aa` bei +0x3FFFC. Die Original-Software schreibt sie nie – Anyway auch nicht.
 */
export const SLOT_MARKERS: [number, number[]][] = [[0x3fbf4, [0x22, 0x33, 0x44, 0x55]], [0x3fffc, [0x55, 0x55, 0xaa, 0xaa]]];

/** Kopie ohne die Platz-Markierungen; andere Daten in deren Blöcken wären unbekannt → Fehler. */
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
 * Belegte (nicht ff) 16-Byte-Blöcke einer Tabelle als zusammenhängende Bereiche – so schreibt die Original-Software.
 * Die Platz-Markierungen des Funkgeräts werden nicht mitgeschrieben.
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

/** Alle zu schreibenden Bereiche, Tabellen in aufsteigender Reihenfolge; mit `old` nur Tabellen, die sich ändern. */
export function planRegions(tables: Map<number, Uint8Array>, old?: Map<number, Uint8Array>): Region[] {
  const same = (a: Uint8Array, b?: Uint8Array) => !!b && a.length === b.length && a.every((x, i) => x === b[i]);
  return [...tables].sort(([a], [b]) => a - b).filter(([a, d]) => !same(d, old?.get(a))).flatMap(([a, d]) => usedRegions(a, d));
}
