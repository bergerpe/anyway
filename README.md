# Anyway

Sets up handheld radios for amateur radio in the browser: Linux, macOS, Windows, with no installation and no drivers.
A wizard guides you in a few steps to a complete configuration – repeaters nearby or per region, simplex, APRS, PMR446
for listening.

| Radio | Result |
| --- | --- |
| **AnyTone AT-D890UV** | written directly via USB cable, plus settings, contacts, satellites, boot image and backup |
| **Icom ID-52 PLUS, ID-50** | files for the microSD card (memory channels, repeater list) |
| **Analogue radios** (Radtel, Baofeng, …) | CSV file for CHIRP, Ferrite or Spark Studio |

> **Status: alpha (0.1.0-alpha.1).** Reading and writing work and have been tested on the radio. Before every write,
> Anyway saves the previous state as an undo file. Please report bugs.

The user interface is available in German and English (following the browser language, switchable in the app;
browser translation is disabled to keep radio terms accurate). A guide is available at
[www.oe2pdr.org](https://www.oe2pdr.org/en/projects/anyway/). The app itself runs at
[anyway.oe2pdr.org](https://anyway.oe2pdr.org).

## Features

Unless noted otherwise, the following applies to the AT-D890UV.

- **Channels & zones (wizard):** call sign → country and location → modes (FM, DMR) → extras → repeaters →
  talk groups → zones → result. Zones by radius or **per region** (state or NUTS 2 region, neighbouring regions with
  a click on the map); zones can be removed and reordered.
- **Fixed channel numbers:** every channel keeps the same number and can be selected directly on the keypad (see
  below).
- **APRS:** own call sign and SSID, path WIDE1-1 (wide paths are deliberately not offered), beacon from GPS or up to
  8 fixed positions with selectable ambiguity, place search (OpenStreetMap). Side B stays on the APRS channel, you
  talk on side A.
- **DMR:** talk groups suited to the country (BrandMeister and DMR+), one channel each for TS1 and TS2 per repeater,
  receive group list, own DMR ID, DMR roaming from nearby repeaters.
- **Hotspot:** simplex or duplex on 70 cm, frequencies from the band plan or entered manually.
- **GPS roaming:** on the move, the radio switches to the zone of the current region by itself. Anyway arranges the
  32 areas so that the right zone applies almost everywhere in your own country (the radio takes the first matching
  entry).
- **Settings:** only what matters in amateur radio – display (colour sets, preview as on the screen), operation,
  tones, keys, GPS and time zone, Bluetooth incl. KISS TNC for APRS apps, power saving; optionally FM broadcast radio
  and airband. Functions meant only for commercial radio (remote kill etc.) are switched off.
- **Contacts:** DMR call signs from the `user.csv` file of radioid.net, selected by country (you download the file
  yourself; it stays in the browser).
- **Satellites:** current orbital data (CelesTrak) and frequencies of the FM satellites for pass prediction.
- **Boot image:** your own picture at power-on.
- **Backup:** read the whole memory, save it as a file and view it without the radio.
- **Repeater lists:** updated daily. If a source fails, the last good list stays in use and the wizard shows its date.
- **Offline:** after the first visit, the app including repeater lists works without internet (service worker).

## Channel numbers

| Number | Content |
| --- | --- |
| 0001 | APRS |
| 0002–0003 | own DMR hotspot: duplex 0002 TS1 (country, DACH, Europe, worldwide) and 0003 TS2 (local, e.g. 2322); simplex only 0002 |
| 0004–0016 | free (DMR simplex) |
| 0017–0047 | 2 m simplex, number = V channel (0040 = V40/S20, 145.500 MHz) |
| 0050–0079 | 70 cm simplex, 50 + SU channel (0070 = SU20, 433.500 MHz) |
| 0081–0096 | PMR446 channels 1–16 (80 + channel) – amateur radio comes first |
| 0100–3999 | repeaters: one block of 100 numbers per region, +00…+59 FM, +60…+99 DMR (TS1 and TS2 of each repeater side by side) |

In your own country, the regions use blocks 1–9 (Austria by call sign district: OE1 Vienna = 0100, OE2 Salzburg =
0200 … OE9 Vorarlberg = 0900), the 30 nearest regions of neighbouring countries start at 1000. The register
[`data/channel-slots.json`](data/channel-slots.json) records assigned numbers; new repeaters get free numbers,
removed ones leave a gap.

## Usage

A browser with Web Serial: Firefox, Chrome, Edge or Chromium (tested with Firefox and Chromium on Linux; Safari
does not support Web Serial). Connect the radio with the USB cable, switch it on, click "Connect with
cable" at the top right and select *STM32 Virtual ComPort* in the dialog. After writing,
the radio restarts; connect again and Anyway checks that everything arrived.

Linux: the radio appears as `/dev/ttyACM0` (USB `0483:5740`); your user needs the group `uucp` (Arch) or `dialout`
(Debian/Ubuntu).

## Development

Requirements: Node.js 22+, Python 3.11+ and, for the data run, the
[Memory Channels Processor](https://gitlab.com/oe3lrt/memory-channels-processor) in your `PATH`.

```sh
npm install
npm run data      # fetch repeater lists, assign regions, allocate channel numbers → public/data
npm run dev       # http://localhost:5173 – open in Firefox, Chrome, Edge or Chromium
npm test          # unit tests (Vitest)
npm run check     # type check
npm run build     # finished app in dist/
```

On first run, `npm run data` downloads the NUTS boundaries from Eurostat GISCO into `.cache/`. If the run changes
`data/channel-slots.json`, commit the file – otherwise the numbers of new repeaters will move.

Command line tools (`tools/`):

| File | Purpose |
| --- | --- |
| `build_data.py` | data run: repeater lists via the Memory Channels Processor |
| `assign_regions.py` | assign repeaters to their NUTS region, region list, map, GPS roaming grid |
| `channel_slots.py` | fixed channel numbers and number register |
| `talkgroups.py` | DMR talk group catalogue (BrandMeister API, DMR+ IPSC2 of the ÖVSV) |
| `anytone.py` | query the radio, read memory, full backup |
| `anytone_write.py` | careful writing (only with `--ja`, always with an undo file) – for experiments |
| `d890_decode.py`, `backup_diff.py`, `dump_to_backup.py` | decode and compare memory dumps |
| `config_to_cps_csv.py` | configuration as CSV for the original software |

## Structure

| Path | Content |
| --- | --- |
| `src/App.svelte` | frame: menu, connection, pages |
| `src/lib/ui/` | pages and UI components (Svelte) |
| `src/lib/i18n.svelte.ts` | German and English: texts as pairs `tr('Deutsch', 'English')` next to the code |
| `src/lib/planner.ts` | wizard → configuration: repeater selection, channels, zones, APRS, GPS roaming, hotspot |
| `src/lib/talkgroups.ts` | DMR talk groups: catalogue, suggestion per country, hotspot frequencies |
| `src/lib/channelplan.ts` | fixed channel numbers |
| `src/lib/gpsroaming.ts` | planning of the GPS roaming list |
| `src/lib/model/` | device-independent configuration, countries and band plans |
| `src/lib/radio/` | cable protocol and Web Serial connection |
| `src/lib/d890/` | everything device-specific: memory layout read and write, settings, APRS, contacts, satellites |
| `src/lib/data/` | loading repeater lists and regions |
| `docs/` | protocol and memory layout of the D890UV |

Code comments are in English, the documents in `docs/` mostly in German.

## Data and licenses

- Repeater lists: ÖVSV, DARC, USKA and others, prepared with the Memory Channels Processor by OE3LRT (licenses of
  the sources in the app under "Data sources").
- Talk groups: BrandMeister and DMR+ IPSC2 of the ÖVSV.
- Region boundaries: © EuroGeographics (Eurostat GISCO, NUTS 2024).
- Place search: © OpenStreetMap contributors (Nominatim, only on request).
- Orbital data: CelesTrak.
- Contacts: Callsign data from [RadioID.net](https://radioid.net) – the file is not included.

## License

[PolyForm Noncommercial 1.0.0](LICENSE.md): free for any noncommercial use – personal use, amateur radio clubs,
schools, non-profit organisations. © 2026 Peter Berger, OE2PDR.

- **Forks and modified versions** are welcome for noncommercial purposes. Whoever passes on the software or parts of
  it must include the licence and the `Required Notice:` lines from [LICENSE.md](LICENSE.md), which name the
  original project and its source.
- **Commercial use** (e.g. by radio manufacturers or dealers, in products or paid services) needs a separate
  licence. Please get in touch: peter@oe2pdr.org.

## Contributing

Bug reports and suggestions are very welcome. By submitting a pull request, you agree that your contribution is
licensed under the terms of this project and that the copyright holder may also license it under other terms,
including commercial licences.
