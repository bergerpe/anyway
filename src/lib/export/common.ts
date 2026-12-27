// Shared helpers for the file exports (Icom SD card, Spark Studio).

import type { Channel, RadioConfig } from '../model/config';

export interface ExportFile { name: string; mime: string; content: string }

export interface ExportResult {
  files: ExportFile[];
  /** Groups as they end up in the radio (number as shown on the radio, name) – for the import instructions */
  groups: { number: number; name: string; channels: number }[];
  /** Channels written to the file(s) */
  channels: number;
  notes: string[];
}

/** Plain ASCII for radios without umlauts: ä → ae, é → e, other characters dropped. */
export function ascii(text: string, max: number): string {
  return text
    .replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/\s+/g, ' ').trim()
    .slice(0, max).trim();
}

/** Names unique after shortening: "Name", "Name 2", … */
export function uniqueAscii(name: string, max: number, used: Set<string>): string {
  const base = ascii(name, max) || '-';
  let out = base;
  for (let i = 2; used.has(out); i++) out = ascii(name, max - String(i).length - 1) + ' ' + i;
  used.add(out);
  return out;
}

/** DCS code as the three octal digits printed on radios ("023") */
export const dcsLabel = (code: number) => String(code).padStart(3, '0');

/**
 * Channels grouped by zone, limited to the radio's groups, channels per group and channels in total.
 * Channels the radio cannot use (`keep` false) are left out. Returns the groups and notes about what did not fit.
 */
export function fitGroups(config: RadioConfig, limits: { groups: number; perGroup: number; total: number }, keep: (c: Channel) => boolean,
  tr: (de: string, en: string) => string): { groups: { name: string; channels: Channel[] }[]; notes: string[] } {
  const byId = new Map(config.channels.map((c) => [c.id, c]));
  const groups: { name: string; channels: Channel[] }[] = [];
  const notes: string[] = [];
  let total = 0, skipped = 0, overflow = 0;
  const seen = new Set<string>();
  for (const z of config.zones) {
    const list = z.channelIds.map((id) => byId.get(id)).filter((c): c is Channel => !!c && !seen.has(c.id));
    list.forEach((c) => seen.add(c.id));
    const usable = list.filter(keep);
    skipped += list.length - usable.length;
    if (!usable.length) continue;
    for (let i = 0; i < usable.length; i += limits.perGroup) {
      if (groups.length >= limits.groups) { overflow += Math.min(limits.perGroup, usable.length - i); continue; }
      const part = usable.slice(i, i + limits.perGroup).slice(0, Math.max(0, limits.total - total));
      overflow += Math.min(limits.perGroup, usable.length - i) - part.length;
      if (!part.length) continue;
      total += part.length;
      groups.push({ name: i ? `${z.name} ${i / limits.perGroup + 1}` : z.name, channels: part });
    }
  }
  if (skipped) notes.push(tr(`${skipped} Kanäle in einer Betriebsart, die das Gerät nicht kann, weggelassen.`, `${skipped} channels in a mode the radio does not support were left out.`));
  if (overflow) notes.push(tr(`${overflow} Kanäle passen nicht ins Gerät (höchstens ${limits.total} Kanäle in ${limits.groups} Gruppen) und fehlen – bitte Umkreis oder Zonen verkleinern.`,
    `${overflow} channels do not fit into the radio (at most ${limits.total} channels in ${limits.groups} groups) and are missing – please reduce the radius or the zones.`));
  return { groups, notes };
}
