# Anyway

Programmiersoftware für das **AnyTone AT-D890UV**, die im Browser läuft: Linux, macOS, Windows, ohne Installation und
ohne Treiber. Ein Assistent führt in wenigen Schritten zu einer fertigen Konfiguration für den Amateurfunk – Repeater
in der Nähe oder je Region, Simplex, APRS, PMR446 zum Mithören – und schreibt sie ins Funkgerät.

> **Status: Alpha (0.1.0-alpha.1).** Lesen und Schreiben funktionieren und sind am Gerät geprüft. Vor jedem Schreiben
> speichert Anyway den bisherigen Stand als Rückgängig-Datei. Bitte Fehler melden.

## Funktionen

- **Kanäle & Zonen (Assistent):** Rufzeichen → Land und Standort → Betriebsarten (FM, DMR) → Zusatzfunktionen →
  Repeater → Zonen → Ergebnis. Zonen nach Umkreis oder **je Region** (Bundesland bzw. NUTS-2-Region, Nachbarregionen
  per Klick auf der Karte); Zonen lassen sich ab- und umordnen.
- **Feste Kanalplätze:** Jeder Kanal hat dauerhaft dieselbe Nummer und ist am Gerät über den Ziffernblock direkt
  wählbar (siehe unten).
- **APRS:** eigenes Rufzeichen und SSID, Pfad WIDE1-1 (weite Pfade sind absichtlich nicht wählbar), Bake aus GPS oder
  bis zu 8 festen Positionen mit wählbarer Ungenauigkeit, Ortssuche (OpenStreetMap). Seite B bleibt auf dem
  APRS-Kanal, gesprochen wird auf A.
- **DMR:** Sprechgruppen, eigene DMR-ID, DMR-Roaming aus den Repeatern in der Nähe.
- **GPS-Roaming:** Das Gerät wechselt unterwegs selbst zur Zone der Region. Anyway ordnet die 32 Bereiche so an, dass
  im eigenen Land möglichst überall die richtige Zone gilt (das Gerät nimmt den ersten passenden Eintrag).
- **Einstellungen:** nur, was im Amateurfunk zählt – Anzeige (Farbpakete, Vorschau wie im Display), Funkbetrieb,
  Töne, Tasten, GPS und Zeitzone, Bluetooth inkl. KISS-TNC für APRS-Apps, Strom sparen; optional UKW-Radio und
  Flugfunk. Funktionen nur für den Betriebsfunk (Fernabschaltung u. a.) schaltet Anyway ab.
- **Kontakte:** DMR-Rufzeichen aus der Datei `user.csv` von radioid.net, nach Ländern gewählt (die Datei lädt man selbst;
  sie bleibt im Browser).
- **Satelliten:** aktuelle Bahndaten (CelesTrak) und Frequenzen der FM-Satelliten für die Überflugvorhersage.
- **Startbild:** eigenes Bild beim Einschalten.
- **Sicherung:** den ganzen Speicher lesen, als Datei speichern und ohne Funkgerät ansehen.
- **Offline:** Nach dem ersten Besuch läuft die App samt Repeaterlisten ohne Internet (Service Worker).

## Kanalplätze

| Nummer | Inhalt |
| --- | --- |
| 0001 | APRS |
| 0002–0003 | eigener DMR-Hotspot: Duplex 0002 TS1 (Land, DACH, Europa, Weltweit) und 0003 TS2 (lokal, z. B. 2322); Simplex nur 0002 |
| 0004–0016 | frei (DMR-Simplex) |
| 0017–0047 | 2 m Simplex, Nummer = V-Kanal (0040 = V40/S20, 145,500 MHz) |
| 0050–0079 | 70 cm Simplex, 50 + SU-Kanal (0070 = SU20, 433,500 MHz) |
| 0081–0096 | PMR446 Kanal 1–16 (80 + Kanal) – Amateurfunk steht vorne |
| 0100–3999 | Repeater: je Region ein Block zu 100 Plätzen, +00…+59 FM, +60…+99 DMR (je Repeater TS1 und TS2 nebeneinander) |

Im eigenen Land liegen die Regionen auf den Blöcken 1–9 (Österreich nach Rufzeichenbezirk: OE1 Wien = 0100,
OE2 Salzburg = 0200 … OE9 Vorarlberg = 0900), die 30 nächsten Regionen der Nachbarländer ab 1000. Das Register
[`data/channel-slots.json`](data/channel-slots.json) hält vergebene Plätze fest; neue Repeater bekommen freie Plätze,
weggefallene hinterlassen eine Lücke.

