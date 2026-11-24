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

export interface RadioSettings { display: DisplaySettings }

export const defaultSettings = (): RadioSettings => ({
  display: {
    colors: 'clear', brightness: 3, backlight: 7, txBacklightS: 5, rxBacklightS: 5, nightMode: false,
    subChannel: true, showFrequency: false, showTime: true, lastCaller: 2, callDisplay: 1,
    dmrInfo: { type: true, slot: true, colorCode: true },
  },
});

// Offsets in der Einstellungs-Tabelle (docs/memory-map.md, Runden 3/4/17)
const O = {
  showFrequency: 0x01, brightness: 0x26, backlight: 0x27, subChannel: 0x2d, lastCaller: 0x4d, showTime: 0x51,
  callDisplay: 0xaf, standbyColor: 0xc0, txBacklight: 0xe0, rxBacklight: 0xe5, channelColorA: 0xe3,
  channelColorB: 0x109, zoneColorA: 0x10d, zoneColorB: 0x10e, dmrInfo: 0x110, nightMode: 0x14d,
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
  return t;
}

export const SETTINGS_TABLE = SETTINGS;
