# AT-D890UV – Speicherbelegung (Stand 2026-11-23, nach Änderungsrunde 6)

Ermittelt aus einem Speicherabzug (FW 1.05, HW V100, Variante 0x03) mit bekannter Konfiguration
(CSV-Export der Original-Software, `d890/csv/`). Werkzeuge: `tools/anytone.py` (lesen),
`tools/d890_decode.py` (dekodieren und mit dem CSV vergleichen).

Legende: ✓ an allen Beispielen bestätigt · ? Vermutung, zu prüfen

## Lesen und Sicherung

- Lesebefehl `R`: bis **0x80 Bytes** pro Befehl (0,9 ms); 0xFF wird nicht beantwortet.
- Komplette Sicherung (`src/lib/d890/backup.ts`, `tools/anytone.py backup`): 16 Bytes alle 256 Bytes von
  `0x00440000` bis `0x08000000` abtasten, dann jeden 64-KB-Block mit Daten vollständig lesen (ca. 3 Minuten).
  Grund: Es gibt Seiten, deren erste 16 Bytes leer (`ff`) sind, obwohl dahinter Daten stehen.
- Sicherungsdatei: JSON `{"format": "anyway.d890uv.backup", "version": 1, "radio": …, "regions": [{"addr", "data" (Base64)}]}`.
- Vergleich zweier Sicherungen: `tools/backup_diff.py --nur-tabellen VORHER.json NACHHER.json` (ohne Kopien).

## Schreiben (USB-Mitschnitt der Original-Software, Runde 7)

Mitschnitt `d890/runde-7-mitschnitt/mitschnitt.pcapng`, zerlegt mit `tools/usbcap.py`.

- Ablauf: `PROGRAM` → `QX\x06`, `02` → Kennung, dann Befehle, am Ende `END` (Funkgerät startet neu).
- Schreibbefehl: `W` + Adresse (u32 BE) + Länge `0x10` + 16 Datenbytes + Prüfsumme + `06` (24 Bytes).
  Prüfsumme = Summe von Adresse, Länge und Daten, unterstes Byte (wie bei der Leseantwort).
  Das Funkgerät bestätigt jeden Befehl mit einem einzelnen `06`. Die Original-Software schreibt nur 16 Bytes je Befehl.
- Vor dem Schreiben liest die Original-Software einmal `0x04F80020` (16 Bytes: `ff`×8, `00`×8) – Zweck offen.
- Geschrieben werden **nur die Tabellen bei X**, nie die Kopien bei X ± 0x40000. Die Kopien pflegt das Funkgerät selbst:
  Nach dem Umbenennen von Kanal 1 stand der neue Name bei X und X + 0x40000, bei X − 0x40000 noch der alte.
- **Erster eigener Schreibtest (Anyway, `tools/anytone_write.py`):**
  - Nur 2 geänderte Blöcke (`0x01000040`, `0x01000050`) geschrieben: jeweils mit `06` bestätigt, aber **nicht
    übernommen**. Das Funkgerät hat dabei den Reserveplatz (`0x00FC0000`) gelöscht; der aktive Stand blieb unverändert.
  - Den ganzen belegten Bereich ab Tabellenanfang geschrieben (`0x01000000`–`0x01000780`, 120 Blöcke, davor wie die
    Original-Software `R 0x04F80020`): **übernommen**. Volle Sicherung danach: nur die 8 Bytes des Namens anders.
  - Zurücklesen in derselben Sitzung liefert noch den alten Stand; erst nach `END` und Neustart gilt der neue.
- **Doppelte Speicherplätze:** Jede Tabelle X hat zwei Plätze, X − 0x40000 und X + 0x40000. Lesen bei X zeigt den
  aktiven. Geschrieben wird in den Reserveplatz (erst gelöscht), beim Übernehmen wird er aktiv und der bisherige
  gelöscht. Deshalb wechseln die „Kopien“ bei jedem Schreiben.
- **Kontakte geschrieben (Anyway):** 2 706 Kontakte aus Österreich (radioid.net), Kopf + Index + Datensätze
  ganz ab Tabellenanfang, 15 291 Blöcke in ~9 s. Nach dem Neustart byte-gleich zurückgelesen. Der Kodierer
  erzeugt für die Testkontakte aus Runde 2 genau die Bytes aus dem Mitschnitt (Auffüllen siehe „Abschnitte“).
  **Fehler (Runde 8):** Die Original-Software zeigte danach nur 59 Kontakte, ab Nr. 6 verschoben und mit
  Sonderzeichen – 447 Kontakte hatten Texte über 15 Zeichen (z. B. „Klagenfurt am Woerthersee“). Behoben durch
  Kürzen (siehe „Längengrenze“ unten). Zweiter Fehler (Runde 9): Abschnitte zu 200 000 Bytes, siehe unten.
- **Regel für Anyway:** Tabellen immer vollständig ab ihrem Anfang schreiben, so wie die Original-Software – nie
  einzelne Blöcke. Ein unvollständiges Schreiben verwirft das Funkgerät, ohne den aktiven Stand zu beschädigen.
- Nachgelesen: Alle geschriebenen Bereiche stimmen mit dem Mitschnitt überein, auch `0x18000000` ff. Der Adressraum
  reicht also über `0x08000000` hinaus; die Sicherung sollte `0x18000000`–`0x18100000` mitnehmen.
- Geschrieben wird alles Belegte, auch Unverändertes (Runde 7: 7585 Befehle, 121 KB in 3,5 s).
  Die Daten waren byte-gleich mit der Sicherung nach Runde 6.
- Zusätzlich geschrieben, außerhalb unserer Sicherung: `0x18000000`–`0x18000FA0` (4000 Bytes, 1 Byte je Kanal?),
  `0x18080000` (0x80), `0x04C80000`–`0x04C83F40` (3 × 0x1F40) – alle `ff`. `0x03900000` wird mit 0x9C40 Bytes
  (40 000) geschrieben, aber nur 0x40 gelesen.
- Kontakte: Datensätze werden bis `0x07900110` geschrieben (aufgefüllt mit `00`) – daher die Nullbytes nach dem
  letzten Datensatz. Das Startbild wurde nicht geschrieben (unverändert?).
