# CHIRP CSV

Common import format for analogue radios. Read by CHIRP (File › Open or Import, then copy to the radio's image),
Ferrite Console (File › Import CHIRP / RepeaterBook…) and Spark Studio (Channels, since Studio 0.1.6 according to its
changelog). Replaces the former Spark Studio backup export: the RT-950 PRO firmwares change too quickly for a format of
their own.

Source: CHIRP `chirp/chirp_common.py` (`Memory.CSV_FORMAT`, `to_csv`) and `chirp/drivers/generic_csv.py`.

- Comma separated, 21 columns, header row required; `Location` from 1.
- `Frequency`, `Offset` in MHz with six decimals. `Duplex` empty, `+`, `-`, `split` (offset = transmit frequency), `off` (receive only).
- `Tone` empty, `Tone`, `TSQL`, `DTCS`, `Cross` (with `CrossMode`, e.g. `Tone->DTCS`, `->Tone`); `rToneFreq` is sent, `cToneFreq` heard.
- `DtcsPolarity` transmit then receive, `N` or `R`. `Mode` `FM` (25 kHz) or `NFM`. `Skip` `S` = not scanned.
- `Power` in watts (`5.0W`); an empty value makes CHIRP reject the row.
- No groups, zones or banks: Anyway writes one file with all channels and one per group, the group name is in `Comment`.

Import into Ferrite Console tested by the user (2026-12-30), Spark Studio not yet.

Limits used: 999 channels (SPARK; Ferrite 4000), 256 per group (Ferrite), names of 12 characters (SPARK display).
CHIRP shortens names further if the radio needs it.
