# Anyway

Programmiersoftware für das **AnyTone AT-D890UV**, die im Browser läuft: Linux, macOS, Windows,
ohne Installation und ohne Treiber. Ein Assistent führt Einsteiger in wenigen Schritten zu einer
Grundkonfiguration mit Repeatern in der Nähe, Simplexkanälen, APRS und PMR zum Mithören.

> **Status: frühe Entwicklung.** Das Funkgerät wird erkannt und kann gelesen werden. Das Schreiben ist
> noch nicht freigeschaltet, solange die Speicherbelegung des D890UV nicht entschlüsselt ist.

## Was geht schon

- **Assistent:** Rufzeichen → Land und Standort → Betriebsarten (FM, DMR, NXDN) → Zusatzfunktionen →
  Repeater im Umkreis → fertige Konfiguration mit Zonen (als JSON speicherbar).
- **Repeaterlisten** aus ÖVSV, DARC, USKA und weiteren, aufbereitet mit dem
  [Memory Channels Processor](https://gitlab.com/oe3lrt/memory-channels-processor) von OE3LRT.
- **Gerät:** Verbinden über Web Serial, Kennung lesen, Speicherbereiche auslesen und sichern.

## Entwickeln

Voraussetzungen: Node.js 22+, Python 3.11+ und für den Datenlauf `memory-channels-processor` im `PATH`.

```sh
npm install
npm run data      # Repeaterlisten holen → public/data (dauert einige Minuten)
npm run dev       # http://localhost:5173 – in Chrome, Edge oder Chromium öffnen
npm test          # Unit-Tests
npm run check     # Typprüfung
```

Das Funkgerät erscheint unter Linux als `/dev/ttyACM0` (USB `0483:5740`). Der Benutzer braucht Zugriff
über die Gruppe `uucp` (Arch) bzw. `dialout` (Debian/Ubuntu).

Werkzeuge für die Kommandozeile (nur lesend): `tools/anytone.py ident | read | scan`.

## Aufbau

| Pfad | Inhalt |
| --- | --- |
| `src/lib/radio/` | Kabelprotokoll (`protocol.ts`) und Web-Serial-Verbindung (`serial.ts`) |
| `src/lib/model/` | Geräteunabhängige Konfiguration, Regionen und Bandpläne |
| `src/lib/planner.ts` | Vom Assistenten zur Konfiguration: Repeaterauswahl, Kanäle, Zonen |
| `src/lib/ui/` | Oberfläche: Assistent, Gerät, Quellenangaben |
| `tools/build_data.py` | Datenlauf mit dem Memory Channels Processor |
| `tools/anytone.py` | Lesewerkzeug für die Kommandozeile |
| `docs/` | Protokoll und Konzept |

## Lizenz

[PolyForm Noncommercial 1.0.0](LICENSE.md): frei für jede nicht-kommerzielle Nutzung.
© 2026 Peter Berger, OE2PDR.

Die Repeaterdaten stammen von den jeweiligen Quellen und stehen unter deren Lizenzen (in der App unter
„Datenquellen“ aufgeführt).
