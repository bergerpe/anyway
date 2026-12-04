// Einstellungen („Optional Setting“, Tabelle 0x03500000) gruppiert setzen. Je Gruppe nur, was für den
// Amateurfunk zählt; alles andere bleibt im Gerät, wie es ist. Speicherstellen: docs/memory-map.md.

import { SETTINGS } from './settings';
import { AM_TABLE, FM_TABLE, applyAm, applyFm, defaultBroadcast, type BroadcastSettings } from './broadcast';
import { tr } from '../i18n.svelte';

/** Farben für Kanalnamen, Zonen (und Rufzeichen), Reihenfolge der Original-Software (Runde 3, Werkswerte). */
export const NAME_COLORS = ['Orange', 'Rot', 'Gelb', 'Grün', 'Türkis', 'Blau', 'Weiß'] as const;
/** Farben der Standby-Schrift (Uhrzeit, Menüzeile), andere Reihenfolge (Runde 17: Grün = 5). */
export const CHAR_COLORS = ['Weiß', 'Schwarz', 'Orange', 'Rot', 'Gelb', 'Grün', 'Türkis', 'Blau'] as const;
/** Gerätefarben als Bildschirmfarben – nur für Vorschauen in der App */
export const COLOR_CSS: Record<string, string> = {
  Orange: '#ff9a1f', Rot: '#ff3b30', Gelb: '#ffe14a', Grün: '#3ddc5a', Türkis: '#2ee6d6', Blau: '#3d8bff', Weiß: '#ffffff', Schwarz: '#000000',
};
type NameColor = (typeof NAME_COLORS)[number];
type CharColor = (typeof CHAR_COLORS)[number];

export interface ColorPackage {
  id: string;
  label: string;
  hint: string;
  channel: [NameColor, NameColor]; // A, B
  zone: [NameColor, NameColor];
  standby: CharColor;
  callsign: NameColor; // last caller / call sign (CPS "Call Sign Display Color", factory red)
  night?: boolean; // setzt Nachtmodus und Helligkeit 1
}