- Lesen der Original-Software: nur belegte Bereiche, 16 Bytes je Befehl, 71 KB in 2,6 s. Zuerst feste Bereiche
  (`0x03980000` 0x4F0 Bytes, `0x04F80020`, `0x18080000`, Belegungs-Bitmaps, Einstellungen), dann die belegten
  Einträge laut Bitmaps.

## Kanäle und Zonen schreiben (`src/lib/d890/configwrite.ts`)

Die Original-Software schreibt von jeder Tabelle genau die belegten 16-Byte-Blöcke (nicht `ff`), auch mit Lücken
und nicht unbedingt ab X (Kanalbank 31 beginnt bei `0x01F80F80`, Mitschnitt Runde 7). Anyway liest deshalb jede
betroffene Tabelle vollständig (0x40000 Bytes), ändert sie und schreibt alle belegten Blöcke zurück:
Kanalbänke, Zonenmitglieder `0x02000000`, Belegungen `0x03480000`, Zonen-A/B in `0x03500000`, Zonennamen
`0x03600000`, Sprechgruppen `0x03A00000`. Neue Kanäle: unbekannte Bytes 0 wie bei aus CSV importierten Kanälen
(Kanal 9–12), Vorgaben CTCSS-Index 9, DCS `0x11`, eigener Ton 251,1 Hz, TX-CC 1. Scanlisten werden ersetzt:
je Zone eine mit gleichem Namen (Kanäle mit „scan“, höchstens 50; Zeiten 2,0/3,0/3,1/3,1 s, keine Priorität),
jeder Kanal verweist auf die Liste seiner ersten Zone. **Scanlisten am Gerät noch ungeprüft.**

**Platz-Markierungen (Runde 11):** Jeder Tabellenplatz trägt bei +0x3FBF4 `22 33 44 55` und bei +0x3FFFC
`55 55 aa aa`. Das Funkgerät setzt sie selbst beim Übernehmen; die Original-Software schreibt sie nie, Anyway auch
nicht. **Sprechgruppen-Ende:** Die Original-Software füllt den letzten Block mit `00` auf; die Liste endet daher am
ersten Eintrag mit ID 0 oder `ff`.

**Am Gerät geschrieben (Runde 11, 24.11.2026):** 94 Kanäle in 4 Zonen und Sprechgruppe 91 aus dem Assistenten,
1 366 Blöcke in 6 Tabellen; nach dem Neustart alle sechs Tabellen byte-gleich mit dem Plan (inkl. Markierungen).
**Aber:** Das Funkgerät meldete beim Start „Program Error – Please initialize the radio“. Alter Stand aus der
Rückgängig-Datei zurückgeschrieben (byte-gleich geprüft). Außerhalb der sechs Tabellen hatte sich nichts geändert
(`d890/runde-11-kanaele/fehlerstand.json`). Verdacht: 51 Kanalnamen mit genau 16 Zeichen ohne Endzeichen (kam
bei der Original-Software nie vor; bei Kontakten sind es höchstens 15 + Endzeichen), danach ein möglicher Zähler
der Sprechgruppen. Klärung: dieselbe Konfiguration per CSV über die Original-Software schreiben und vergleichen
(`tools/config_to_cps_csv.py`).

**Ursache gefunden (Runde 12, Mitschnitt `d890/runde-12-cps-kanaele/`):** Die Belegungs-Bitmaps bei `0x03482C40`
und `0x03482C60` waren vertauscht notiert. +0x40 sind die **Radio-IDs**, +0x60 die Scanlisten. Anyway hatte beim
„Scanlisten abschalten“ alle Radio-IDs gelöscht – jeder Kanal verweist aber auf eine Radio-ID. Die Original-Software
schrieb dieselbe Konfiguration (Namen mit 16 Zeichen sind in Ordnung) und das Gerät startete normal. Mit der
Korrektur erzeugt Anyway aus ihrem Stand dieselben Tabellen bis auf den Squelch-Modus (aus der CSV-Vorlage).
Außerdem wie die Original-Software: unbenutzte Tonfelder 0, bei Kanälen ohne Ablage steht die Sendefrequenz im
Ablagefeld.

**Bestätigt (Runde 13, 24.11.2026):** Vom alten Stand (15 Kanäle, 3 Zonen) aus hat Anyway die 94 Kanäle in 4 Zonen
geschrieben; Gerät startet normal, Zonen und Kanäle stimmen, FM-Repeater OE2XZR 2 m erreichbar, PMR-Kanäle
senden gesperrt. Kanalnamen mit 16 Zeichen laufen am Display durch.

**Eigene DMR-ID (Runde 14):** Anyway setzt Eintrag 0 der Radio-ID-Liste (auf ihn verweisen die Kanäle) samt Kopie bei
+0x4000 auf ID und Rufzeichen aus dem Assistenten; weitere IDs bleiben. Am Zonen gewählte Kanäle bleiben erhalten,
und unveränderte Tabellen werden nicht geschrieben. Am Gerät bestätigt: ID sichtbar, DMR-Repeater OE2XZR öffnet. Runde 15: derselbe Ablauf über die Oberfläche der Browser-App (Assistent → Schreiben → Prüfen) am Gerät erfolgreich.

## Allgemein

- **Texte** sind UTF-16LE, nullterminiert (Kanalnamen 16 Zeichen = 32 Bytes). ASCII nur bei einzelnen Feldern
  (z. B. Passwort/Ziffernfolge bei `0x03500940`).
- **Frequenzen** sind BCD, big-endian, in 10 Hz: `14 56 87 50` = 145,68750 MHz ✓
- **IDs** (Sprechgruppen, Radio-ID) sind BCD, big-endian: `00 00 23 22` = 2322 ✓
- **Tabellen liegen an 0x80000-ausgerichteten Adressen X** (0x01000000, 0x01800000, …, 0x03A00000) ✓.
  Die ungeraden 0x40000-Blöcke dazwischen enthalten **Kopien**: mal die der Tabelle darunter (X + 0x40000),
  mal die der Tabelle darüber (X − 0x40000). Nach dem Schreiben mit der Original-Software (Runde 1) hatten
  alle Kopien die Seite gewechselt, X selbst enthielt aber immer den aktuellen Stand → **immer von X lesen**.
  In den ungeraden Blöcken können zusätzlich veraltete Stände liegen (z. B. alte SMS-Texte bei 0x03140000).
  Wer die Kopie schreibt (Software oder Funkgerät) und ob wir sie pflegen müssen, klärt erst ein
  USB-Mitschnitt des Schreibvorgangs.
