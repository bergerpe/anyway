// Allgemeine Einstellungen („Optional Setting“) des AT-D890UV ab 0x03500000.
// Nur Felder, die in den Änderungsrunden 3 und 4 eindeutig zugeordnet wurden (docs/memory-map.md).

import type { MemoryImage } from './backup';
import { utf16 } from './codeplug';

export const SETTINGS = 0x03500000;

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
/** Frequenz als u32 LE in 10 Hz → MHz */
const mhz = (b: Uint8Array, o: number) => u32(b, o) / 1e5;

/** Einzelbyte-Felder: Name wie in der CSV-Spalte der Original-Software → Offset */
export const SETTING_BYTES = {
  Beep: 0x00,
  DSP: 0x01,
  KeyLock: 0x02,
  AutoPowerOff: 0x03,
  TOT: 0x04,
  Language: 0x05,
  StartDspSet: 0x06,
  Password: 0x07,
  Step: 0x08,
  SQL1: 0x09,
  SQL2: 0x0a,
  PowerSave: 0x0b,
  VOX: 0x0c,
  VOX_Delay: 0x0d,
  ScanType: 0x0e,
  MicLevel: 0x0f,
  STE_Type: 0x17,
  STE_Freq: 0x18,
  GroupTalkHold: 0x19,
  PersonTalkHold: 0x1a,
  Preamble: 0x1c,
  FM_VFO: 0x1e,
  FM_En: 0x21,
  Record_En: 0x22,
  Lightness: 0x26,
  AutoBKLightTime: 0x27,
  MsgRing: 0x29,
  FmMon: 0x2b,
  MainState: 0x2c,
  SubMode: 0x2d,
  TBST: 0x2e,
  CallRing: 0x2f,
  TmZone: 0x30,
  TalkTips: 0x31,
  OverVoice: 0x32,
  VoxHeadset: 0x33,
  SqOnVoice: 0x36,
  IdleWait: 0x37,
  MissCallFilter: 0x38,
  Boot_Sound: 0x39,
  TalkOverPoint: 0x3a,
  MaxVol: 0x3b,
  DigiStunKillEn: 0x3c,
  RemoteMoniEn: 0x3e,
  GpsReplyEn: 0x3f,
  PfLongTime: 0x46,
  VolNoteEn: 0x47,
  AutoRepeater: 0x48,
  DigiMoni: 0x49,
  LastCallDis: 0x4d,
  AnaHoldTime: 0x50,
  EarMaxVol: 0x52,
  CurTalkPathHold: 0x6e,
  RecordDelay: 0xae,
  CallModeDisKind: 0xaf,
  ChanNumDisKind: 0xb8,
  MenuDisWorkContact: 0xb9,
  WanderPerod: 0xba,
  AutoRepeaterB: 0xd4,
  BookOwnId: 0xd5,
  StartChUse: 0xd6,
  BsModeCheck: 0xdc,
  TimeBsCheck: 0xdd,
  BsCheckTimes: 0xde,
  FixRomanStartOp: 0xdf,
  TxDimWait: 0xe0,
  DiviDisEn: 0xe1,
  ChanNameColour: 0xe3,
  OutRepNote: 0xe4,
  RxDimWait: 0xe5,
  TimeRoamOn: 0xe6,
  FixTimeMute: 0xe8,
  OutNoteTimes: 0xe9,
  StartResetEn: 0xea,
  BhtHoldTime: 0xeb,
  WxAlarmSign: 0xef,
  BhtPttHold: 0xf0,
  GpsMode: 0x105,
  SteTime: 0x106,
  DialGroupHold: 0x107,
  DialPrivateHold: 0x108,
  ChanNameColourB: 0x109,
  DigiEmgKind: 0x10a,
  TotPreEn: 0x10b,
  TxAgcCon: 0x10c,
  ZoneNameColourA: 0x10d,
  ZoneNameColourB: 0x10e,
  ChanDisCtr: 0x110,
  AnaSqOnVoice: 0x111,
  DateDisFormat: 0x112,
  AnaMic: 0x113,
  RepMode: 0x144,
  RepCcLimit: 0x145,
  RepSlotPathA: 0x146,
  Drc: 0x147,
  RxNr: 0x148,
  TxNr: 0x149,
  NightMode: 0x14d,
  SateLocalKind: 0x14e,
  SateTxPower: 0x14f,
  SateAnaSql: 0x150,
  SateAosLimit: 0x151,
  NxdnMic: 0x153,
  ResetDigiProtocal: 0x154,
  VolType: 0x155,
  MinVolData: 0x156,
} as const;

export type SettingName = keyof typeof SETTING_BYTES | keyof typeof SETTING_BYTES_MINUS_ONE;

/** Felder, deren CSV-Wert um 1 höher ist als das gespeicherte Byte (Auto Repeater: 0 = aus …) */
export const SETTING_BYTES_MINUS_ONE = {
  UhfAutoRep: 0x68,
  VhfAutoRep: 0x69,
  UhfAutoRep2: 0xf1,
  VhfAutoRep2: 0xf2,
} as const;

/** Hinweiston: bis zu fünf Paare aus Frequenz (Hz) und Dauer (ms) */
export type AlertTone = { hz: number; ms: number }[];
const TONE_OFFSETS = [0x72, 0x86, 0x9a, 0x116, 0x12a]; // je 5 × u16 Hz, dann 5 × u16 in 10 ms

export interface D890Settings {
  raw: Record<SettingName, number>;
  powerOnText: [string, string];
  password: string;
  alertTones: AlertTone[];
  vfoScan: { uhf: [number, number]; vhf: [number, number] }; // MHz
  autoRepeater1: { vhf: [number, number]; uhf: [number, number] };
  autoRepeater2: { vhf: [number, number]; uhf: [number, number] };
}

export function decodeSettings(mem: MemoryImage): D890Settings | null {
  const b = mem.read(SETTINGS, 0x160);
  const text = mem.read(SETTINGS + 0x900, 0x60);
  if (!b || !text) return null;
  const raw = Object.fromEntries([
    ...Object.entries(SETTING_BYTES).map(([k, o]) => [k, b[o]]),
    ...Object.entries(SETTING_BYTES_MINUS_ONE).map(([k, o]) => [k, b[o] + 1]),
  ]) as Record<SettingName, number>;
  const tone = (o: number): AlertTone =>
    Array.from({ length: 5 }, (_, i) => ({ hz: u16(b, o + i * 2), ms: u16(b, o + 10 + i * 2) * 10 })).filter((t) => t.hz);
  let password = '';
  for (const c of text.subarray(0x40, 0x48)) {
    if (!c || c === 0xff) break;
    password += String.fromCharCode(c);
  }
  return {
    raw,
    powerOnText: [utf16(text.subarray(0, 0x20)), utf16(text.subarray(0x20, 0x40))],
    password,
    alertTones: TONE_OFFSETS.map(tone),
    vfoScan: { uhf: [mhz(b, 0x58), mhz(b, 0x5c)], vhf: [mhz(b, 0x60), mhz(b, 0x64)] },
    autoRepeater1: { vhf: [mhz(b, 0xc4), mhz(b, 0xc8)], uhf: [mhz(b, 0xcc), mhz(b, 0xd0)] },
    autoRepeater2: { vhf: [mhz(b, 0xf4), mhz(b, 0xf8)], uhf: [mhz(b, 0xfc), mhz(b, 0x100)] },
  };
}
