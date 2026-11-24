// Einstellungen („Optional Setting“, Tabelle 0x03500000) gruppiert setzen. Je Gruppe nur, was für den
// Amateurfunk zählt; alles andere bleibt im Gerät, wie es ist. Speicherstellen: docs/memory-map.md.

import { SETTINGS } from './settings';

/** Farben für Kanalnamen, Zonen (und Rufzeichen), Reihenfolge der Original-Software (Runde 3, Werkswerte). */
export const NAME_COLORS = ['Orange', 'Rot', 'Gelb', 'Grün', 'Türkis', 'Blau', 'Weiß'] as const;
/** Farben der Standby-Schrift (Uhrzeit, Menüzeile), andere Reihenfolge (Runde 17: Grün = 5). */
export const CHAR_COLORS = ['Weiß', 'Schwarz', 'Orange', 'Rot', 'Gelb', 'Grün', 'Türkis', 'Blau'] as const;
type NameColor = (typeof NAME_COLORS)[number];
type CharColor = (typeof CHAR_COLORS)[number];

export interface ColorPackage {
  id: string;
  label: string;
  hint: string;
  channel: [NameColor, NameColor]; // A, B
  zone: [NameColor, NameColor];
  standby: CharColor;
  night?: boolean; // setzt Nachtmodus und Helligkeit 1
}

export const COLOR_PACKAGES: ColorPackage[] = [
  { id: 'clear', label: 'Klar', hint: 'Kanal weiß, Zone gelb – gut lesbar', channel: ['Weiß', 'Weiß'], zone: ['Gelb', 'Gelb'], standby: 'Weiß' },
  { id: 'split', label: 'A/B getrennt', hint: 'Seite B türkis/blau, z. B. für APRS auf B', channel: ['Weiß', 'Türkis'], zone: ['Gelb', 'Blau'], standby: 'Weiß' },
  { id: 'night', label: 'Nacht', hint: 'Orange und Rot, gedimmt – blendet nicht', channel: ['Orange', 'Orange'], zone: ['Rot', 'Rot'], standby: 'Orange', night: true },
  { id: 'factory', label: 'Werkseinstellung', hint: 'alles gelb', channel: ['Gelb', 'Gelb'], zone: ['Gelb', 'Gelb'], standby: 'Weiß' },
];

/** Auswahlliste „Auto Backlight Duration“ (Index = gespeicherter Wert, 0 = immer an). */
export const BACKLIGHT = ['immer an', '5 s', '10 s', '15 s', '20 s', '25 s', '30 s', '1 min', '2 min', '3 min', '4 min', '5 min', '15 min', '30 min', '45 min', '60 min'] as const;
export const LAST_CALLER = ['aus', 'DMR-ID', 'Rufzeichen', 'Rufzeichen und ID'] as const;
export const CALL_DISPLAY = ['Talker Alias aus', 'nach Rufzeichen', 'nach Name'] as const;

export interface DisplaySettings {
  colors: string; // COLOR_PACKAGES.id
  brightness: number; // 1–5
  backlight: number; // Index in BACKLIGHT
  txBacklightS: number; // Nachleuchten beim Senden, 0 = aus, 1–30 s
  rxBacklightS: number; // beim Empfang, 0 = immer, 1–30 s
  nightMode: boolean;
  subChannel: boolean; // Seite B anzeigen
  showFrequency: boolean; // statt Kanalname
  showTime: boolean;
  lastCaller: number; // Index in LAST_CALLER
  callDisplay: number; // Index in CALL_DISPLAY
  dmrInfo: { type: boolean; slot: boolean; colorCode: boolean };
}

/**
 * Tastenfunktionen für den Amateurfunk. Nummer = Reihenfolge der Liste in der Anleitung (Kap. 4.3) bzw. im
 * Programming Guide (12.15); gemessen (Runden 16/19) oder aus der Reihenfolge abgeleitet (TX NR).
 */
