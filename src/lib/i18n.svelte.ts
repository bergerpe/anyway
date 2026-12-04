// Two languages, German and English. Texts stay next to the code as pairs: tr('Deutsch', 'English').
// The language follows the browser (German if it prefers German, otherwise English), can be switched in the app and
// is remembered. Outside the browser (tests, tools) it is German, so messages there stay stable.
export type Lang = 'de' | 'en';

const KEY = 'anyway.lang';

function initial(): Lang {
  if (typeof window === 'undefined') return 'de';
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'de' || saved === 'en') return saved;
  } catch { /* storage blocked */ }
  const preferred = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const l of preferred) {
    if (/^de\b/i.test(l)) return 'de';
    if (/^en\b/i.test(l)) return 'en';
  }
  return 'en';
}

export const i18n = $state({ lang: initial() as Lang });

export function setLang(lang: Lang) {
  i18n.lang = lang;
  try { localStorage.setItem(KEY, lang); } catch { /* only for this session */ }
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

/** Text in the current language. Reactive in components: re-renders when the language changes. */
export const tr = (de: string, en: string) => (i18n.lang === 'en' ? en : de);

/** Number formatting for the current language (decimal comma in German). */
export const num = (n: number, digits?: number) =>
  n.toLocaleString(i18n.lang === 'en' ? 'en-GB' : 'de-AT', digits == null ? undefined : { minimumFractionDigits: digits, maximumFractionDigits: digits });

// Fixed option labels from data lists (settings, colours, key functions …) stay German in the data and are
// translated for display with opt(). Labels not listed here (numbers, units, names like "VOX") stay as they are.
const OPTIONS_EN: Record<string, string> = {
  // colours
  Orange: 'Orange', Rot: 'Red', Gelb: 'Yellow', Grün: 'Green', Türkis: 'Cyan', Blau: 'Blue', Weiß: 'White', Schwarz: 'Black',
  // colour sets
  Klar: 'Clear', 'Kanal weiß, Zone gelb – gut lesbar': 'Channel white, zone yellow – easy to read',
  'A/B getrennt': 'A/B separate', 'Seite B türkis/blau, z. B. für APRS auf B': 'Side B cyan/blue, e.g. for APRS on B',
  Nacht: 'Night', 'Orange und Rot, gedimmt – blendet nicht': 'Orange and red, dimmed – no glare',
  Werkseinstellung: 'Factory setting', 'alles gelb, Rufzeichen rot': 'all yellow, call sign red',
  // general
  aus: 'off', 'immer an': 'always on', alle: 'all', Auto: 'Auto',
  Rufzeichen: 'call sign', 'Rufzeichen und ID': 'call sign and ID', 'DMR-ID': 'DMR ID',
  'Talker Alias aus': 'talker alias off', 'nach Rufzeichen': 'by call sign', 'nach Name': 'by name',
  'Digital und Analog': 'digital and analog', Digital: 'digital', Analog: 'analog',
  'Typ 1': 'type 1', 'Typ 2': 'type 2', 'Typ 3': 'type 3',
  'ein Zeitschlitz': 'one time slot', 'beide Zeitschlitze': 'both time slots',
  Standardbild: 'default picture', Text: 'text', 'eigenes Bild': 'own picture',
  'an (Headset)': 'on (headset)', 'KISS-TNC (APRS-App)': 'KISS TNC (APRS app)',
  // key functions
  Akkuspannung: 'Battery voltage', Sendeleistung: 'Transmit power', 'VFO/Kanal': 'VFO/channel', Suchlauf: 'Scan',
  'VFO-Suchlauf': 'VFO scan', Wählen: 'Dial', 'GPS-Info': 'GPS info', 'GPS ein/aus': 'GPS on/off',
  'GPS-Roaming ein/aus': 'GPS roaming on/off', 'Monitor (Rauschsperre auf)': 'Monitor (open squelch)',
  'Rauschsperre einstellen': 'Set squelch', 'Hauptseite A/B': 'Main side A/B', 'Seite B ein/aus': 'Side B on/off',
  Zeitschlitz: 'Time slot', 'Zone wählen': 'Select zone', 'Rückruf (Last Call)': 'Call back (last call)',
  Kanaltyp: 'Channel type', 'UKW-Radio/Flugfunk': 'FM radio/airband', 'APRS senden': 'Send APRS', 'APRS-Info': 'APRS info',
  'Rauschunterdrückung RX': 'Noise reduction RX', 'Rauschunterdrückung TX': 'Noise reduction TX',
  // key positions
  'seitlich oben': 'side, top', 'seitlich unten': 'side, bottom', 'orange, oben': 'orange, top',
  'unter dem Display links': 'below the display, left', 'unter dem Display rechts': 'below the display, right',
  // countries in the wizard
  Österreich: 'Austria', Deutschland: 'Germany', 'Schweiz / Liechtenstein': 'Switzerland / Liechtenstein',
  Slowenien: 'Slovenia', Kroatien: 'Croatia', Slowakei: 'Slovakia', Ungarn: 'Hungary',
  // DMR ID regions (radioid.net)
  Europa: 'Europe', 'Nordamerika und Karibik': 'North America and Caribbean', 'Asien und Naher Osten': 'Asia and Middle East',
  'Ozeanien und Südostasien': 'Oceania and Southeast Asia', Afrika: 'Africa', Südamerika: 'South America',
  // time zones
  ' (Westeuropa Winter, GB)': ' (Western Europe winter, GB)', ' (Mitteleuropa Winter)': ' (Central Europe winter)',
  ' (Mitteleuropa Sommer)': ' (Central Europe summer)', ' (Osteuropa Sommer)': ' (Eastern Europe summer)',
};

/** Display label for a fixed option from the data lists. */
export function opt(label: string): string {
  if (i18n.lang !== 'en') return label;
  const direct = OPTIONS_EN[label];
  if (direct) return direct;
  const tz = /^(UTC[^ ]*)( \(.*\))$/.exec(label); // "UTC+01:00 (Mitteleuropa Winter)"
  if (tz && OPTIONS_EN[tz[2]]) return tz[1] + OPTIONS_EN[tz[2]];
  return label.replace(/^(\d+),(\d+)/, '$1.$2'); // decimal comma in numbers like "2,5" or "55,2 Hz"
}
