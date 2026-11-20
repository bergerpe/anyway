# Anyway – Konzept

Browser-App zum Programmieren des AnyTone AT-D890UV. Läuft auf jedem System mit Chrome/Edge/Chromium,
ohne Installation, ohne Treiber. Ziel: Einsteiger kommen mit wenigen Fragen zu einer sinnvollen
Grundkonfiguration; Fortgeschrittene können alles im Detail ändern.

## Entscheidungen (2026-11-20)

- **Lizenz:** Quellcode offen, keine kommerzielle Nutzung → PolyForm Noncommercial 1.0.0 (`LICENSE.md`).
  Spendenaufruf auf der Projektseite ist damit vereinbar. Nicht-kommerzielle Datenquellen (z. B. ircDDB) sind erlaubt.
- **Hosting:** öffentliches GitHub-Repository; App über GitHub Pages, Datenlauf über GitHub Actions –
  für öffentliche Repositories kostenlos. Keine laufenden Kosten.
- **Betriebsarten:** Analog FM und DMR zuerst; NXDN wird unterstützt (Gerät hat FW 1.05 mit NXDN), aber niedrigere Priorität,
  da in Europa wenig verbreitet.
- **MCP:** Version 0.2.5 (lokal unter `~/memory-channels-processor`, `uv tool`). Bekannter Fehler: JSON mit
  `--output-file` scheitert unter pandas 3 (`index=True` bei `orient="records"`); Ausgabe über stdout funktioniert.

## Leitlinien

1. **Fragen statt Tabellen.** Der Einstieg ist ein Assistent, der nach Zweck fragt, nicht nach Speicherplätzen.
2. **Nichts geht verloren.** Vor jedem Schreiben wird das Gerät komplett gesichert. Was die App nicht kennt, bleibt unverändert.
3. **Erklären, was passiert.** Vor dem Schreiben eine Übersicht: „42 Kanäle, 6 Zonen, APRS an“.
4. **Rechtlich sauber voreingestellt.** PMR446, Flugfunk, Seefunk nur als Empfang. Senden nur in den Amateurfunkbändern der gewählten Region.
5. **Geräteunabhängiger Kern.** Der Assistent erzeugt eine abstrakte Konfiguration; erst ein Gerätemodul
   übersetzt sie in Bytes. Weitere Funkgeräte lassen sich später ergänzen.

## Der Assistent

| Schritt | Fragen | Ergebnis |
| --- | --- | --- |
| 0. Start | Gerät verbinden oder ohne Gerät planen | Sicherung des Geräts (Pflicht vor Schreiben) |
| 1. Über dich | Rufzeichen, Lizenzklasse (z. B. DE: N/E/A), DMR-ID (falls vorhanden) | Name im Display, APRS-Rufzeichen, DMR-Radio-ID |
| 2. Wo | Land/Region; Standort per Locator, PLZ oder Browser-GPS | Bandplan, Repeater-Quellen, Ablagen |
| 3. Betriebsarten | Analog FM · DMR (BrandMeister / DMR+ / eigener Hotspot) · ggf. NXDN | Welche Repeater und Kontakte gebraucht werden |
| 4. Zusatzfunktionen | APRS · GPS · Bluetooth · Simplex-Kanäle (IARU) · PMR446 (RX) · Flugfunk (RX) · SOTA/Wandern · Notfunk | Zusatz-Zonen und Einstellungen |
| 5. Repeater | Umkreis (z. B. 50 km) oder Route (GPX) oder Regionen; Vorschau auf Karte und Liste | Kanalliste, abgeglichen mit den Gerätegrenzen |
| 6. Zonen | Vorschlag: „Lokal“, „Simplex“, „DMR“, „APRS“, „PMR (RX)“, … umbenennen/verschieben | Zonen und Scanlisten |
| 7. Prüfen & Schreiben | Zusammenfassung, Unterschiede zum Gerät | Schreiben, danach Kontroll-Lesen |

Fertige **Profile** als Abkürzung: „Einsteiger Klasse N“, „DMR-Einstieg mit Hotspot“, „Wandern/SOTA“, „Urlaub“.
Später jederzeit wieder aufrufbar, z. B. „Repeater für meine Urlaubsroute ergänzen“.

## Repeater-Daten (Memory Channels Processor)

MCP (Apache-2.0, Python/pandas) liest Repeaterlisten (DARC, ÖVSV, USKA, RTR, HA2TO, SOTA, PMR, IARU-Simplex …)
in ein einheitliches Format: Rufzeichen, Frequenzen, CTCSS/DCS, DMR + Color Code, Standort, Locator …

Im Browser lässt sich MCP nicht direkt verwenden: Die Quellen erlauben keinen Abruf aus fremden Webseiten (CORS),
und Python + pandas im Browser (Pyodide) wäre schwer (> 30 MB).

**Geplant:**
- **Datendienst:** Ein geplanter CI-Lauf (z. B. täglich, GitHub Actions) führt MCP aus und veröffentlicht je Land
  eine kompakte JSON-Datei als statische Dateien, mit Quelle und Lizenz je Eintrag.
- **Im Browser:** Filtern nach Entfernung/Route, Benennung (z. B. „DB0XYZ“ oder „Ort“), Ablage, Begrenzung
  – die Logik dafür ist klein und wird in TypeScript umgesetzt.
- **Offline:** Die zuletzt geladenen Daten bleiben im Browser gespeichert.
- **Lizenzen beachten:** Quellen mit „Attribution“ werden in der App genannt; nicht-kommerzielle Quellen
  (z. B. ircDDB) nur, wenn Anyway selbst nicht-kommerziell bleibt.
- MCP liefert keine DMR-Sprechgruppen und kein NXDN; dafür kommen eigene Listen dazu
  (BrandMeister-/DMR+-Sprechgruppen, RadioID-Kontaktdatenbank).

## Aufbau

```
Assistent / Editor (UI)
        │  abstrakte Konfiguration (Kanäle, Zonen, Kontakte, Funktionen)
        ▼
Gerätemodul AT-D890UV  ── Speicherbelegung (aus dem Reverse Engineering)
        │  Codeplug-Bytes
        ▼
Verbindung (Web Serial)  ── PROGRAM / R / W / END
```

- Technik: TypeScript, Svelte, Vite; statische Seite/PWA, kein Server nötig (außer dem Datendienst).
- Der Assistent und der Datendienst können **parallel zum Reverse Engineering** entstehen,
  da sie nur die abstrakte Konfiguration erzeugen.

## Reihenfolge

1. Mitschnitte → Speicherbelegung Kanäle, Zonen, Grundeinstellungen
2. Web-Serial-Verbindung: Gerät lesen und sichern
3. Assistent mit Datendienst (MCP), zunächst Analog FM + DMR für DE/AT/CH
4. Schreiben ins Gerät (erst nach Tests mit Sicherung und Kontroll-Lesen)
5. Detail-Editor für Fortgeschrittene, APRS, GPS, weitere Regionen
6. Firmware-Update
