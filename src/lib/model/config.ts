// Device-independent configuration. The wizard creates it, a device module
// (first the AT-D890UV) translates it into codeplug bytes.

export type Mode = 'fm' | 'am' | 'dmr' | 'nxdn' | 'dstar';
export type Power = 'low' | 'mid' | 'high' | 'turbo';

export interface Tone { kind: 'ctcss'; hz: number }
export interface Dcs { kind: 'dcs'; code: number; inverted?: boolean }
export type Squelch = Tone | Dcs | null;

export interface Channel {
  id: string;
  /** Fixed channel number on the radio (1–4000, direct dialling); without it, numbered in order */
  number?: number;
  name: string;
  mode: Mode;
  rxMHz: number;
  txMHz: number | null; // null = receive only
  bandwidthKHz: 12.5 | 25;
  power: Power;
  txTone?: Squelch;
  rxTone?: Squelch;
  dmr?: { colorCode: number; timeslot: 1 | 2; talkgroup: number };
  /** D-STAR repeater: RPT1 = repeater call with module (e.g. "OE2XZR C"), RPT2 = gateway ("OE2XZR G") */
  dstar?: { rpt1: string; rpt2: string };
  /** Origin, e.g. repeater call sign and data source (for licence notes). */
  source?: { callsign?: string; provider?: string; license?: string; distanceKm?: number };
  scan: boolean;
  /** APRS channel: transmit (Report Type Analog) and receive (APRS RX) here. All other channels without APRS. */
  aprs?: boolean;
  /** Also send the beacon while this channel is on the main side (Report Type Analog, menu "Upload Type"), without APRS RX. */
  aprsBeacon?: boolean;
  /** Channel for the own hotspot (not added to the roaming list). */
  hotspot?: boolean;
}

export interface Zone {
  id: string;
  /** Fixed key for selection and order in the wizard: NUTS code, 'fm', 'dmr', 'simplex', 'pmr', 'aprs' */
  key?: string;
  name: string;
  channelIds: string[];
}

export interface TalkGroup {
  id: number;
  name: string;
  kind: 'group' | 'private';
}

/** Allowed digipeater paths. Wide paths (WIDE2-2, WIDE3-3 …) load the network and are deliberately not offered. */
export const APRS_PATHS = ['WIDE1-1', '', 'WIDE1-1,WIDE2-1'] as const;
export type AprsPath = (typeof APRS_PATHS)[number];

/**
 * Fixed position ("FIX 1"–"FIX 8"). `ambiguity` makes it less precise: 0 to 0.01′ (≈ 20 m), 1 to 0.1′ (≈ 200 m),
 * 2 to 1′ (≈ 2 km), 3 to 10′ (≈ 20 km).
 */
export interface AprsFix { name: string; lat: number; lon: number; ambiguity: 0 | 1 | 2 | 3 }

export interface AprsSettings {
  enabled: boolean;
  callsign: string;
  ssid: number;
  frequencyMHz: number;
  beaconIntervalS: number;
  symbol: string; // APRS symbol, e.g. "/[" (hiker)
  path: AprsPath;
  /** Beacon: GPS position or fixed position (index into `fixes`). */
  beacon: 'gps' | number;
  fixes: AprsFix[];
  /** Upload Text: comment of the beacon (e.g. on aprs.fi), ASCII only */
  text?: string;
}

/** Length of the beacon text. Room in the radio: 0x60 bytes UTF-16 (round 5); 40 characters leave a margin. */
export const APRS_TEXT_MAX = 40;

export interface RadioConfig {
  version: 1;
  createdAt: string;
  owner: { callsign: string; name?: string; dmrId?: number };
  region: string; // Country code ISO 3166-1 alpha-3, e.g. "AUT"
  channels: Channel[];
  zones: Zone[];
  /** Talk groups in the order they should have in the radio. */
  talkgroups: TalkGroup[];
  /** With `replace` the list replaces the talk groups in the radio; otherwise missing ones are added (older configurations). */
  talkgroupsReplace?: boolean;
  /** RX group list (groups heard on DMR channels); all DMR channels refer to it. */
  rxGroup?: { name: string; talkgroups: number[] };
  aprs?: AprsSettings;
  /** DMR roaming: roaming channels from the DMR repeaters, switch automatically when the repeater is out of range */
  roaming?: { enabled: boolean; auto?: boolean };
  /** GPS roaming: switch to a zone within a radius around a point (at most 32 entries) */
  gpsRoaming?: { entries: { zoneId: string; lat: number; lon: number; radiusKm: number }[]; on?: boolean };
  /** Notes for the user (e.g. channels cut off because a limit was reached). */
  notes: string[];
}