- Beim Schreiben setzte die Original-Software außerdem bei `0x03500402–0x035005F3` eine u16-Liste von 0 auf 1
  (Bedeutung offen).
- `0x00000000–0x00413000` und `0x00440000–0x00FC0000`: Firmware-Ressourcen (Schriften, Grafiken), nicht anfassen.

## Tabellen (feste Adressen X, Kopie bei X ± 0x40000)

| Adresse | Inhalt | Bestätigt durch |
| --- | --- | --- |
| `0x01000000` | Kanäle, je 128 Bytes, in Bänken zu 128 Kanälen (siehe unten) | 15/15 + 2049, 4000 ✓ |
| `0x02080000` | Roaming-Kanäle (Runde 22), je 0x40: RX und TX je 4 Bytes BCD in 10 Hz, +0x08 Color Code (16 = „No Use“), +0x09 Slot (2 = „No Use“), Name UTF-16 ab +0x0A; Belegung `0x02084000` (Bitfeld), Zonen-Belegung `0x02084080` | ✓ |
| `0x02085000` | Roaming-Zonen (Runde 22), je 0x80: Mitglieder u8 (0-basiert, `ff`-Ende) ab +0, Name UTF-16 ab +0x40 | ✓ |
| `0x02100000` | Scanlisten | Text + Mitglieder ✓ |
| `0x03180000` | SMS-Vorlagen, je 0x200 Bytes UTF-16 | ✓ |
| `0x03400000` | UKW-Rundfunk, je 0x40: 4 Bytes BCD in 100 Hz, Name UTF-16; Belegung `0x03402040`, Suchlauf `0x03402050` | ✓ |
| `0x03482A00` | Kanal-Belegung: 1 Bit je Kanal (Bit 0 von Byte 0 = Kanal 1), inkl. 4001/4002 = VFO A/B | 2049, 4000 ✓ |
| `0x03500000` | Allgemeine Einstellungen („Optional Setting“), siehe unten | 65 Felder ✓ |
| `0x03501000` | APRS-Einstellungen, siehe unten; Text „Enter Your Sending Text“ UTF-16 bei `0x03501200` | ✓ |
| `0x03500900` | Einschalttext Zeile 1 (+0x20 Zeile 2), je 16 Zeichen UTF-16; Passwort ASCII bei +0x40 | ✓ |
| `0x02000000` | Zonenmitglieder: je Zone 0x200 Bytes, u16 Kanalindex (0 = Kanal 1), `ffff` = Ende | 3 Zonen ✓ |
| `0x03482C00` | Belegungs-Bitmaps: Zonen (+0), **Radio-IDs (+0x40), Scanlisten (+0x60)** – bis Runde 11 vertauscht notiert | ✓ Runde 12 |
| `0x03500400` | A-Kanal je Zone: u16 Position in der Mitgliederliste (+0x200: B-Kanal) | ✓ |
| `0x03600000` | Zonennamen, je 0x40 Bytes | 3 Zonen ✓ |
| `0x03780000` | RX-Gruppenlisten: u32 Sprechgruppen-Indizes (`ffffffff` = Ende), Name bei +0x100 (0x20 Bytes UTF-16); Liste 1 gibt es immer (Werkszustand „Group List 1“), Abstand weiterer Listen offen. Anyway schreibt nur Liste 1 (bis 64 Gruppen) und trägt sie bei allen DMR-Kanälen ein – **am Gerät noch ungeprüft** | 1 Liste ✓ |
| `0x07000000` | Digitale Kontakte, Kopf: u32 Anzahl, u32 Endadresse der Datensätze | ✓ |
| `0x07080000` | Kontakt-Index, nach ID sortiert, je 8 Bytes: u32 (BCD-ID « 1), u32 Offset ab `0x07900000` | ✓ |
| `0x07900000` | Kontakt-Datensätze, variable Länge (siehe unten) | 2 Kontakte ✓ |
| `0x03680000` | Radio-ID-Liste, je 0x40 Bytes: ID (BCD) + Name UTF-16; bei +0x4000 eine Kopie von Eintrag 0 (Original-Software schreibt beide) | 2 IDs ✓ |
| `0x03700100` | Statusmeldungen | „Status Message 1“ |
| `0x03701000` | Hot Keys, je 0x30: Modus (0 Call, 1 Menu), Menüpunkt (1 SMS, 2 New SMS …) | ✓ |
| `0x03502000` | GPS-Roaming, 32 × 0x10: an, Zone, Breite (Grad, Min, Hundertstel, N/S), Länge ebenso, Radius in Metern bei +0x0C (u16, ob u32 ist offen; Anyway ≤ 65 km), freie Einträge 00. Hauptschalter „GPS Roaming“: Einstellungen `0x114` (1 an) ✓ Runde 24; solange an, sperrt das Gerät den Wechsel der Hauptseite („GPS Roaming working“) – Anyway lässt ihn standardmäßig aus. Mit GPS-Roaming schaltet das Gerät Seite B ab (Runde 25). Bei überlappenden Kreisen gilt **der erste passende Eintrag der Liste** (Runde 29/30: zwei Einträge, Neumarkt in beiden, Reihenfolge vertauscht – Ergebnis folgt der Reihenfolge, nicht Radius oder Abstand zum Mittelpunkt); 60 km Radius funktionieren (Runde 28); außerhalb aller Kreise bleibt die Zone. Anyway baut die Liste darum geordnet auf (`src/lib/gpsroaming.ts`). Tastenfunktion 53 = GPS Roaming (abgeleitet) | ✓ |
| `0x03800000` | Analoges Adressbuch? („Contact1“ stand in der Kopie bei 0x037C1008) | Text |
| `0x03880000` | AM-Flugfunk, 256 × 0x40: 4 Bytes BCD in 10 Hz, Name UTF-16; Belegung `0x03884200` | ✓ |
| `0x03888000` | AM-Zonen (Runde 21): Name UTF-16 0x20 Bytes, u16 A-Kanal bei +0x20, Mitglieder u16 (0-basiert) ab +0x22 mit `ffff`-Ende, +0x62–0x7F 00 (unbekannt); die Original-Software legte 10 Mitglieder ab | ✓ |
| `0x03A00000` | DMR-Sprechgruppen, je 200 Bytes | 13/13 ✓ |
| `0x03900000` | Reihenfolge der Sprechgruppen: u32-Index je Eintrag (LE), `ffffffff` = Ende; die Original-Software schreibt immer 0, 1, … n−1 mit 0x9C40 Bytes (Runde 7, 12). Runde 34: Anyway hatte sie beim Ersetzen nicht geschrieben – Gerät zeigte nicht alle Gruppen, TS2-Kanal mit 2322 als „Vorarlberg“ (alte Liste mit 14 Einträgen). Anyway schreibt sie jetzt mit – **am Gerät noch ungeprüft** | ✓ |
| `0x03F00000` | Nachschlage-Index der Sprechgruppen, je 8 Bytes, nach Schlüssel aufsteigend: u32 LE (BCD-ID « 1, Bit 0 = 1 bei Gruppenruf), u32 LE Platz in `0x03A00000`; dahinter `ff`. Das Gerät holt hier den Namen zur ID (Senden, Anzeige). Runde 35: Anyway hatte ihn nicht geschrieben – 2322 zeigte „Vorarlberg“, 2325 „Burgenland“ (Plätze aus dem alten Stand der Original-Software). Bit 0 bei Einzelruf vermutlich 0 (wie Kontakt-Index) | 14 ✓ |
| `0x03F80000` | Startbild, 160 × 128 Pixel, RGB565 Big Endian, **spaltenweise** (x außen, y innen), 0xA000 Bytes ohne Kopf; Kopie `0x03FC0000` | 20 480/20 480 Pixel ✓ |