export const KEY_FUNCTIONS: [number, string][] = [
  [0, 'aus'], [1, 'Akkuspannung'], [2, 'Sendeleistung'], [3, 'Talk Around'], [4, 'Reverse'], [7, 'VOX'],
  [8, 'VFO/Kanal'], [10, 'Suchlauf'], [31, 'VFO-Suchlauf'], [15, 'SMS'], [16, 'Wählen'], [17, 'GPS-Info'],
  [48, 'GPS ein/aus'], [18, 'Monitor (Rauschsperre auf)'], [56, 'Rauschsperre einstellen'], [19, 'Hauptseite A/B'],
  [29, 'Seite B ein/aus'], [28, 'Digital Monitor'], [39, 'Zeitschlitz'], [41, 'Zone wählen'], [33, 'Rückruf (Last Call)'],
  [34, 'Kanaltyp'], [51, 'APRS senden'], [52, 'APRS-Info'], [59, 'Rauschunterdrückung RX'], [60, 'Rauschunterdrückung TX'],
];
export const KEYS = ['PF1', 'PF2', 'PF3', 'P1', 'P2'] as const;
export const KEY_HINT: Record<(typeof KEYS)[number], string> = {
  PF1: 'seitlich oben', PF2: 'seitlich unten', PF3: 'orange, oben', P1: 'unter dem Display links', P2: 'unter dem Display rechts',
};

export interface KeySettings {
  /** je Taste [kurz, lang] als Funktionsnummer */
  keys: Record<(typeof KEYS)[number], [number, number]>;
  longPressS: number; // 1–5
  autoLock: boolean;
}

export const TALK_PERMIT = ['aus', 'Digital', 'Analog', 'Digital und Analog'] as const;
export const DIGI_IDLE = ['aus', 'Typ 1', 'Typ 2', 'Typ 3'] as const;
/** Mikrofonverstärkung: gespeichert 0–4 = Stufe 1–5, 5 = Auto */
export const MIC_GAIN = ['1', '2', '3', '4', '5', 'Auto'] as const;

export interface AudioSettings {
  keyTone: boolean;
  startupSound: boolean;
  talkPermit: number; // Index in TALK_PERMIT
  analogIdleTone: boolean;
  digitalIdleTone: number; // Index in DIGI_IDLE
  smsRing: boolean;
  callRing: boolean;
  maxVolume: number; // 1–8, gespeichert wie angezeigt
  maxHeadphone: number; // 1–8
  micDmr: number; // Index in MIC_GAIN
  micAnalog: number;
  drc: boolean;
  rxNoiseReduction: number; // 0 aus, 1–5
  txNoiseReduction: number;
}

export interface RadioSettings {
  display: DisplaySettings;
  audio: AudioSettings;
  keys: KeySettings;
  /** Andere DMR-Stationen dürfen die eigene Position abfragen */
  gpsReply: boolean;
}

export const defaultSettings = (): RadioSettings => ({
  display: {
    colors: 'clear', brightness: 3, backlight: 7, txBacklightS: 5, rxBacklightS: 5, nightMode: false,
    subChannel: true, showFrequency: false, showTime: true, lastCaller: 2, callDisplay: 1,
    dmrInfo: { type: true, slot: true, colorCode: true },
  },
  audio: {
    keyTone: false, startupSound: false, talkPermit: 1, analogIdleTone: false, digitalIdleTone: 0, smsRing: true,
    callRing: true, maxVolume: 3, maxHeadphone: 3, micDmr: 5, micAnalog: 5, drc: true, rxNoiseReduction: 0, txNoiseReduction: 0,
  },
  keys: {
    keys: { PF1: [18, 10], PF2: [51, 17], PF3: [2, 48], P1: [19, 29], P2: [8, 4] },
    longPressS: 1, autoLock: false,
  },
  gpsReply: false,
});

// Offsets in der Einstellungs-Tabelle (docs/memory-map.md, Runden 3/4/17)
const O = {
  showFrequency: 0x01, brightness: 0x26, backlight: 0x27, subChannel: 0x2d, lastCaller: 0x4d, showTime: 0x51,
  callDisplay: 0xaf, standbyColor: 0xc0, txBacklight: 0xe0, rxBacklight: 0xe5, channelColorA: 0xe3,
  channelColorB: 0x109, zoneColorA: 0x10d, zoneColorB: 0x10e, dmrInfo: 0x110, nightMode: 0x14d,
  keyShort: 0x10, keyLong: 0x41, longPress: 0x46, keyLock: 0x02,
  remoteKill: 0x3c, remoteMonitor: 0x3e, gpsReply: 0x3f,
  keyTone: 0x00, startupSound: 0x39, talkPermit: 0x31, analogIdleTone: 0x111, digitalIdleTone: 0x36, smsRing: 0x29,
  callRing: 0x2f, maxVolume: 0x3b, maxHeadphone: 0x52, micDmr: 0x0f, micAnalog: 0x113, drc: 0x147, rxNr: 0x148, txNr: 0x149,
} as const;

const int = (v: number, lo: number, hi: number, what: string) => {
  if (!Number.isInteger(v) || v < lo || v > hi) throw new RangeError(`${what}: ${v} liegt nicht zwischen ${lo} und ${hi}`);
  return v;
};

