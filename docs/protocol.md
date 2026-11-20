# AT-D890UV – Kabelprotokoll (Stand 2026-11-20)

Gerät: USB `0483:5740` „STM32 Virtual ComPort“, Linux-Treiber `cdc_acm` → `/dev/ttyACM0`.
Baudrate egal (USB-CDC).

## Bestätigt am Gerät

| Befehl | Antwort | Bedeutung |
| --- | --- | --- |
| `PROGRAM` | `51 58 06` (`QX` ACK) | Programmiermodus |
| `02` | `49 "D890UV" 00 03 "V100" 00 00 06` (16 B) | Kennung: Modell, Variante `0x03`, HW V100 |
| `R` addr(4, BE) len(1)=`10` | `W` addr len data[16] csum `06` (24 B) | 16 Byte lesen, ~0,4 ms/Block |
| `END` | `06` | Programmiermodus verlassen |

- `csum = (Summe der Adress- und Längenbytes + Datenbytes) & 0xFF` – stimmt bei allen Lesungen.
- **Nach `END` startet das Gerät neu**: USB trennt sich und meldet sich nach 1–16 s neu an.
  Mehrere Lesungen deshalb in einer Sitzung erledigen.
- Lesen ist über den ganzen Bereich `0x00000000–0x04000000` möglich, ohne Fehler.

## Speicher (Grobscan, 1 Block je 4 KB, `d890/scan-4k.tsv`)

- `0x00000000–0x00413000`: Firmware-Ressourcen (Schriften/Bitmaps, z. B. `0x000F0000`, `0x00400000`).
- `0x00440000–0x00FC0000`: alle `0x40000` ein Block mit Kopf `55 55 …` (Zweck unklar).
- `0x00FC0000` = `0x01000000` (gleicher Inhalt, beginnt mit `43 55 25 00`).
- `0x02940000…`: Tabelle mit fortlaufenden Nummern (1, 2, 3, …) in Einträgen zu 16 Byte.
- Weitere belegte Bereiche zwischen `0x01F40000` und `0x03FCA000`.
- **Abweichend vom D878UV**: bei `0x00800000` (Kanäle) und `0x02500000` (Einstellungen) liegt hier nichts.

## Offen

- Welche Adressen gehören zum Codeplug? → USB-Mitschnitt der Original-Software beim Lesen.
- Schreibbefehl (beim D878UV `W` addr len data csum → `06`): noch nicht verwendet.
- Firmware-Update-Protokoll (Bootloader).