Oberhalb von `0x04000000` liegen weitere Daten bis etwa `0x07A00000` (Kontakte, Texte mit dem Rufzeichen,
„CHECKING DATA…“); darüber nur noch `ff`. Leere, formatierte 64-KB-Blöcke tragen nur zwei Markierungen
(+0: zehnmal `55`, +0x1000: `00 01 … 09`) und werden bei der Sicherung übersprungen.

Offen: NXDN-Tabellen (die Original-Software zeigt keine NXDN-Seite, exportiert aber `NXSetting.CSV` mit Own ID 1, Station ID 12345), Bereiche `0x04000000–0x04F80000` und `0x06FC0000`.
`0x00FC0000` ist die Kopie der Kanalbank 0 (X − 0x40000).

### Kanaladresse

Kanal n (1-basiert): `0x01000000 + ⌊(n−1)/128⌋ · 0x80000 + ((n−1) mod 128) · 0x80` ✓
(Kanal 1 → `0x01000000`, 2049 → `0x01800000`, 4000 → `0x01F80F80`, VFO A = 4001 → `0x01F81000`, VFO B = 4002).
Jede Bank belegt 0x4000 Bytes; der Abstand 0x80000 lässt Platz für die Kopie.

## Kanal (128 Bytes)

| Offset | Größe | Inhalt |
| --- | --- | --- |
| `0x00` | 4 | Empfangsfrequenz, BCD ✓ |
| `0x04` | 4 | Ablage, BCD ✓ (bei Simplex steht trotzdem ein Wert, z. B. 0,1 MHz) |
| `0x08` | 1 | Bits 0–1 Kanaltyp (0 Analog, 1 Digital, 2 A+D TX A, 3 D+A TX D) ✓ · Bits 2–3 Leistung (0 Low, 1 Mid, 2 High, 3 Turbo) ✓ · Bit 4 Bandbreite 25 kHz ✓ · Bits 6–7 Ablagerichtung (0 keine, 1 +, 2 −) ✓ |
| `0x09` | 1 | Bits 0–1 Decode-Art, Bits 2–3 Encode-Art (0 aus, 1 CTCSS, 2 DCS) ✓ · Bit 4 Reverse ✓ · Bit 5 PTT Prohibit ✓ · Bit 6 Call Confirmation ✓ · Bit 7 Talk Around ✓ |
| `0x0A` | 1 | CTCSS Encode, Index in der Standard-Tonliste (9 = 88,5 Hz) ✓ |
| `0x0B` | 1 | CTCSS Decode, Index ✓ |
| `0x0C` | 2 | DCS Encode (LE): Code als Oktalziffern, + 0x200 = invertiert (`0x3EC` = D754I) ✓ |
| `0x0E` | 2 | DCS Decode (LE), `0x13` = D023N ✓ |
| `0x10` | 2 | Eigener CTCSS-Ton in 0,1 Hz (LE), 1318 = 131,8 Hz ✓ |
| `0x14` | 4 | Sprechgruppe: Index in der Tabelle `0x03A00000` (LE) ✓ |
| `0x19` | 1 | Bits 0–1 PTT ID (0 Off, 1 Start, 2 End) ✓ · Bit 4 Squelch Mode CTCSS/DCS ✓ |
| `0x1A` | 1 | Bits 0–1 Busy Lock (analog: 0 Off, 1 Different CDT, 2 Channel Free; digital: 0 Always) ✓ · Bits 4–5 Optional Signal (1 = DTMF) ✓ |
| `0x1B` | 1 | Scanliste, Index (`ff` = keine) ✓ |
| `0x1C` | 1 | RX-Gruppenliste, Index (`ff` = keine) ✓ |
| `0x20` | 1 | RX Color Code ✓ |
| `0x21` | 1 | Bit 0 Zeitschlitz (0 = TS1, 1 = TS2) ✓ · Bit 2 Double Slot/DCDM ✓ · Bit 5 APRS RX ✓ · Bit 7 Work Alone ✓ |
| `0x34` | 1 | Bit 1 DMR direkt (nicht über Repeater) ✓ · Bit 2 Exclude Roaming ✓ · Bit 3 ? (bei Kanal 1–8 gesetzt) · Bit 4 Auto Scan ✓ · Bit 5 Idle TX ✓ |
| `0x35` | 1 | APRS Report Type (0 Off, 1 Analog; Runde 1: Kanal 13) ✓ = Gerätemenü APRS → „Upload Type“ (None / Sel A APRS) des aktuellen Kanals ✓ Runde 31 |
| `0x39` | 1 | Correct Frequency in 10 Hz (5 = 50 Hz) ✓ |
| `0x3B` | 1 | Bit 2 SMS Forbid ✓ · Bit 3 Ana APRS Mute (Runde 1: Kanal 14) |
| `0x43` | 1 | TX Color Code ✓ |
| `0x44` | 32 | Name, UTF-16LE ✓ |