/** Einstellungen in eine Kopie der gelesenen Tabelle 0x03500000 (SLOT Bytes) einsetzen. */
export function applySettings(table: Uint8Array, s: RadioSettings): Uint8Array {
  const t = table.slice();
  const d = s.display;
  const pkg = COLOR_PACKAGES.find((p) => p.id === d.colors);
  if (!pkg) throw new RangeError(`Farbpaket „${d.colors}“ gibt es nicht`);
  const name = (c: NameColor) => NAME_COLORS.indexOf(c);
  t[O.channelColorA] = name(pkg.channel[0]);
  t[O.channelColorB] = name(pkg.channel[1]);
  t[O.zoneColorA] = name(pkg.zone[0]);
  t[O.zoneColorB] = name(pkg.zone[1]);
  t[O.standbyColor] = CHAR_COLORS.indexOf(pkg.standby);
  t[O.brightness] = int(d.brightness, 1, 5, 'Helligkeit') - 1;
  t[O.backlight] = int(d.backlight, 0, BACKLIGHT.length - 1, 'Beleuchtung');
  t[O.txBacklight] = int(d.txBacklightS, 0, 30, 'Beleuchtung beim Senden');
  t[O.rxBacklight] = int(d.rxBacklightS, 0, 30, 'Beleuchtung beim Empfang');
  t[O.nightMode] = d.nightMode ? 1 : 0;
  t[O.subChannel] = d.subChannel ? 1 : 0;
  t[O.showFrequency] = d.showFrequency ? 1 : 0;
  t[O.showTime] = d.showTime ? 1 : 0;
  t[O.lastCaller] = int(d.lastCaller, 0, LAST_CALLER.length - 1, 'Letzter Anrufer');
  t[O.callDisplay] = int(d.callDisplay, 0, CALL_DISPLAY.length - 1, 'Anrufer-Anzeige');
  t[O.dmrInfo] = (t[O.dmrInfo] & ~0x07) | (d.dmrInfo.type ? 1 : 0) | (d.dmrInfo.slot ? 2 : 0) | (d.dmrInfo.colorCode ? 4 : 0);

  const a = s.audio;
  t[O.keyTone] = a.keyTone ? 1 : 0;
  t[O.startupSound] = a.startupSound ? 1 : 0;
  t[O.talkPermit] = int(a.talkPermit, 0, TALK_PERMIT.length - 1, 'Sprecherlaubnis-Ton');
  t[O.analogIdleTone] = a.analogIdleTone ? 1 : 0;
  t[O.digitalIdleTone] = int(a.digitalIdleTone, 0, DIGI_IDLE.length - 1, 'Kanal-frei-Ton digital');
  t[O.smsRing] = a.smsRing ? 1 : 0;
  t[O.callRing] = a.callRing ? 1 : 0;
  t[O.maxVolume] = int(a.maxVolume, 1, 8, 'Höchstlautstärke');
  t[O.maxHeadphone] = int(a.maxHeadphone, 1, 8, 'Höchstlautstärke Kopfhörer');
  t[O.micDmr] = int(a.micDmr, 0, MIC_GAIN.length - 1, 'Mikrofon DMR');
  t[O.micAnalog] = int(a.micAnalog, 0, MIC_GAIN.length - 1, 'Mikrofon analog');
  t[O.drc] = a.drc ? 1 : 0;
  t[O.rxNr] = int(a.rxNoiseReduction, 0, 5, 'Rauschunterdrückung RX');
  t[O.txNr] = int(a.txNoiseReduction, 0, 5, 'Rauschunterdrückung TX');

  const k = s.keys;
  KEYS.forEach((key, i) => {
    const [short, long] = k.keys[key];
    for (const f of [short, long]) if (!KEY_FUNCTIONS.some(([n]) => n === f)) throw new RangeError(`${key}: Funktion ${f} ist nicht vorgesehen`);
    t[O.keyShort + i] = short;
    t[O.keyLong + i] = long;
  });
  t[O.longPress] = int(k.longPressS, 1, 5, 'Langer Tastendruck') - 1;
  t[O.keyLock] = k.autoLock ? 1 : 0;

  // Betriebsfunk-Funktionen immer aus; Positionsabfrage nur auf Wunsch
  t[O.remoteKill] = 0;
  t[O.remoteMonitor] = 0;
  t[O.gpsReply] = s.gpsReply ? 1 : 0;
  return t;
}

export const SETTINGS_TABLE = SETTINGS;