export const COLOR_PACKAGES: ColorPackage[] = [
  { id: 'clear', label: 'Klar', hint: 'Kanal weiß, Zone gelb – gut lesbar', channel: ['Weiß', 'Weiß'], zone: ['Gelb', 'Gelb'], standby: 'Weiß', callsign: 'Gelb' },
  { id: 'split', label: 'A/B getrennt', hint: 'Seite B türkis/blau, z. B. für APRS auf B', channel: ['Weiß', 'Türkis'], zone: ['Gelb', 'Blau'], standby: 'Weiß', callsign: 'Gelb' },
  { id: 'night', label: 'Nacht', hint: 'Orange und Rot, gedimmt – blendet nicht', channel: ['Orange', 'Orange'], zone: ['Rot', 'Rot'], standby: 'Orange', callsign: 'Orange', night: true },
  { id: 'factory', label: 'Werkseinstellung', hint: 'alles gelb, Rufzeichen rot', channel: ['Gelb', 'Gelb'], zone: ['Gelb', 'Gelb'], standby: 'Weiß', callsign: 'Rot' },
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
  [48, 'GPS ein/aus'], [53, 'GPS-Roaming ein/aus'], [18, 'Monitor (Rauschsperre auf)'], [56, 'Rauschsperre einstellen'], [19, 'Hauptseite A/B'],
  [29, 'Seite B ein/aus'], [28, 'Digital Monitor'], [39, 'Zeitschlitz'], [41, 'Zone wählen'], [33, 'Rückruf (Last Call)'],
  [34, 'Kanaltyp'], [11, 'UKW-Radio/Flugfunk'], [51, 'APRS senden'], [52, 'APRS-Info'], [59, 'Rauschunterdrückung RX'], [60, 'Rauschunterdrückung TX'],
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

export const STEPS_KHZ = ['2,5', '5', '6,25', '8,33', '10', '12,5', '20', '25', '30', '50'] as const;
/** TOT: Index 0 = aus, n = n·30 s (Auswahlliste der Original-Software) */
export const TOT_MAX_INDEX = 10;
export const TBST_HZ = [1000, 1450, 1750, 2100] as const;
export const DIGI_MONITOR = ['aus', 'ein Zeitschlitz', 'beide Zeitschlitze'] as const;
export const STE_CTCSS = ['aus', 'Silent', '120°', '180°', '240°'] as const;
export const STE_NO_SIGNAL = ['aus', '55,2 Hz', '259,2 Hz'] as const;

export interface OperationSettings {
  squelchA: number; // 0 aus, 1–5
  squelchB: number;
  step: number; // Index in STEPS_KHZ
  tot: number; // Index, siehe TOT_MAX_INDEX
  totWarning: boolean;
  tbst: number; // Index in TBST_HZ
  txPowerAgc: boolean;
  digitalMonitor: number; // Index in DIGI_MONITOR
  steCtcss: number; // Index in STE_CTCSS
  steNoSignal: number; // Index in STE_NO_SIGNAL
  steTimeMs: number; // 10–1000 in 10er-Schritten
}

export const STARTUP_SCREEN = ['Standardbild', 'Text', 'eigenes Bild'] as const;
export const STARTUP_TEXT_MAX = 14; // Kästchen in der Original-Software
export const GPS_SYSTEMS = ['GPS', 'BDS', 'GPS + BDS', 'GLONASS', 'GPS + GLONASS', 'BDS + GLONASS', 'alle'] as const;
/** Zeitzonen = Auswahlliste der Original-Software (Screenshots Runde 22; 14 = UTC+1, 15 = UTC+2 am Gerät bestätigt) */
const TZ = ['-12:00', '-11:00', '-10:00', '-09:00', '-08:00', '-07:00', '-06:00', '-05:00', '-04:00', '-03:30', '-03:00',
  '-02:00', '-01:00', '', '+01:00', '+02:00', '+03:00', '+03:30', '+04:00', '+04:30', '+05:00', '+05:30', '+05:45', '+06:00',
  '+07:00', '+08:00', '+08:30', '+09:00', '+09:30', '+10:00', '+10:30', '+11:00', '+12:00', '+13:00'];
const TZ_HINT: Record<string, string> = { '': ' (Westeuropa Winter, GB)', '+01:00': ' (Mitteleuropa Winter)', '+02:00': ' (Mitteleuropa Sommer)', '+03:00': ' (Osteuropa Sommer)' };
export const TIME_ZONES: [number, string][] = TZ.map((z, i) => [i, `UTC${z}${TZ_HINT[z] ?? ''}`]);
export const AUTO_OFF = ['aus', '10 min', '30 min', '60 min', '120 min'] as const;
export const POWER_SAVE = ['aus', '1:1', '2:1'] as const;

export interface StartupSettings { screen: number; text: [string, string] }
export interface GpsSettings { on: boolean; systems: number; timeZone: number }
export interface PowerSettings { autoOff: number; powerSave: number }

/**
 * Bluetooth („BT On/Off“ im Menü VOX/BT): aus, an (Headset, Lautsprecher-Mikrofon) oder KISS-TNC – dann tauscht eine
 * App auf dem Smartphone (z. B. APRSdroid) APRS-Pakete über das Funkgerät aus.
 * Byte 0x0B1 aus den Exporten der Runden 3/4 (CSV „BlueToothOn“ = 1) und dem Stand vom 29.11.2026 (2); am Gerät noch zu bestätigen.
 */
export const BLUETOOTH_MODES = ['aus', 'an (Headset)', 'KISS-TNC (APRS-App)'] as const;
export interface BluetoothSettings { mode: number }

export interface RadioSettings {
  /** Optional: UKW-Radio und Flugfunk; aus = Tabellen bleiben, wie sie sind */
  broadcast: BroadcastSettings & { enabled: boolean };
  startup: StartupSettings;
  gps: GpsSettings;
  power: PowerSettings;
  display: DisplaySettings;
  operation: OperationSettings;
  audio: AudioSettings;
  keys: KeySettings;
  /** Andere DMR-Stationen dürfen die eigene Position abfragen */
  gpsReply: boolean;
  bluetooth: BluetoothSettings;
}

export const defaultSettings = (callsign = ''): RadioSettings => ({
  bluetooth: { mode: 0 },
  broadcast: { enabled: false, ...defaultBroadcast() },
  startup: { screen: 2, text: [callsign.toUpperCase().slice(0, STARTUP_TEXT_MAX), ''] },
  gps: { on: true, systems: 0, timeZone: 14 },
  power: { autoOff: 0, powerSave: 1 },
  display: {
    colors: 'clear', brightness: 3, backlight: 7, txBacklightS: 5, rxBacklightS: 5, nightMode: false,
    subChannel: true, showFrequency: false, showTime: true, lastCaller: 2, callDisplay: 1,
    dmrInfo: { type: true, slot: true, colorCode: true },
  },
  operation: {
    squelchA: 1, squelchB: 1, step: 5, tot: 4, totWarning: true, tbst: 2, txPowerAgc: false, digitalMonitor: 0,
    steCtcss: 1, steNoSignal: 2, steTimeMs: 250,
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
  callDisplay: 0xaf, callsignColor: 0xbc, standbyColor: 0xc0, txBacklight: 0xe0, rxBacklight: 0xe5, channelColorA: 0xe3,
  channelColorB: 0x109, zoneColorA: 0x10d, zoneColorB: 0x10e, dmrInfo: 0x110, nightMode: 0x14d,
  keyShort: 0x10, keyLong: 0x41, longPress: 0x46, keyLock: 0x02,
  fmMonitor: 0x2b,
  remoteKill: 0x3c, remoteMonitor: 0x3e, gpsReply: 0x3f, bluetooth: 0xb1,
  keyTone: 0x00, startupSound: 0x39, talkPermit: 0x31, analogIdleTone: 0x111, digitalIdleTone: 0x36, smsRing: 0x29,
  startupScreen: 0x06, startupText: 0x900, gpsOn: 0x28, gpsSystems: 0x105, timeZone: 0x30, autoOff: 0x03, powerSave: 0x0b,
  squelchA: 0x09, squelchB: 0x0a, step: 0x08, tot: 0x04, totWarning: 0x10b, tbst: 0x2e, txPowerAgc: 0x10c,
  digitalMonitor: 0x49, steCtcss: 0x17, steNoSignal: 0x18, steTime: 0x106,
  callRing: 0x2f, maxVolume: 0x3b, maxHeadphone: 0x52, micDmr: 0x0f, micAnalog: 0x113, drc: 0x147, rxNr: 0x148, txNr: 0x149,
} as const;

const int = (v: number, lo: number, hi: number, what: string) => {
  if (!Number.isInteger(v) || v < lo || v > hi) throw new RangeError(tr(`${what}: ${v} liegt nicht zwischen ${lo} und ${hi}`, `${what}: ${v} is not between ${lo} and ${hi}`));
  return v;
};

/** Einstellungen in eine Kopie der gelesenen Tabelle 0x03500000 (SLOT Bytes) einsetzen. */
export function applySettings(table: Uint8Array, s: RadioSettings): Uint8Array {
  const t = table.slice();
  const d = s.display;
  const pkg = COLOR_PACKAGES.find((p) => p.id === d.colors);
  if (!pkg) throw new RangeError(tr(`Farbpaket „${d.colors}“ gibt es nicht`, `Colour set "${d.colors}" does not exist`));
  const name = (c: NameColor) => NAME_COLORS.indexOf(c);
  t[O.channelColorA] = name(pkg.channel[0]);
  t[O.channelColorB] = name(pkg.channel[1]);
  t[O.zoneColorA] = name(pkg.zone[0]);
  t[O.zoneColorB] = name(pkg.zone[1]);
  t[O.standbyColor] = CHAR_COLORS.indexOf(pkg.standby);
  t[O.callsignColor] = name(pkg.callsign); // round 34

  t[O.brightness] = int(d.brightness, 1, 5, tr('Helligkeit', 'Brightness')) - 1;
  t[O.backlight] = int(d.backlight, 0, BACKLIGHT.length - 1, tr('Beleuchtung', 'Backlight'));
  t[O.txBacklight] = int(d.txBacklightS, 0, 30, tr('Beleuchtung beim Senden', 'Backlight when transmitting'));
  t[O.rxBacklight] = int(d.rxBacklightS, 0, 30, tr('Beleuchtung beim Empfang', 'Backlight when receiving'));
  t[O.nightMode] = d.nightMode ? 1 : 0;
  t[O.subChannel] = d.subChannel ? 1 : 0;
  t[O.showFrequency] = d.showFrequency ? 1 : 0;
  t[O.showTime] = d.showTime ? 1 : 0;
  t[O.lastCaller] = int(d.lastCaller, 0, LAST_CALLER.length - 1, tr('Letzter Anrufer', 'Last caller'));
  t[O.callDisplay] = int(d.callDisplay, 0, CALL_DISPLAY.length - 1, tr('Anrufer-Anzeige', 'Caller display'));
  t[O.dmrInfo] = (t[O.dmrInfo] & ~0x07) | (d.dmrInfo.type ? 1 : 0) | (d.dmrInfo.slot ? 2 : 0) | (d.dmrInfo.colorCode ? 4 : 0);

  const st = s.startup;
  t[O.startupScreen] = int(st.screen, 0, STARTUP_SCREEN.length - 1, tr('Einschaltanzeige', 'Power-on display'));
  st.text.forEach((line, i) => {
    if (line.length > STARTUP_TEXT_MAX || !/^[\x20-\x7e]*$/.test(line)) throw new RangeError(tr(`Einschalttext Zeile ${i + 1}: höchstens ${STARTUP_TEXT_MAX} Zeichen ohne Umlaute`, `Power-on text line ${i + 1}: at most ${STARTUP_TEXT_MAX} characters, no accented letters`));
    const o = O.startupText + i * 0x20;
    t.fill(0, o, o + 0x20);
    for (let k = 0; k < line.length; k++) t[o + k * 2] = line.charCodeAt(k);
  });
  t[O.gpsOn] = s.gps.on ? 1 : 0;
  t[O.gpsSystems] = int(s.gps.systems, 0, GPS_SYSTEMS.length - 1, tr('Satellitensysteme', 'Satellite systems'));
  if (!TIME_ZONES.some(([v]) => v === s.gps.timeZone)) throw new RangeError(tr(`Zeitzone ${s.gps.timeZone} ist nicht vorgesehen`, `Time zone ${s.gps.timeZone} is not supported`));
  t[O.timeZone] = s.gps.timeZone;
  t[O.autoOff] = int(s.power.autoOff, 0, AUTO_OFF.length - 1, tr('Automatisch ausschalten', 'Auto power off'));
  t[O.powerSave] = int(s.power.powerSave, 0, POWER_SAVE.length - 1, tr('Stromsparmodus', 'Power save'));

  const op = s.operation;
  t[O.squelchA] = int(op.squelchA, 0, 5, tr('Rauschsperre A', 'Squelch A'));
  t[O.squelchB] = int(op.squelchB, 0, 5, tr('Rauschsperre B', 'Squelch B'));
  t[O.step] = int(op.step, 0, STEPS_KHZ.length - 1, tr('Kanalraster', 'Channel step'));
  t[O.tot] = int(op.tot, 0, TOT_MAX_INDEX, tr('Sendezeitbegrenzung', 'Transmit time limit'));
  t[O.totWarning] = op.totWarning ? 1 : 0;
  t[O.tbst] = int(op.tbst, 0, TBST_HZ.length - 1, tr('Tonruf', 'Tone burst'));
  t[O.txPowerAgc] = op.txPowerAgc ? 1 : 0;
  t[O.digitalMonitor] = int(op.digitalMonitor, 0, DIGI_MONITOR.length - 1, 'Digital Monitor');
  t[O.steCtcss] = int(op.steCtcss, 0, STE_CTCSS.length - 1, tr('STE mit CTCSS', 'STE with CTCSS'));
  t[O.steNoSignal] = int(op.steNoSignal, 0, STE_NO_SIGNAL.length - 1, tr('STE ohne Subton', 'STE without subtone'));
  if (op.steTimeMs % 10) throw new RangeError(tr('STE-Zeit in 10-ms-Schritten', 'STE time in steps of 10 ms'));
  t[O.steTime] = int(op.steTimeMs / 10, 1, 100, tr('STE-Zeit', 'STE time'));

  const a = s.audio;
  t[O.keyTone] = a.keyTone ? 1 : 0;
  t[O.startupSound] = a.startupSound ? 1 : 0;
  t[O.talkPermit] = int(a.talkPermit, 0, TALK_PERMIT.length - 1, tr('Sprecherlaubnis-Ton', 'Talk permit tone'));
  t[O.analogIdleTone] = a.analogIdleTone ? 1 : 0;
  t[O.digitalIdleTone] = int(a.digitalIdleTone, 0, DIGI_IDLE.length - 1, tr('Kanal-frei-Ton digital', 'Channel idle tone digital'));
  t[O.smsRing] = a.smsRing ? 1 : 0;
  t[O.callRing] = a.callRing ? 1 : 0;
  t[O.maxVolume] = int(a.maxVolume, 1, 8, tr('Höchstlautstärke', 'Maximum volume'));
  t[O.maxHeadphone] = int(a.maxHeadphone, 1, 8, tr('Höchstlautstärke Kopfhörer', 'Maximum volume headphones'));
  t[O.micDmr] = int(a.micDmr, 0, MIC_GAIN.length - 1, tr('Mikrofon DMR', 'Microphone DMR'));
  t[O.micAnalog] = int(a.micAnalog, 0, MIC_GAIN.length - 1, tr('Mikrofon analog', 'Microphone analog'));
  t[O.drc] = a.drc ? 1 : 0;
  t[O.rxNr] = int(a.rxNoiseReduction, 0, 5, tr('Rauschunterdrückung RX', 'Noise reduction RX'));
  t[O.txNr] = int(a.txNoiseReduction, 0, 5, tr('Rauschunterdrückung TX', 'Noise reduction TX'));

  const k = s.keys;
  KEYS.forEach((key, i) => {
    const [short, long] = k.keys[key];
    for (const f of [short, long]) if (!KEY_FUNCTIONS.some(([n]) => n === f)) throw new RangeError(tr(`${key}: Funktion ${f} ist nicht vorgesehen`, `${key}: function ${f} is not supported`));
    t[O.keyShort + i] = short;
    t[O.keyLong + i] = long;
  });
  t[O.longPress] = int(k.longPressS, 1, 5, tr('Langer Tastendruck', 'Long key press')) - 1;
  t[O.keyLock] = k.autoLock ? 1 : 0;

  if (s.broadcast.enabled) t[O.fmMonitor] = s.broadcast.fmMonitor ? 1 : 0;

  // Betriebsfunk-Funktionen immer aus; Positionsabfrage nur auf Wunsch
  t[O.remoteKill] = 0;
  t[O.remoteMonitor] = 0;
  t[O.gpsReply] = s.gpsReply ? 1 : 0;
  t[O.bluetooth] = int(s.bluetooth.mode, 0, BLUETOOTH_MODES.length - 1, 'Bluetooth');
  return t;
}

export const SETTINGS_TABLE = SETTINGS;

/** Tabellen, die für diese Einstellungen gelesen und geschrieben werden. */
export function settingsTables(s: RadioSettings): number[] {
  const b = s.broadcast;
  return [SETTINGS, ...(b.enabled && b.fm.length ? [FM_TABLE] : []), ...(b.enabled && b.am.length ? [AM_TABLE] : [])];
}

/** Alle betroffenen Tabellen neu berechnen (Eingabe: vollständig gelesene Tabellen aus `settingsTables`). */
export function applyAllSettings(old: Map<number, Uint8Array>, s: RadioSettings): Map<number, Uint8Array> {
  const out = new Map<number, Uint8Array>();
  out.set(SETTINGS, applySettings(old.get(SETTINGS)!, s));
  if (old.has(FM_TABLE)) out.set(FM_TABLE, applyFm(old.get(FM_TABLE)!, s.broadcast.fm));
  if (old.has(AM_TABLE)) out.set(AM_TABLE, applyAm(old.get(AM_TABLE)!, s.broadcast.am));
  return out;
}