Busy Lock „Off“ (analog) und „Always“ (digital) sind derselbe Wert 0; die Bedeutung hängt vom Kanaltyp ab.

DMR Mode: 0x34 Bit 1 = 0 → Repeater; Bit 1 = 1 → Simplex, zusätzlich 0x21 Bit 2 = 1 → Double Slot (DCDM) ✓.
Der CSV-Export führt dafür die Spalten „DMR MODE“ (0 Simplex, 1 Repeater, 2 Double Slot), „Idle TX“ (= 0x34 Bit 1)
und „Digital Duplex“ (= 0x21 Bit 2); das Kästchen „Idle TX“ der Oberfläche erscheint im CSV als `idle_tx`.

Eigenheiten der Original-Software beim Schreiben: Bei jedem bearbeiteten Kanal, der nicht rein analog ist, stellt
sie die Bandbreite auf 12,5 kHz. Reverse und Talk Around schließen sich aus. Bei analogen Kanälen ändert sie im
CSV-Export „DMR MODE“ und „2TONE Decode“, ohne dass sich im Speicher etwas ändert.

## DMR-Sprechgruppe (200 Bytes)

| Offset | Größe | Inhalt |
| --- | --- | --- |
| `0x00` | 1 | Ruftyp? (1 = Gruppenruf) |
| `0x01` | 1 | Rufton? |
| `0x02` | 4 | ID, BCD ✓ |
| `0x06` | … | Name, UTF-16LE ✓ |

## Scanliste (je 0x200 Bytes ab `0x02100000`)

Ab +0xF8 bis +0x1FF schreibt die Original-Software 00 (Runde 22), davor `ff` hinter den Mitgliedern.

| Offset | Inhalt |
| --- | --- |
| `0x00` | Scan Mode (0 = Off; weitere Werte offen) |
| `0x01` | Priority Channel Select (0 Off, 1 = Select1) ✓ |
| `0x02` | u16 Priority Channel 1: Kanalnummer (1-basiert), `ffff` = Off ✓ |
| `0x04` | u16 Priority Channel 2 ✓ |
| `0x06` | u16 Look Back Time A in 0,1 s ✓ |
| `0x08` | u16 Look Back Time B in 0,1 s ✓ |
| `0x0A` | u16 Dropout Delay in 0,1 s ✓ |
| `0x0C` | u16 Dwell Time in 0,1 s ✓ |
| `0x0E` | Name, UTF-16LE ✓ |
| `0x30` | Mitglieder als u16-Kanalindizes (0 = Kanal 1), `ffff` = Ende ✓ |

Revert Channel war in beiden Beispielen „Selected“; Ort noch offen.

## Digitaler Kontakt (variable Länge ab `0x07900000`)

| Offset | Inhalt |
| --- | --- |
| `0x00` | Ruftyp (0 = Private Call; Gruppenruf noch offen) |
| `0x01` | Call Alert (0 = None) |
| `0x02` | ID, BCD (4 Bytes) ✓ |
| `0x06` | sechs nullterminierte UTF-16-Texte: Name, Stadt, Rufzeichen, Bundesland, Land, Bemerkung ✓ |

Die Datensätze liegen lückenlos hintereinander. Beim Schreiben müssen Kopf, Index (nach ID sortiert) und
Datensätze zusammenpassen. `src/lib/d890/contacts.ts` erzeugt für die beiden Kontakte aus Runde 2
byte-genau dieselben Bereiche wie die Original-Software.

Offen: Nach dem letzten Datensatz (Ende `0x07900070`) stehen bis `0x07900110` Nullbytes, erst dann `ff`.
Ebenfalls offen: das unterste Bit des Index-Schlüssels (Gruppenruf?), die Höchstzahl an Kontakten, wie
die Tabellen bei großen Listen weiterlaufen (der Index hat bis `0x07900000` Platz für 917 504 Einträge;
wohin die Datensätze über `0x08000000` hinaus wachsen, ist ungeprüft).

**Längengrenze (Runde 8, `d890/runde-8/`):** Jeder Text höchstens **15 UTF-16-Zeichen** + Nullterminator.
Die Original-Software liest die Datensätze beim Auslesen *hintereinander* (nicht über den Index) und je Text
höchstens 16 Einheiten. Fehlt darin der Terminator, zeigt sie das Feld leer, liest den Rest als nächstes Feld,
und der Datensatz endet 2 Bytes zu früh – der nächste beginnt dann mit falscher ID („232“) und einem
Sonderzeichen vor dem Namen. Eine Simulation dieser Leseregel trifft ihren CSV-Export (45 von 59 Zeilen exakt,
der Rest bis auf einzelne Zeichen). Das Rufzeichen zeigt sie mit höchstens 8 Zeichen an; Anyway kürzt es
deshalb auf 8, alle anderen Texte auf 15. Ob das Funkgerät selbst über den Index liest, ist offen.

**Abschnitte (Runde 9 und 10, `d890/runde-9/`, `d890/runde-10/`):**
- Datensätze in Abschnitten zu **200 000 Bytes** (0x30D40) bei `0x07900000`, `0x07980000`, … (Abstand 0x80000),
  über `0x08000000` hinaus ohne Besonderheit (Europa: bis `0x0918DC80`).
- Index in Abschnitten zu **256 000 Bytes = 32 000 Einträgen** bei `0x07080000`, `0x07100000`, …; 16 Abschnitte
  (500 000 Kontakte, laut Anleitung die Höchstzahl) enden genau vor `0x07900000`.
- Index-Offsets zählen fortlaufend über alle Datenabschnitte; ein Datensatz darf über eine Abschnittsgrenze laufen.
  Der Kopf enthält die echte Speicheradresse des Endes.
- Auffüllen am Ende: `00` bis zur nächsten 16-Byte-Grenze + 0xA0 (Runde 2 und 10; in Runde 9 schrieb die
  Original-Software aus ihrem unvollständigen Stand anders auf).
- Geprüft: Für 116 236 europäische Kontakte erzeugt Anyway exakt die 674 147 Blöcke, die die Original-Software
  geschrieben hat (Mitschnitt Runde 10).


## Startbild (`0x03F80000`)

