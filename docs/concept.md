# Anyway – concept

Browser app for programming the AnyTone AT-D890UV. Runs on any system with Firefox, Chrome, Edge or Chromium, with no
installation and no drivers. Goal: beginners reach a sensible basic configuration with a few questions; advanced
users can change everything in detail.

## Decisions (2026-11-20)

- **License:** open source code, no commercial use → PolyForm Noncommercial 1.0.0 (`LICENSE.md`).
  A donation request on the project page is compatible with this. Noncommercial data sources (e.g. ircDDB) are
  allowed.
- **Hosting:** public GitHub repository; app via GitHub Pages, data run via GitHub Actions – free for public
  repositories. No running costs.
- **Modes:** analog FM and DMR first; NXDN will be supported (the radio has FW 1.05 with NXDN), but at lower
  priority, as it is not widespread in Europe.
- **MCP:** version 0.2.5 (locally under `~/memory-channels-processor`, `uv tool`). Known bug: JSON with
  `--output-file` fails under pandas 3 (`index=True` with `orient="records"`); output via stdout works.
- **Languages:** German and English. Browser translation is disabled for the app (`translate="no"`), since machine
  translation would distort technical terms and radio menus.

## Principles

1. **Questions instead of tables.** The entry point is a wizard that asks about purpose, not memory slots.
2. **Nothing gets lost.** Before every write, the radio is fully backed up. Whatever the app does not know stays
   unchanged.
3. **Explain what happens.** Before writing, an overview: "42 channels, 6 zones, APRS on".
4. **Legally sound defaults.** PMR446, airband and marine radio receive only. Transmit only in the amateur bands of
   the selected region.
5. **Device-independent core.** The wizard produces an abstract configuration; only a device module translates it
   into bytes. Further radios can be added later.

## The wizard

| Step | Questions | Result |
| --- | --- | --- |
| 0. Start | connect the radio or plan without it | backup of the radio (mandatory before writing) |
| 1. About you | call sign, licence class (e.g. DE: N/E/A), DMR ID (if any) | name on the display, APRS call sign, DMR radio ID |
| 2. Where | country/region; location by locator, postcode or browser GPS | band plan, repeater sources, offsets |
| 3. Modes | analog FM · DMR (BrandMeister / DMR+ / own hotspot) · possibly NXDN | which repeaters and contacts are needed |
| 4. Extras | APRS · GPS · Bluetooth · simplex channels (IARU) · PMR446 (RX) · airband (RX) · SOTA/hiking · emergency communication | additional zones and settings |
| 5. Repeaters | radius (e.g. 50 km) or route (GPX) or regions; preview on map and list | channel list, checked against the radio's limits |
| 6. Zones | suggestion: "Local", "Simplex", "DMR", "APRS", "PMR (RX)", … rename/move | zones and scan lists |
| 7. Review & write | summary, differences to the radio | write, then verification read |

Ready-made **profiles** as a shortcut: "Beginner class N", "DMR start with hotspot", "Hiking/SOTA", "Holiday".
Can be called up again at any time, e.g. "add repeaters for my holiday route".

## Repeater data (Memory Channels Processor)

MCP (Apache-2.0, Python/pandas) reads repeater lists (DARC, ÖVSV, USKA, RTR, HA2TO, SOTA, PMR, IARU simplex …)
into a uniform format: call sign, frequencies, CTCSS/DCS, DMR + colour code, location, locator …

MCP cannot be used directly in the browser: the sources do not allow requests from other websites (CORS), and
Python + pandas in the browser (Pyodide) would be heavy (> 30 MB).

**Approach:**
- **Data service:** a scheduled CI run (daily, GitHub Actions) runs MCP and publishes a compact JSON file per
  country as static files, with source and license per entry.
- **In the browser:** filtering by distance/route, naming (e.g. "DB0XYZ" or "place"), offset, limits – this logic
  is small and implemented in TypeScript.
- **Offline:** the most recently loaded data stays stored in the browser.
- **Respect licenses:** sources requiring attribution are credited in the app; noncommercial sources (e.g. ircDDB)
  only as long as Anyway itself stays noncommercial.
- MCP provides no DMR talk groups and no NXDN; separate lists are added for these (BrandMeister/DMR+ talk groups,
  RadioID contact database).

## Architecture

```
Wizard / editor (UI)
        │  abstract configuration (channels, zones, contacts, features)
        ▼
Device module AT-D890UV  ── memory layout (from reverse engineering)
        │  codeplug bytes
        ▼
Connection (Web Serial)  ── PROGRAM / R / W / END
```

- Technology: TypeScript, Svelte, Vite; static site/PWA, no server needed (except the data service).
- The wizard and the data service could be built **in parallel with the reverse engineering**, since they only
  produce the abstract configuration.

## Order

1. Captures → memory layout of channels, zones, basic settings
2. Web Serial connection: read and back up the radio
3. Wizard with data service (MCP), first analog FM + DMR for DE/AT/CH
4. Writing to the radio (only after tests with backup and verification read)
5. Detail editor for advanced users, APRS, GPS, further regions
6. Firmware update
