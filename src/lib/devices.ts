// Device profiles: what each radio can do and how the configuration gets into it.
// The wizard asks only what the chosen radio supports; the planner builds a device-neutral
// configuration (model/config.ts), and the device module turns it into bytes or files.

export type DeviceId = 'd890' | 'id52plus' | 'id50' | 'chirp';

export interface DeviceProfile {
  id: DeviceId;
  maker: string;
  name: string;
  /** Operating modes the radio can transmit in */
  modes: { fm: boolean; dmr: boolean; dstar: boolean };
  /** How the configuration gets into the radio: directly over USB, or as files the user imports */
  transfer: 'usb' | 'sd-card' | 'chirp';
  /** Memory channels in total */
  channels: number;
  /** Groups (zones, banks) and channels per group */
  groups: number;
  channelsPerGroup: number;
  /** Characters of a channel name and a group name */
  nameLength: number;
  groupNameLength: number;
  /** Features the wizard offers beyond plain channels */
  features: { aprs: boolean; pmr: boolean; hotspot: boolean; gpsRoaming: boolean };
  /** Separate repeater list with positions (Icom DR mode, "Near Repeater"): entries and groups */
  repeaterList?: { entries: number; groups: number; nameLength: number; subNameLength: number };
  /** Folder of the radio on the microSD card */
  sdFolder?: string;
  /** Values not yet confirmed on the radio (shown as a hint, removed once tested) */
  unconfirmed?: string[];
}

export const DEVICES: Record<DeviceId, DeviceProfile> = {
  d890: {
    id: 'd890', maker: 'AnyTone', name: 'AT-D890UV',
    modes: { fm: true, dmr: true, dstar: false }, transfer: 'usb',
    channels: 4000, groups: 250, channelsPerGroup: 250, nameLength: 16, groupNameLength: 16,
    features: { aprs: true, pmr: true, hotspot: true, gpsRoaming: true },
  },
  // ID-52 PLUS and ID-50 share the CSV format (CS-52PLUS / CS-50, advanced manuals section 2 and 9):
  // memory channels in groups 00–99 with channel numbers 00–99 each; ID-52 PLUS 1000, ID-50 500 channels.
  id52plus: {
    id: 'id52plus', maker: 'Icom', name: 'ID-52 PLUS',
    modes: { fm: true, dmr: false, dstar: true }, transfer: 'sd-card',
    channels: 1000, groups: 100, channelsPerGroup: 100, nameLength: 16, groupNameLength: 16,
    features: { aprs: false, pmr: false, hotspot: true, gpsRoaming: false },
    repeaterList: { entries: 2500, groups: 50, nameLength: 16, subNameLength: 8 }, sdFolder: 'ID-52',
    unconfirmed: ['dv-memory-import', 'repeater-list-import'],
  },
  id50: {
    id: 'id50', maker: 'Icom', name: 'ID-50',
    modes: { fm: true, dmr: false, dstar: true }, transfer: 'sd-card',
    channels: 500, groups: 100, channelsPerGroup: 100, nameLength: 16, groupNameLength: 16,
    features: { aprs: false, pmr: false, hotspot: true, gpsRoaming: false },
    repeaterList: { entries: 2500, groups: 50, nameLength: 16, subNameLength: 8 }, sdFolder: 'ID-50',
    unconfirmed: ['dv-memory-import', 'repeater-list-import', 'id50-export'],
  },
  // Any analogue radio via CHIRP CSV (docs/chirp-format.md): CHIRP itself, Ferrite Console, Spark Studio.
  // Limits fit the RT-950 PRO: 999 channels with SPARK, 256 per zone with Ferrite, 12 characters on the display.
  chirp: {
    id: 'chirp', maker: 'Radtel, Baofeng, …', name: 'CHIRP-CSV',
    modes: { fm: true, dmr: false, dstar: false }, transfer: 'chirp',
    channels: 999, groups: 512, channelsPerGroup: 256, nameLength: 12, groupNameLength: 16,
    features: { aprs: false, pmr: false, hotspot: false, gpsRoaming: false },
  },
};

export const DEVICE_IDS = Object.keys(DEVICES) as DeviceId[];

// 'rt950spark': saved answers from before the CHIRP export
export const deviceOf = (id: string | undefined): DeviceProfile => DEVICES[(id === 'rt950spark' ? 'chirp' : id) as DeviceId] ?? DEVICES.d890;
