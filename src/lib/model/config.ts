// Geräteunabhängige Konfiguration. Der Assistent erzeugt sie, ein Gerätemodul
// (zunächst AT-D890UV) übersetzt sie später in Codeplug-Bytes.

export type Mode = 'fm' | 'am' | 'dmr' | 'nxdn' | 'dstar';
export type Power = 'low' | 'mid' | 'high' | 'turbo';

export interface Tone { kind: 'ctcss'; hz: number }
export interface Dcs { kind: 'dcs'; code: number; inverted?: boolean }
export type Squelch = Tone | Dcs | null;

export interface Channel {
  id: string;
  /** Fester Kanalplatz am Gerät (1–4000, Kurzwahl); ohne Angabe der Reihe nach */
  number?: number;
  name: string;
  mode: Mode;
  rxMHz: number;
  txMHz: number | null; // null = nur Empfang
  bandwidthKHz: 12.5 | 25;
  power: Power;
  txTone?: Squelch;
  rxTone?: Squelch;
  dmr?: { colorCode: number; timeslot: 1 | 2; talkgroup: number };
  /** D-STAR repeater: RPT1 = repeater call with module (e.g. "OE2XZR C"), RPT2 = gateway ("OE2XZR G") */
  dstar?: { rpt1: string; rpt2: string };
  /** Herkunft, z. B. Repeater-Rufzeichen und Datenquelle (für Lizenzhinweise). */
  source?: { callsign?: string; provider?: string; license?: string; distanceKm?: number };
  scan: boolean;
  /** APRS-Kanal: hier senden (Report Type Analog) und empfangen (APRS RX). Alle anderen Kanäle ohne APRS. */
  aprs?: boolean;
  /** Bake auch senden, wenn dieser Kanal auf der Hauptseite steht (Report Type Analog, Menü „Upload Type“), ohne APRS RX. */
  aprsBeacon?: boolean;
  /** Kanal für den eigenen Hotspot (kommt nicht in die Roaming-Liste). */
  hotspot?: boolean;
}

export interface Zone {
  id: string;
  /** Fester Schlüssel für Auswahl und Reihenfolge im Assistenten: NUTS-Code, 'fm', 'dmr', 'simplex', 'pmr', 'aprs' */
  key?: string;
  name: string;
  channelIds: string[];
}

export interface TalkGroup {
  id: number;
  name: string;
  kind: 'group' | 'private';
}

/** Erlaubte Digipeater-Pfade. Weite Pfade (WIDE2-2, WIDE3-3 …) belasten das Netz und sind absichtlich nicht wählbar. */
export const APRS_PATHS = ['WIDE1-1', '', 'WIDE1-1,WIDE2-1'] as const;
export type AprsPath = (typeof APRS_PATHS)[number];

/**
 * Feste Position („FIX 1“–„FIX 8“). `ambiguity` macht sie ungenauer: 0 auf 0,01′ (≈ 20 m), 1 auf 0,1′ (≈ 200 m),
 * 2 auf 1′ (≈ 2 km), 3 auf 10′ (≈ 20 km).
 */
export interface AprsFix { name: string; lat: number; lon: number; ambiguity: 0 | 1 | 2 | 3 }

export interface AprsSettings {
  enabled: boolean;
  callsign: string;
  ssid: number;
  frequencyMHz: number;
  beaconIntervalS: number;
  symbol: string; // APRS-Symbol, z. B. "/[" (Wanderer)
  path: AprsPath;
  /** Bake: GPS-Position oder feste Position (Index in `fixes`). */
  beacon: 'gps' | number;
  fixes: AprsFix[];
  /** Upload Text: Kommentar der Bake (z. B. auf aprs.fi), nur ASCII */
  text?: string;
}

/** Länge des Bakentexts. Platz im Gerät: 0x60 Bytes UTF-16 (Runde 5); 40 Zeichen lassen Luft. */
export const APRS_TEXT_MAX = 40;

export interface RadioConfig {
  version: 1;
  createdAt: string;
  owner: { callsign: string; name?: string; dmrId?: number };
  region: string; // Länderkennung ISO 3166-1 alpha-3, z. B. "AUT"
  channels: Channel[];
  zones: Zone[];
  /** Sprechgruppen in der Reihenfolge, in der sie im Funkgerät stehen sollen. */
  talkgroups: TalkGroup[];
  /** Mit `replace` ersetzt die Liste die Sprechgruppen im Gerät; sonst werden fehlende ergänzt (ältere Konfigurationen). */
  talkgroupsReplace?: boolean;
  /** RX-Gruppenliste (Gruppen, die man auf DMR-Kanälen hört); alle DMR-Kanäle verweisen darauf. */
  rxGroup?: { name: string; talkgroups: number[] };
  aprs?: AprsSettings;
  /** DMR-Roaming: Roaming-Kanäle aus den DMR-Repeatern, automatisch wechseln, wenn der Repeater weg ist */
  roaming?: { enabled: boolean; auto?: boolean };
  /** GPS-Roaming: im Umkreis eines Punktes zur Zone wechseln (höchstens 32 Einträge) */
  gpsRoaming?: { entries: { zoneId: string; lat: number; lon: number; radiusKm: number }[]; on?: boolean };
  /** Hinweise für den Nutzer (z. B. Kanäle gekürzt, weil Grenze erreicht). */
  notes: string[];
}