## Benutzen

Chrome, Edge oder Chromium (Web Serial). Funkgerät mit dem USB-Kabel anstecken, einschalten, oben rechts „Mit Kabel
verbinden“ und im Dialog *STM32 Virtual ComPort* wählen. Nach dem Schreiben startet das Gerät neu; danach erneut
verbinden, Anyway prüft dann, ob alles angekommen ist.

Linux: Das Gerät erscheint als `/dev/ttyACM0` (USB `0483:5740`); der Benutzer braucht die Gruppe `uucp` (Arch) bzw.
`dialout` (Debian/Ubuntu).

## Entwickeln

Voraussetzungen: Node.js 22+, Python 3.11+ und für den Datenlauf der
[Memory Channels Processor](https://gitlab.com/oe3lrt/memory-channels-processor) im `PATH`.

```sh
npm install
npm run data      # Repeaterlisten holen, Regionen zuordnen, Kanalplätze vergeben → public/data
npm run dev       # http://localhost:5173 – in Chrome, Edge oder Chromium öffnen
npm test          # Unit-Tests (Vitest)
npm run check     # Typprüfung
npm run build     # fertige App in dist/
```

`npm run data` lädt beim ersten Mal die NUTS-Grenzen von Eurostat GISCO nach `.cache/`. Ändert der Lauf
`data/channel-slots.json`, gehört die Datei ins Repository – sonst wandern die Nummern neuer Repeater.

Werkzeuge für die Kommandozeile (`tools/`):

| Datei | Zweck |
| --- | --- |
| `build_data.py` | Datenlauf: Repeaterlisten mit dem Memory Channels Processor |
| `assign_regions.py` | Repeater ihrer NUTS-Region zuordnen, Regionsliste, Karte, GPS-Roaming-Raster |
| `channel_slots.py` | feste Kanalplätze und Nummernregister |
| `anytone.py` | Funkgerät abfragen, Speicher lesen, komplette Sicherung |
| `anytone_write.py` | vorsichtig schreiben (nur mit `--ja`, immer mit Rückgängig-Datei) – für Versuche |
| `d890_decode.py`, `backup_diff.py`, `dump_to_backup.py` | Speicherabzüge dekodieren und vergleichen |
| `config_to_cps_csv.py` | Konfiguration als CSV für die Original-Software |

## Aufbau

| Pfad | Inhalt |
| --- | --- |
| `src/App.svelte` | Rahmen: Menü, Verbindung, Seiten |
| `src/lib/ui/` | Seiten und Bausteine der Oberfläche (Svelte) |
| `src/lib/planner.ts` | Assistent → Konfiguration: Repeaterauswahl, Kanäle, Zonen, APRS, GPS-Roaming, Hotspot |
| `src/lib/talkgroups.ts` | DMR-Sprechgruppen: Katalog (BrandMeister, DMR+ des ÖVSV; `tools/talkgroups.py`), Vorschlag je Land, Hotspot-Frequenzen |
| `src/lib/channelplan.ts` | feste Kanalplätze |
| `src/lib/gpsroaming.ts` | Planung der GPS-Roaming-Liste |
| `src/lib/model/` | geräteunabhängige Konfiguration, Länder und Bandpläne |
| `src/lib/radio/` | Kabelprotokoll und Web-Serial-Verbindung |
| `src/lib/d890/` | alles Gerätespezifische: Speicheraufbau lesen und schreiben, Einstellungen, APRS, Kontakte, Satelliten |
| `src/lib/data/` | Repeaterlisten und Regionen laden |
| `docs/` | Protokoll und Speicheraufbau des D890UV |

## Daten und Lizenzen

- Repeaterlisten: ÖVSV, DARC, USKA und weitere, aufbereitet mit dem Memory Channels Processor von OE3LRT (Lizenzen
  der Quellen in der App unter „Datenquellen“).
- Regionsgrenzen: © EuroGeographics (Eurostat GISCO, NUTS 2024).
- Ortssuche: © OpenStreetMap-Mitwirkende (Nominatim, nur auf Knopfdruck).
- Bahndaten: CelesTrak.
- Kontakte: Callsign data from [RadioID.net](https://radioid.net) – die Datei wird nicht mitgeliefert.

## Lizenz

[PolyForm Noncommercial 1.0.0](LICENSE.md): frei für jede nicht-kommerzielle Nutzung.
© 2026 Peter Berger, OE2PDR.
