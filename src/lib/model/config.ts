// Geräteunabhängige Konfiguration. Der Assistent erzeugt sie, ein Gerätemodul
// (zunächst AT-D890UV) übersetzt sie später in Codeplug-Bytes.

export type Mode = 'fm' | 'am' | 'dmr' | 'nxdn';
export type Power = 'low' | 'mid' | 'high' | 'turbo';

export interface Tone { kind: 'ctcss'; hz: number }
export interface Dcs { kind: 'dcs'; code: number; inverted?: boolean }
export type Squelch = Tone | Dcs | null;

export interface Channel {
  id: string;
  name: string;
  mode: Mode;
  rxMHz: number;
  txMHz: number | null; // null = nur Empfang
  bandwidthKHz: 12.5 | 25;
  power: Power;
  txTone?: Squelch;
  rxTone?: Squelch;
  dmr?: { colorCode: number; timeslot: 1 | 2; talkgroup: number };
  /** Herkunft, z. B. Repeater-Rufzeichen und Datenquelle (für Lizenzhinweise). */
  source?: { callsign?: string; provider?: string; license?: string; distanceKm?: number };
  scan: boolean;
}

export interface Zone {
  id: string;
  name: string;
  channelIds: string[];
}

export interface TalkGroup {
  id: number;
  name: string;
  kind: 'group' | 'private';
}

export interface AprsSettings {
  enabled: boolean;
  callsign: string;
  ssid: number;
  frequencyMHz: number;
  beaconIntervalS: number;
  symbol: string; // APRS-Symbol, z. B. "/[" (Wanderer)
}

export interface RadioConfig {
  version: 1;
  createdAt: string;
  owner: { callsign: string; name?: string; dmrId?: number };
  region: string; // Länderkennung ISO 3166-1 alpha-3, z. B. "AUT"
  channels: Channel[];
  zones: Zone[];
  talkgroups: TalkGroup[];
  aprs?: AprsSettings;
  gps: boolean;
  bluetooth: boolean;
  /** Hinweise für den Nutzer (z. B. Kanäle gekürzt, weil Grenze erreicht). */
  notes: string[];
}
