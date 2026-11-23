# Kontakte aus radioid.net

Quelle: <https://radioid.net/data-access-guide> (Stand 2026-11-23). Die wichtigsten Regeln und was sie für
Anyway bedeuten:

| Regel von radioid.net | Umsetzung in Anyway |
| --- | --- |
| Token nicht in Browser-Pakete, öffentliche Repos oder Downloads einbauen | Anyway enthält keinen Token und ruft radioid.net nicht selbst ab |
| Weitergabe nur nach Vereinbarung | Anyway liefert keine Kontaktliste mit; der Benutzer lädt `user.csv` selbst |
| Persönlicher Schlüssel nur für eigenes Funkgerät oder privates Projekt, nicht für Software für andere | Solange Anyway privat ist, passt das. Vor einer Veröffentlichung als „Community“-Anwendung registrieren (kostenlos möglich) |
| Quelle nennen: „Callsign data from RadioID.net“ mit Link | wird in der Kontaktauswahl angezeigt (`RADIOID_ATTRIBUTION`) |
| Täglich neu erzeugt ab 05:00 UTC | Hinweis in der App: Liste bei Bedarf neu herunterladen |
| Kein seitenweises Abfragen der API als Ersatz für den Dump | Auswahl nur aus `user.csv`; „zuletzt gehört“ steht nicht im Dump und wird nicht angeboten |
| DMR- und NXDN-IDs getrennt halten (`nxdn.csv`) | NXDN erst, wenn das Gerät es unterstützt |

## Ablauf in der App

1. Link zur Download-Seite (`https://radioid.net/database/dumps`) bzw. direkt zu `user.csv`.
2. Datei auswählen; sie wird nur im Browser gelesen.
3. Auswahl nach Region (erste Ziffer der DMR-ID), Land oder Rufzeichen-Präfix; Anzeige von Anzahl und
   Speicherbedarf. Die Länderliste ist nach Entfernung zum Standort aus dem Assistenten gereiht; das eigene
   Land (erkannt am eigenen Rufzeichen in der Liste) steht immer oben. „Die nächsten Länder bis N Kontakte“
   nimmt ganze Länder der Reihe nach, bis das nächste nicht mehr passt.

   Lage der Länder: `src/lib/contacts/countries.ts`, für größere Länder mehrere Punkte (Großstädte), damit
   Nachbarländer richtig gereiht werden. Beispiel ab Salzburg: Österreich, Deutschland (112 km, München),
   Tschechien, Italien, Slowenien, Liechtenstein, Schweiz, Kroatien, Slowakei, Ungarn, Frankreich …
   Bis 50 000 Kontakte: Österreich bis Polen (13 Länder).
4. Schreiben ins Gerät, sobald der Schreibweg geprüft ist.

Größenordnung (2026-11-23): 318 000 IDs, ~29 MB im Gerätformat; Europa ~116 000 IDs, ~10 MB.
Wie viele Kontakte das AT-D890UV fasst, ist noch offen (`d890/aenderungsliste.md`, „Noch zu testen“).