Wird angezeigt, wenn „StartDspSet“ (Einstellung `0x06`) auf 2 = eigenes Bild steht. Pixel (x, y) liegt bei
`(x · 128 + y) · 2`, Wert `RRRRRGGG GGGBBBBB` (Big Endian). Die Original-Software schneidet beim
Umrechnen ab (kein Runden, kein Dithering). Kodierung: `src/lib/d890/bootimage.ts`.

Laut Bedienungsanleitung hat „Start Display“ drei Werte: AnyTone-Bild, Text, eigenes Bild („Customer's Pic“) –
am Gerät unter Menü → Settings → Radio Set → Display Func → Start Display. Die Original-Software schreibt das
Bild nicht beim normalen Hochladen, sondern gesondert (Tool → Boot Image); diesen Vorgang hat noch niemand
mitgeschnitten. In der Tabelle steht nur das Bild (danach `ff`). Anyway schreibt deshalb nach der allgemeinen Regel
die ganzen 0xA000 Bytes ab `0x03F80000` (Seite „Startbild“). **Am Gerät bestätigt (24.11.2026):** Testbild
nach dem Neustart byte-gleich zurückgelesen und beim Einschalten korrekt angezeigt. `StartDspSet` = 2 ist dabei
„Customer's Pic“.
Die Original-Software kennt außerdem zwei Standby-Hintergrundbilder (Tool → Standby BK Picture1/2), Ort offen.

## Allgemeine Einstellungen (`0x03500000`)

Ermittelt in den Runden 3 und 4. Die Reihenfolge folgt grob den Spalten von `OptionalSetting.CSV`, aber
nicht durchgehend. Die bestätigten Einzelbyte-Felder (Wert = CSV-Wert) stehen in `src/lib/d890/settings.ts`
(`SETTING_BYTES`, dazu `SETTING_BYTES_MINUS_ONE` für die Auto-Repeater-Auswahl, gespeichert = CSV − 1).
Ein Test prüft alle gegen die CSV-Exporte beider Runden.

Achtung: Der CSV-Export vor Runde 3 enthielt bei fast allen Feldern 0, obwohl das Gerät andere Werte hatte.
Er taugt nur als „Vorher“, wenn die Einstellungen in der Original-Software zuvor einmal geändert wurden.

| Offset | Inhalt |
| --- | --- |
| `0x58`, `0x5C` | VFO-Scan UHF von/bis, u32 LE in 10 Hz ✓ |
| `0x60`, `0x64` | VFO-Scan VHF von/bis ✓ |
| `0x72` | Hinweiston 1: 5 × u16 Frequenz (Hz), danach 5 × u16 Dauer (10 ms) ✓ |
| `0x86`, `0x9A` | Hinweiston 2 und 3 ✓ |
| `0xC4`–`0xD3` | Auto Repeater 1: VHF von/bis, UHF von/bis (u32, 10 Hz) ✓ |
| `0xF4`–`0x103` | Auto Repeater 2: VHF von/bis, UHF von/bis ✓ |
| `0x116`, `0x12A` | Hinweiston 4 und 5 ✓ (Runde 4) |
| `0x6F`, `0x70` | vermutlich PriZoneA/B (Work_Zone1/2 liegen bei `0x1F`/`0x20`) |
| `0xB1` | Bluetooth (CSV „BlueToothOn“): 0 aus, 1 an, 2 KISS-TNC – Runden 3/4 = 1 wie CSV, am 29.11.2026 = 2; `0xB2`/`0xB3` vermutlich BT + Mikrofon/Lautsprecher intern, `0xB5` MeasurePeriod, `0xB6`/`0xB7` BT-Mikrofon/Lautsprecher-Pegel (Werte wie CSV). Am Gerät noch zu bestätigen |

Geänderte Bytes ohne CSV-Gegenstück, vermutlich Einstellungen, die der CSV-Export nicht enthält
(Tastenbelegung aus „Key Function“?): `0x10`–`0x14` (Runde 4 je +1 bis +3), `0x1B`, `0x34`, `0x41`–`0x45`,
`0x4A`–`0x4C`, `0x4E`, `0xBE`, `0xC0`, `0xC1`, `0xC3`, `0x10F` (ApoKind oder SmsFormat), `0x114`, `0x13E`,
`0x143`, `0x158`, `0x15A`, `0x15B`.
Nicht gefunden: RMV1/RMV2, PriZoneA/B (Work_Zone1/2 = `0x1F`/`0x20`, Runde 15), DigiMoniCc/Id, comVersion, CurWxChan, Ext_Opt1,
ZoneBarsEn, ApoKind/SmsFormat (eines davon), StartTestGps, WorkCharDisColour, bkpic, VcallRpheader.
Die APRS-Sendefrequenz steht nicht hier (laut Original-Software bei APRS, Runde 5).

## APRS (`0x03501000`)

Ermittelt in Runde 5, Werte laut `APRS.CSV`; Decoder `src/lib/d890/aprs.ts`.

| Offset | Inhalt |
| --- | --- |
| `0x00` | Dec Path: 0 = Path A, 1 = Path B ✓ (Runde 15) |
| `0x0A` | Manual TX Interval in s ✓ |
| `0x0D` | Upload Beacon: 0 GPS, 1 feste Position ✓ (Runde 22; welche FIX: Einstellungen `0x14E`) |
| `0x0B` | Auto TX Interval, Index n = 45 + 15·n Sekunden (Runde 5: 120 s → 5; Formel wie bei anderen AnyTone-Modellen, 600 s → 37 am Gerät zu prüfen) |
| `0x0E`–`0x15` | Feste Position: Breite Grad, Minuten, Hundertstelminuten, N/S; Länge ebenso, E/W ✓ |
| `0x16` | TOCALL, 6 Zeichen ASCII („APAT81“), `0x1C` TOCALL-SSID ✓ |
| `0x1D` | Eigenes Rufzeichen, 6 Zeichen ASCII, `0x23` SSID ✓ |
| `0x24` | Digipeater-Pfad ASCII, bis `0x38` ✓ |
| `0x39`, `0x3A` | Symboltabelle und Symbol (ASCII) ✓ |
| `0x3B` | Sendeleistung (0 Lo, 1 Mi, 2 Hi, 3 Turbo wie im Kanal; 0 ✓, Rest angenommen) |
| `0x3C` | 0x14 – Transmit Delay oder Prewave (je 200 ms)? |
| `0x40` | Digitale APRS-Kanäle 1–8: u16 Kanalindex (0 = Kanal 1, 4000 = VFO A) ✓ |
| `0x50` | Sprechgruppen 1–8, je 4 Bytes BCD ✓ |
| `0x79` | Slot von Kanal 1 (weitere vermutlich folgend) ✓ |
| `0xAC` | Analoge Sendefrequenzen 1–8, je 4 Bytes BCD in 10 Hz ✓ |
| `0xCD` | Positionen „FIX 2“–„FIX 8“: acht Felder zu je 7 Bytes nebeneinander (Breite Grad `0xCD`, Minuten `0xD4`, Hundertstel `0xDB`, N/S `0xE2`, Länge Grad `0xE9`, Minuten `0xF0`, Hundertstel `0xF7`, E/W `0xFE`). Dezimalgrad werden auf Hundertstelminuten gerundet (47.802 → 47°48.12′) ✓. Mit deutscher Ländereinstellung speichert die Original-Software „47.802000“ als 90°/180° |

„Fixed Location Beacon“ steht nicht hier, sondern bei den allgemeinen Einstellungen (`0x0350014E`,
im CSV auch „SateLocalKind“): 0 = GPS, 1–8 = FIX 1–8 (Runde 5: FIX 2 → 2).

Anyway schreibt bei gewähltem APRS: Rufzeichen, SSID, Symbol, Pfad `WIDE1-1,WIDE2-1`, Sendefrequenz 1, Auto TX Interval,
Bake (GPS oder FIX), FIX 1–8, Upload Text (`0x03501200`, UTF-16, mit 00 auf 0x60 Bytes aufgefüllt wie die Original-Software,
Runde 5; Anyway höchstens 40 Zeichen ASCII), Sendeleistung Hi, und nur im Kanal „APRS“ Report Type Analog und APRS RX
(Kanal-Bytes `0x35`, `0x21` Bit 5; Frequenzauswahl 0 = Sendefrequenz 1). Digitale APRS-Kanäle bleiben.
Runde 31 (29.11.2026, am Gerät umgestellt und gelesen): Menü „Upload Type“ ist das Kanalbyte `0x35` (None → 0, Sel A APRS → 1);
in den Einstellungen `0x03500000–0x03502FFF` ändert sich dabei nichts. Offen: Trotz Sel A APRS auf der Hauptseite (B, Kanal APRS)
und GPS-Fix ging keine Bake hinaus.
Runde 33 (03.12.2026, Kanäle 1–128 gelesen): „Upload Type“ gilt je Kanal; nur Kanal 0001 „APRS“ hatte Sel A APRS, das Menü
zeigte am Kanal der Hauptseite (A, Repeater) None. Anyway setzt `0x35` = 1 seither auf allen Amateurfunkkanälen mit Senden
(ohne APRS RX, ohne PMR), damit die Bake unabhängig vom eingestellten Kanal hinausgeht. Am Gerät noch zu bestätigen.
Runde 15 (am Gerät umgestellt, ausgelesen, verglichen): Einstellungen `0x1F`/`0x20` = Zone von Seite A/B (Index,
= Work_Zone1/2 der CSV) ✓, `0x2C` MainState = Hauptseite (0 = A, 1 = B) ✓, `0x16` änderte sich beim Bedienen von 1 auf 0
(unbekannt). Anyway legt bei APRS Seite B auf die Zone „APRS“, A wird Hauptseite, Dec Path B.
Runde 16 (Tasten am Gerät umgestellt): Einstellungen `0x10`/`0x11`/`0x12` = PF1/PF2/PF3 kurz ✓ (vermutlich `0x13`/`0x14`
P1/P2, `0x41`–`0x45` lang). Funktionsnummern: 2 = TX Power, 18 = Monitor, 51 = APRS Send ✓.
Die Nummern folgen der Liste in der Anleitung (Kap. 4.3: 0 Off, 1 Volt, 2 TX Power, … 18 Monitor).
Runde 19: P1/P2 kurz `0x13`/`0x14` ✓, lang PF1/PF2/PF3/P1/P2 `0x41`–`0x45` ✓. Gemessen: 4 Reverse, 10 Scan, 17 GPS Info,
29 Sub CH Hide, 48 GPS, 51 APRS Send, 56 Squelch, 59 RX NR; Rest aus der Reihenfolge (Anleitung bis 44, Programming Guide
ab GPS: 49 Ch. Name, 50 CDT Scan, 52 Analog APRS Info … 60 TX NR). Langer Druck `0x46` = Sekunden − 1, Tastensperre `0x02`
(0 manuell). Werkseinstellung: PF1 Volt, PF2 Monitor, PF3 Alarm, P1 Hauptseite, P2 VFO/MR.
Die Tasten setzt die Seite „Einstellungen“ (nicht mehr der Assistent).
Töne/Lautstärke (Auswahllisten aus Screenshots, mit Gerätewerten abgeglichen): `0x00` Tastenton, `0x39` Einschaltton,
`0x31` Talk Permit (0 aus, 1 Digital, 2 Analog, 3 beides), `0x111`/`0x36` Kanal-frei-Ton analog (aus/an) bzw. digital
(aus, Typ 1–3), `0x29`/`0x2F` SMS-/Rufton (0 aus, 1 Klingeln), `0x3B`/`0x52` Höchstlautstärke/Kopfhörer = angezeigte Zahl
(am Gerät bestätigt), `0x0F`/`0x113` Mikrofon DMR/analog (0–4 = Stufe 1–5, 5 Auto), `0x147` DRC, `0x148`/`0x149` RX/TX NR
(0 aus, 1–5).
Funkbetrieb (Reiter Other/STE/Digital, mit Werkswerten abgeglichen): `0x09`/`0x0A` Rauschsperre A/B (0 aus, 1–5), `0x08`
Raster (0 2,5 · 1 5 · 2 6,25 · 3 8,33 · 4 10 · 5 12,5 · 6 20 · 7 25 · 8 30 · 9 50 kHz), `0x04` TOT (0 aus, n = n·30 s), `0x10B`
TOT-Warnung, `0x2E` TBST (0 1000, 1 1450, 2 1750, 3 2100 Hz), `0x10C` TX Power AGC, `0x49` Digital Monitor (0 aus, 1 ein,
2 beide Slots), `0x17` STE bei CTCSS (0 aus, 1 Silent, 2 120°, 3 180°, 4 240°), `0x18` STE ohne Subton (0 aus, 1 55,2,
2 259,2 Hz), `0x106` STE-Zeit in 10 ms.
Runde 17 (Anzeige am Gerät umgestellt): `0x01` Kanalname/Frequenz (0 Name, 1 Frequenz) ✓, `0x51` Uhrzeit anzeigen
(1 an) ✓, `0xC0` Farbe der Standby-Schrift (CHG Font Color) ✓.
Farblisten (Screenshots der Original-Software, an Werkswerten bestätigt): Kanal-, Zonen- und Rufzeichenfarbe
0 Orange, 1 Rot, 2 Gelb, 3 Grün, 4 Türkis, 5 Blau, 6 Weiß; Standby-Schrift 0 Weiß, 1 Schwarz, 2 Orange, 3 Rot, 4 Gelb,
5 Grün, 6 Türkis, 7 Blau. Auto Backlight `0x27`: 0 immer, 5/10/15/20/25/30 s, 1/2/3/4/5/15/30/45/60 min (Index).
Last Caller `0x4D`: 0 aus, 1 ID, 2 Rufzeichen, 3 beides. Call Display Mode `0xAF`: 0 Talker Alias aus, 1 Rufzeichen,
2 Name. Runde 18 (mit Anyway geschrieben, am Gerät geprüft): Helligkeit `0x26` = Stufe − 1 ✓; `0x110` Bit 0/1/2 =
Kanaltyp/Zeitschlitz/CC ✓; `0xE0`/`0xE5` = Sekunden (0 = aus bzw. immer), nur in der Original-Software sichtbar. Nicht im Gerätemenü, daher noch offen: Rufzeichenfarbe, Lautstärkebalken.
Runde 20 (am Gerät umgestellt): `0x28` GPS ein/aus ✓, `0x30` Zeitzone (14 = UTC+1, 15 = UTC+2) ✓; ganze Liste (Screenshots Runde 22): 0 UTC−12 … 8 UTC−4, 9 −3:30, 10 −3, 11 −2, 12 −1, 13 UTC, 14 +1, 15 +2, 16 +3, 17 +3:30, 18 +4, 19 +4:30, 20 +5, 21 +5:30, 22 +5:45, 23 +6, 24 +7, 25 +8, 26 +8:30, 27 +9, 28 +9:30, 29 +10, 30 +10:30, 31 +11, 32 +12, 33 +13. `0x105` Satellitensysteme
(0 GPS, 1 BDS, 2 GPS+BDS, 3 GLONASS, 4 GPS+GLONASS, 5 BDS+GLONASS, 6 alle). `0x06` Einschaltanzeige (0 Standard, 1 Text,
2 eigenes Bild), Text bei `+0x900`/`+0x920` UTF-16 mit 00 aufgefüllt (Original-Software: 14 Zeichen). `0x03` automatisch
aus (0 aus, 10/30/60/120 min), `0x0B` Stromsparen (0 aus, 1 1:1, 2 2:1).


## Roaming-Einstellungen (Runde 23)

Am Gerät Roaming → Roaming Zone → ZONE ZWEI gewählt: Einstellungen `0xDB` 0 → 1 = aktive Roaming-Zone ✓ (`0x1F` Zone A hatte der
Nutzer von Hand umgeschaltet – das Roaming-Menü erscheint nur auf einer DMR-Zone). Reiter „Auto repeater“ (Werkswerte aus Screenshots): `0xDC` Repeater Check
(0 aus), `0xDD` Prüfabstand (Index, 5 = 30 s), `0xDE` Wiederholungen (Index, 2 = 3), `0xE4` Hinweis außer Reichweite
(0 aus, 1 Glocke, 2 Stimme), `0xE9` Hinweise (Index, 2 = 3), `0xE6` Auto-Roaming (an/aus), `0xDF` Startbedingung
(0 feste Zeit, 1 außer Reichweite); mit Anyway geschrieben, am Gerät bestätigt: Auto Roaming ON, Repeater Check ON, `0xBA` feste Zeit
(Index, 0 = 1 min). Kanal `0x34` Bit 2 = vom Roaming ausgenommen.

## Satelliten (`0x04A80000`, Runde 22)

Mitschnitt von „Tool → Satellite Data Update“: 25 Plätze zu je 0x200 Bytes, die Original-Software schreibt alle 25
(freie Plätze 00). +0x00 Name 8 Zeichen ASCII; +0x08 Bahndaten als Text = TLE-Zeile 1 Spalten 19–43 + Zeile 2 Spalten
9–68 (85 Zeichen), Rest bis +0x5F 00; +0x60 u32 Downlink, +0x64 u32 Uplink (10 Hz, LE); +0x68/+0x6A u16 Subton (67 Hz:
beide 1, ohne: 0 – welches Feld was bedeutet, ist bei anderen Tönen noch offen). Anyway erzeugt die Einträge byte-gleich
(Test mit CelesTrak-TLE derselben Epoche). Satellitenbetrieb in den Einstellungen: `0x14F` Sendeleistung (0 Lo … 3 Turbo),
`0x150` Rauschsperre (0 aus, 1–5), `0x151` Mindesthöhe in Grad.

## Gerätemodus (Test Mode, Runde 32)

Einstellen: ausschalten, PTT + „1“ halten, einschalten bis „TEST MODE“, Modus mit dem Drehknopf, ausschalten.
Modus „00003“ (Auslieferung) = Amateurfunk mit VFO und Menü „Chan Set“; „00000“ = erweiterte Frequenzen (z. B. Senden auf
PMR446), dann **ohne VFO und ohne „Chan Set“** (am Gerät bestätigt 29.11.2026). Jeder Moduswechsel setzt die ganze
Einstellungstabelle `0x03500000` auf Werkswerte zurück (Einstellungen, APRS, GPS-Roaming-Liste gelöscht, Einschalttext
„WELCOME ANYTONE“). Der Modus selbst steht vermutlich nicht in dieser Tabelle: Unterschiede 00000 → 00003 außer Werkswerten nur
`0x34` 1 → 0 und `0x15C` 0 → 0x55; `0x15`/`0x16` (CSV-Reihenfolge „RMV1/RMV2“) blieben 1. Weitere Modi ungeprüft.
