# Icom ID-52 PLUS / ID-50: CSV files on the microSD card

Taken from the radio's own export (ID-52 PLUS, 2026-12-15) and the advanced manuals (section 2
"Using a microSD card", section 5 "D-STAR operation", section 9 "Memory operation"). An export from an ID-50 (2026-12-30)
has the same columns, separators and folders (`ID-50/Csv/…`).

Common: `;` separated, decimal comma, CRLF, ASCII (no umlauts), header row. File names must be shorter than
24 characters, otherwise the radio does not list them. Import: MENU › SET › SD Card › Import/Export › Import, then
restart the radio. An import replaces the whole memory (memory channels or repeater list).

## Memory channels (`<radio>/Csv/MemoryCh/`)

20 columns: `Group No;Group Name;CH No;Name;Frequency;Dup;Offset;TS;Mode;SKIP;TONE;Repeater Tone;TSQL Frequency;
DTCS Code;DTCS Polarity;DV SQL;DV CSQL Code;Your Call Sign;RPT1 Call Sign;RPT2 Call Sign`

- Groups 00–99, channels 00–99 per group; ID-52 PLUS 1000, ID-50 500 channels in total.
- Name and group name up to 16 characters.
- `Frequency` `145,687500`; `Dup` `OFF` / `DUP-` / `DUP+`; `Offset` `0,600000`; `TS` `12,5kHz`.
- `Mode` `FM`, `FM-N`, `DV`; `SKIP` `OFF` / `SKIP`.
- `TONE` `OFF`, `TONE`, `TSQL`, `TONE(T)/TSQL(R)`, `DTCS`; tones as `88,5Hz`; `DTCS Code` `023`, polarity `BOTH N`.
- D-STAR (`DV`): `Your Call Sign` `CQCQCQ`, `RPT1` = repeater call padded to 7 + module (`OE2XZR C`), `RPT2` = gateway
  (`OE2XZR G`). Module: 2 m C, 70 cm B, 23 cm A. DV simplex: RPT1/RPT2 empty. In DV rows the tone and DTCS columns are
  empty, `DV SQL` is `OFF` and `DV CSQL Code` `0` (seen in the export of an ID-50; import on the radio not yet confirmed).

## Repeater list (`<radio>/Csv/RptList/`)

17 columns: `Group No;Group Name;Name;Sub Name;Repeater Call Sign;Gateway Call Sign;Frequency;Dup;Offset;Mode;TONE;
Repeater Tone;RPT1USE;Position;Latitude;Longitude;UTC Offset`

- Up to 2500 entries in 50 groups (`Group No` 1–50, without leading zero). Name 16, sub name 8 characters.
- `Mode` `DV` (repeater call `OE3XDA C`, gateway `OE3XDA G`) or `FM` (repeater call = call sign, no gateway).
- `TONE` `OFF` / `TONE` / `TSQL`; `RPT1USE` `YES` / `NO`; `Position` `Exact` / `Approximate` / `None`;
  coordinates `48,034267`; `UTC Offset` `+1:00`.
- DR mode: "Near Repeater" lists the 20 nearest DV and 20 nearest FM repeaters within 160 km, from GPS or the last
  position. Entries without position (hotspot, DV simplex) are chosen from their group.
