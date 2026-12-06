# AT-D890UV – memory layout (as of 2026-12-03)

Derived from memory dumps (FW 1.05, HW V100, variant 0x03) with known configurations (CSV export of the original
software, `d890/csv/`) and USB captures of the original software. Tools: `tools/anytone.py` (read),
`tools/d890_decode.py` (decode and compare with the CSV). "Round n" refers to the numbered test rounds on the radio.

Legend: ✓ confirmed on all examples · ? assumption, to be verified

## Reading and backup

- Read command `R`: up to **0x80 bytes** per command (0.9 ms); 0xFF gets no answer.
- Full backup (`src/lib/d890/backup.ts`, `tools/anytone.py backup`): sample 16 bytes every 256 bytes from
  `0x00440000` to `0x08000000`, then read every 64 KB block containing data in full (about 3 minutes).
  Reason: there are pages whose first 16 bytes are empty (`ff`) although data follows.
- Backup file: JSON `{"format": "anyway.d890uv.backup", "version": 1, "radio": …, "regions": [{"addr", "data" (Base64)}]}`.
- Restore (`src/lib/d890/restore.ts`; round 36, 2026-12-05: APRS interval and current channel changed, compare showed
  only `0x03500000`, written and verified, radio back on the old values ✓): first a fresh full backup of the current state
  (saved as undo file), then per main table X (`0x01000000`–`0x08000000`) compare without slot markers and write the
  used blocks of every differing table, like the original software. Never: reserve slots, firmware below
  `0x01000000`, `0x04F80000`. Unknown tables only on request. Tables that are empty in the backup cannot be emptied
  (untested). Undo files only cover their own tables.
- Comparing two backups: `tools/backup_diff.py --nur-tabellen BEFORE.json AFTER.json` (without copies).

## Writing (USB capture of the original software, round 7)

Capture `d890/runde-7-mitschnitt/mitschnitt.pcapng`, decoded with `tools/usbcap.py`.

- Sequence: `PROGRAM` → `QX\x06`, `02` → identification, then commands, finally `END` (the radio restarts).
- Write command: `W` + address (u32 BE) + length `0x10` + 16 data bytes + checksum + `06` (24 bytes).
  Checksum = sum of address, length and data, lowest byte (as in the read response).
  The radio acknowledges every command with a single `06`. The original software writes only 16 bytes per command.
- Before writing, the original software reads `0x04F80020` once (16 bytes: `ff`×8, `00`×8) – purpose unknown.
- **Only the tables at X** are written, never the copies at X ± 0x40000. The radio maintains the copies itself:
  after renaming channel 1, the new name was at X and X + 0x40000, the old one still at X − 0x40000.
- **First own write test (Anyway, `tools/anytone_write.py`):**
  - Only 2 changed blocks (`0x01000040`, `0x01000050`) written: each acknowledged with `06`, but **not applied**.
    The radio erased the reserve slot (`0x00FC0000`); the active state stayed unchanged.
  - The whole used area from the start of the table written (`0x01000000`–`0x01000780`, 120 blocks, preceded by
    `R 0x04F80020` like the original software): **applied**. Full backup afterwards: only the 8 bytes of the name
    differed.
  - Reading back in the same session still returns the old state; the new one applies only after `END` and restart.
- **Double slots:** every table X has two slots, X − 0x40000 and X + 0x40000. Reading at X shows the active one.
  Writing goes to the reserve slot (erased first); on applying, it becomes active and the previous one is erased.
  That is why the "copies" swap on every write.
- **Contacts written (Anyway):** 2,706 contacts from Austria (radioid.net), header + index + records from the start
  of the table, 15,291 blocks in ~9 s. Read back byte-identical after restart. For the test contacts of round 2,
  the encoder produces exactly the bytes from the capture (padding see "Sections").
  **Bug (round 8):** the original software then showed only 59 contacts, shifted from no. 6 on and with special
  characters – 447 contacts had texts longer than 15 characters (e.g. "Klagenfurt am Woerthersee"). Fixed by
  truncating (see "Length limit" below). Second bug (round 9): sections of 200,000 bytes, see below.
- **Rule for Anyway:** always write tables completely from their start, like the original software – never single
  blocks. The radio discards an incomplete write without damaging the active state.
- Verified: all written areas match the capture, including `0x18000000` ff. The address space therefore extends
  beyond `0x08000000`; the backup should include `0x18000000`–`0x18100000`.
- Everything in use is written, including unchanged data (round 7: 7,585 commands, 121 KB in 3.5 s).
  The data was byte-identical with the backup after round 6.
- Also written, outside our backup: `0x18000000`–`0x18000FA0` (4,000 bytes, 1 byte per channel?),
  `0x18080000` (0x80), `0x04C80000`–`0x04C83F40` (3 × 0x1F40) – all `ff`. `0x03900000` is written with 0x9C40 bytes
  (40,000) but only 0x40 are read (talk group order, see table).
- Contacts: records are written up to `0x07900110` (padded with `00`) – hence the zero bytes after the last record.
  The boot image was not written (unchanged?).
- Reading by the original software: only used areas, 16 bytes per command, 71 KB in 2.6 s. First fixed areas
  (`0x03980000` 0x4F0 bytes, `0x04F80020`, `0x18080000`, occupancy bitmaps, settings), then the used entries
  according to the bitmaps.

## Writing channels and zones (`src/lib/d890/configwrite.ts`)

The original software writes exactly the used 16-byte blocks (not `ff`) of each table, even with gaps and not
necessarily from X (channel bank 31 starts at `0x01F80F80`, capture round 7). Anyway therefore reads each affected
table completely (0x40000 bytes), modifies it and writes back all used blocks: channel banks, zone members
`0x02000000`, occupancy `0x03480000`, zone A/B in `0x03500000`, zone names `0x03600000`, talk groups `0x03A00000`
with order list `0x03900000` and lookup index `0x03F00000`. New channels: unknown bytes 0 as with channels imported
from CSV (channels 9–12), defaults CTCSS index 9, DCS `0x11`, own tone 251.1 Hz, TX CC 1. Scan lists are replaced:
one per zone with the same name (channels with "scan", at most 50; times 2.0/3.0/3.1/3.1 s, no priority), every
channel refers to the list of its first zone. **Scan lists not yet verified on the radio.**

**Slot markers (round 11):** every table slot carries `22 33 44 55` at +0x3FBF4 and `55 55 aa aa` at +0x3FFFC. The
radio sets them itself when applying; the original software never writes them, neither does Anyway. **End of talk
groups:** the original software pads the last block with `00`; the list therefore ends at the first entry with ID 0
or `ff`.

**Written to the radio (round 11, 2026-11-24):** 94 channels in 4 zones and talk group 91 from the wizard, 1,366
blocks in 6 tables; after restart all six tables byte-identical with the plan (incl. markers).
**But:** at start-up the radio reported "Program Error – Please initialize the radio". The old state from the undo
file was written back (verified byte-identical). Nothing had changed outside the six tables
(`d890/runde-11-kanaele/fehlerstand.json`). Suspicion: 51 channel names with exactly 16 characters without
terminator (never happened with the original software; contacts have at most 15 + terminator), then a possible
talk group counter. Clarification: write the same configuration via CSV with the original software and compare
(`tools/config_to_cps_csv.py`).

**Cause found (round 12, capture `d890/runde-12-cps-kanaele/`):** the occupancy bitmaps at `0x03482C40` and
`0x03482C60` had been noted the wrong way round. +0x40 are the **radio IDs**, +0x60 the scan lists. When
"switching off scan lists", Anyway had deleted all radio IDs – but every channel refers to a radio ID. The original
software wrote the same configuration (names with 16 characters are fine) and the radio started normally. With the
fix, Anyway produces the same tables from its state except for the squelch mode (from the CSV template). Also like
the original software: unused tone fields 0, channels without offset carry the transmit frequency in the offset
field.

**Confirmed (round 13, 2026-11-24):** starting from the old state (15 channels, 3 zones), Anyway wrote the 94
channels in 4 zones; the radio starts normally, zones and channels are correct, FM repeater OE2XZR 2 m reachable,
PMR channels transmit-inhibited. Channel names with 16 characters scroll on the display.

**Own DMR ID (round 14):** Anyway sets entry 0 of the radio ID list (which the channels refer to), including the
copy at +0x4000, to the ID and call sign from the wizard; further IDs stay. Channels selected on the zones are kept,
and unchanged tables are not written. Confirmed on the radio: ID visible, DMR repeater OE2XZR opens. Round 15: the
same sequence via the browser app (wizard → write → verify) successful on the radio.

## General

- **Texts** are UTF-16LE, null-terminated (channel names 16 characters = 32 bytes). ASCII only in individual
  fields (e.g. password/digit string at `0x03500940`).
- **Frequencies** are BCD, big-endian, in 10 Hz: `14 56 87 50` = 145.68750 MHz ✓
- **IDs** (talk groups, radio ID) are BCD, big-endian: `00 00 23 22` = 2322 ✓
- **Tables are at 0x80000-aligned addresses X** (0x01000000, 0x01800000, …, 0x03A00000) ✓.
  The odd 0x40000 blocks in between contain **copies**: sometimes of the table below (X + 0x40000), sometimes of
  the table above (X − 0x40000). After writing with the original software (round 1), all copies had switched
  sides, but X itself always held the current state → **always read from X**.
  The odd blocks may additionally contain outdated states (e.g. old SMS texts at 0x03140000).
  See "Double slots" above.
- When writing, the original software also changed a u16 list at `0x03500402–0x035005F3` from 0 to 1 (meaning
  unknown).
- `0x00000000–0x00413000` and `0x00440000–0x00FC0000`: firmware resources (fonts, graphics), do not touch.

## Tables (fixed addresses X, copy at X ± 0x40000)

| Address | Content | Confirmed by |
| --- | --- | --- |
| `0x01000000` | channels, 128 bytes each, in banks of 128 channels (see below) | 15/15 + 2049, 4000 ✓ |
| `0x02080000` | roaming channels (round 22), 0x40 each: RX and TX 4 bytes BCD in 10 Hz each, +0x08 colour code (16 = "No Use"), +0x09 slot (2 = "No Use"), name UTF-16 from +0x0A; occupancy `0x02084000` (bit field), zone occupancy `0x02084080` | ✓ |
| `0x02085000` | roaming zones (round 22), 0x80 each: members u8 (0-based, `ff` end) from +0, name UTF-16 from +0x40 | ✓ |
| `0x02100000` | scan lists | text + members ✓ |
| `0x03180000` | SMS templates, 0x200 bytes UTF-16 each | ✓ |
| `0x03400000` | FM broadcast, 0x40 each: 4 bytes BCD in 100 Hz, name UTF-16; occupancy `0x03402040`, scan `0x03402050` | ✓ |
| `0x03482A00` | channel occupancy: 1 bit per channel (bit 0 of byte 0 = channel 1), incl. 4001/4002 = VFO A/B | 2049, 4000 ✓ |
| `0x03500000` | general settings ("Optional Setting"), see below | 65 fields ✓ |
| `0x03501000` | APRS settings, see below; text "Enter Your Sending Text" UTF-16 at `0x03501200` | ✓ |
| `0x03500900` | power-on text line 1 (+0x20 line 2), 16 characters UTF-16 each; password ASCII at +0x40 | ✓ |
| `0x02000000` | zone members: 0x200 bytes per zone, u16 channel index (0 = channel 1), `ffff` = end | 3 zones ✓ |
| `0x03482C00` | occupancy bitmaps: zones (+0), **radio IDs (+0x40), scan lists (+0x60)** – noted the wrong way round until round 11 | ✓ round 12 |
| `0x03500400` | A channel per zone: u16 position in the member list (+0x200: B channel) | ✓ |
| `0x03600000` | zone names, 0x40 bytes each | 3 zones ✓ |
| `0x03780000` | RX group lists: u32 talk group indices (`ffffffff` = end), name at +0x100 (0x20 bytes UTF-16); list 1 always exists (factory state "Group List 1"), spacing of further lists unknown. Anyway writes only list 1 (up to 64 groups, "Hear" ticks in the wizard) and assigns it to all DMR channels. Round 37 (2026-12-06): TG 91 not ticked → silent while the hotspot carries it (RX LED green), ticked → speaker opens (RX LED cyan) ✓ | 1 list ✓ |
| `0x07000000` | digital contacts, header: u32 count, u32 end address of the records | ✓ |
| `0x07080000` | contact index, sorted by ID, 8 bytes each: u32 (BCD ID « 1), u32 offset from `0x07900000` | ✓ |
| `0x07900000` | contact records, variable length (see below) | 2 contacts ✓ |
| `0x03680000` | radio ID list, 0x40 bytes each: ID (BCD) + name UTF-16; at +0x4000 a copy of entry 0 (the original software writes both) | 2 IDs ✓ |
| `0x03700100` | status messages | "Status Message 1" |
| `0x03701000` | hot keys, 0x30 each: mode (0 Call, 1 Menu), menu item (1 SMS, 2 New SMS …) | ✓ |
| `0x03502000` | GPS roaming, 32 × 0x10: on, zone, latitude (degrees, minutes, hundredths, N/S), longitude likewise, radius in metres at +0x0C (u16, whether u32 is open; Anyway ≤ 65 km), free entries 00. Main switch "GPS Roaming": settings `0x114` (1 on) ✓ round 24; while on, the radio blocks switching the main side ("GPS Roaming working") – Anyway leaves it off by default. With GPS roaming the radio switches off side B (round 25). With overlapping circles **the first matching entry of the list** applies (rounds 29/30: two entries, Neumarkt in both, order swapped – the result follows the order, not radius or distance to the centre); a 60 km radius works (round 28); outside all circles the zone stays. Anyway therefore builds the list in order (`src/lib/gpsroaming.ts`). Key function 53 = GPS Roaming (derived) | ✓ |
| `0x03800000` | analog address book? ("Contact1" was in the copy at 0x037C1008) | text |
| `0x03880000` | AM airband, 256 × 0x40: 4 bytes BCD in 10 Hz, name UTF-16; occupancy `0x03884200` | ✓ |
| `0x03888000` | AM zones (round 21): name UTF-16 0x20 bytes, u16 A channel at +0x20, members u16 (0-based) from +0x22 with `ffff` end, +0x62–0x7F 00 (unknown); the original software stored 10 members | ✓ |
| `0x03A00000` | DMR talk groups, 200 bytes each | 13/13 ✓ |
| `0x03900000` | talk group order: u32 index per entry (LE), `ffffffff` = end; the original software always writes 0, 1, … n−1 with 0x9C40 bytes (rounds 7, 12). Round 34: Anyway had not written it when replacing the talk groups – the radio did not show all groups. Anyway now writes it too ✓ | ✓ |
| `0x03F00000` | talk group lookup index, 8 bytes each, sorted ascending by key: u32 LE (BCD ID « 1, bit 0 = 1 for group call), u32 LE position in `0x03A00000`; followed by `ff`. The radio looks up the name for an ID here (transmit, display). Round 35: Anyway had not written it – 2322 showed "Vorarlberg", 2325 "Burgenland" (positions from the old state of the original software); fixed and confirmed on the radio. Bit 0 for private calls presumably 0 (as in the contact index) | 14 ✓ |
| `0x03F80000` | boot image, 160 × 128 pixels, RGB565 big-endian, **column by column** (x outer, y inner), 0xA000 bytes without header; copy `0x03FC0000` | 20,480/20,480 pixels ✓ |

Above `0x04000000` further data follows up to about `0x07A00000` (contacts, texts with the call sign,
"CHECKING DATA…"); beyond that only `ff`. Empty, formatted 64 KB blocks carry only two markers
(+0: ten times `55`, +0x1000: `00 01 … 09`) and are skipped in the backup.

Open: NXDN tables (the original software shows no NXDN page but exports `NXSetting.CSV` with Own ID 1, Station ID
12345), areas `0x04000000–0x04F80000` and `0x06FC0000`.
`0x00FC0000` is the copy of channel bank 0 (X − 0x40000).

### Channel address

Channel n (1-based): `0x01000000 + ⌊(n−1)/128⌋ · 0x80000 + ((n−1) mod 128) · 0x80` ✓
(channel 1 → `0x01000000`, 2049 → `0x01800000`, 4000 → `0x01F80F80`, VFO A = 4001 → `0x01F81000`, VFO B = 4002).
Each bank occupies 0x4000 bytes; the 0x80000 spacing leaves room for the copy.

## Channel (128 bytes)

| Offset | Size | Content |
| --- | --- | --- |
| `0x00` | 4 | receive frequency, BCD ✓ |
| `0x04` | 4 | offset, BCD ✓ (simplex channels still carry a value, e.g. 0.1 MHz) |
| `0x08` | 1 | bits 0–1 channel type (0 analog, 1 digital, 2 A+D TX A, 3 D+A TX D) ✓ · bits 2–3 power (0 Low, 1 Mid, 2 High, 3 Turbo) ✓ · bit 4 bandwidth 25 kHz ✓ · bits 6–7 offset direction (0 none, 1 +, 2 −) ✓ |
| `0x09` | 1 | bits 0–1 decode type, bits 2–3 encode type (0 off, 1 CTCSS, 2 DCS) ✓ · bit 4 reverse ✓ · bit 5 PTT prohibit ✓ · bit 6 call confirmation ✓ · bit 7 talk around ✓ |
| `0x0A` | 1 | CTCSS encode, index in the standard tone list (9 = 88.5 Hz) ✓ |
| `0x0B` | 1 | CTCSS decode, index ✓ |
| `0x0C` | 2 | DCS encode (LE): code as octal digits, + 0x200 = inverted (`0x3EC` = D754I) ✓ |
| `0x0E` | 2 | DCS decode (LE), `0x13` = D023N ✓ |
| `0x10` | 2 | custom CTCSS tone in 0.1 Hz (LE), 1318 = 131.8 Hz ✓ |
| `0x14` | 4 | talk group: index in the table `0x03A00000` (LE) ✓ |
| `0x19` | 1 | bits 0–1 PTT ID (0 Off, 1 Start, 2 End) ✓ · bit 4 squelch mode CTCSS/DCS ✓ |
| `0x1A` | 1 | bits 0–1 busy lock (analog: 0 Off, 1 Different CDT, 2 Channel Free; digital: 0 Always) ✓ · bits 4–5 optional signal (1 = DTMF) ✓ |
| `0x1B` | 1 | scan list, index (`ff` = none) ✓ |
| `0x1C` | 1 | RX group list, index (`ff` = none) ✓ |
| `0x20` | 1 | RX colour code ✓ |
| `0x21` | 1 | bit 0 time slot (0 = TS1, 1 = TS2) ✓ · bit 2 double slot/DCDM ✓ · bit 5 APRS RX ✓ · bit 7 work alone ✓ |
| `0x34` | 1 | bit 1 DMR direct (not via repeater) ✓ · bit 2 exclude from roaming ✓ · bit 3 ? (set on channels 1–8) · bit 4 auto scan ✓ · bit 5 idle TX ✓ |
| `0x35` | 1 | APRS report type (0 Off, 1 Analog; round 1: channel 13) ✓ = radio menu APRS → "Upload Type" (None / Sel A APRS) of the current channel ✓ round 31 |
| `0x39` | 1 | correct frequency in 10 Hz (5 = 50 Hz) ✓ |
| `0x3B` | 1 | bit 2 SMS forbid ✓ · bit 3 analog APRS mute (round 1: channel 14) |
| `0x43` | 1 | TX colour code ✓ |
| `0x44` | 32 | name, UTF-16LE ✓ |

Busy lock "Off" (analog) and "Always" (digital) are the same value 0; the meaning depends on the channel type.

DMR mode: 0x34 bit 1 = 0 → repeater; bit 1 = 1 → simplex, additionally 0x21 bit 2 = 1 → double slot (DCDM) ✓.
The CSV export has the columns "DMR MODE" (0 simplex, 1 repeater, 2 double slot), "Idle TX" (= 0x34 bit 1) and
"Digital Duplex" (= 0x21 bit 2) for this; the "Idle TX" checkbox of the UI appears in the CSV as `idle_tx`.

Quirks of the original software when writing: for every edited channel that is not purely analog, it sets the
bandwidth to 12.5 kHz. Reverse and talk around are mutually exclusive. For analog channels it changes "DMR MODE" and
"2TONE Decode" in the CSV export without anything changing in memory.

## DMR talk group (200 bytes)

| Offset | Size | Content |
| --- | --- | --- |
| `0x00` | 1 | call type (1 = group call, 0 = private call) |
| `0x01` | 1 | call alert? |
| `0x02` | 4 | ID, BCD ✓ |
| `0x06` | … | name, UTF-16LE ✓ |

## Scan list (0x200 bytes each from `0x02100000`)

From +0xF8 to +0x1FF the original software writes 00 (round 22), before that `ff` after the members.

| Offset | Content |
| --- | --- |
| `0x00` | scan mode (0 = Off; further values unknown) |
| `0x01` | priority channel select (0 Off, 1 = Select1) ✓ |
| `0x02` | u16 priority channel 1: channel number (1-based), `ffff` = Off ✓ |
| `0x04` | u16 priority channel 2 ✓ |
| `0x06` | u16 look back time A in 0.1 s ✓ |
| `0x08` | u16 look back time B in 0.1 s ✓ |
| `0x0A` | u16 dropout delay in 0.1 s ✓ |
| `0x0C` | u16 dwell time in 0.1 s ✓ |
| `0x0E` | name, UTF-16LE ✓ |
| `0x30` | members as u16 channel indices (0 = channel 1), `ffff` = end ✓ |

Revert channel was "Selected" in both examples; location still unknown.

## Digital contact (variable length from `0x07900000`)

| Offset | Content |
| --- | --- |
| `0x00` | call type (0 = private call; group call still open) |
| `0x01` | call alert (0 = none) |
| `0x02` | ID, BCD (4 bytes) ✓ |
| `0x06` | six null-terminated UTF-16 texts: name, city, call sign, state, country, remark ✓ |

The records follow each other without gaps. When writing, header, index (sorted by ID) and records must match.
For the two contacts of round 2, `src/lib/d890/contacts.ts` produces byte-for-byte the same areas as the original
software.

Open: after the last record (end `0x07900070`) there are zero bytes up to `0x07900110`, only then `ff`.
Also open: the lowest bit of the index key (group call? – in the talk group lookup index it marks group calls), the
maximum number of contacts, how the tables continue with large lists (the index has room for 917,504 entries up to
`0x07900000`; where the records grow beyond `0x08000000` is unverified).

**Length limit (round 8, `d890/runde-8/`):** every text at most **15 UTF-16 characters** + null terminator.
When reading out, the original software reads the records *one after another* (not via the index) and at most 16
units per text. If the terminator is missing, it shows the field empty, reads the rest as the next field, and the
record ends 2 bytes too early – the next one then starts with a wrong ID ("232") and a special character before the
name. A simulation of this reading rule matches its CSV export (45 of 59 lines exactly, the rest except for single
characters). It shows the call sign with at most 8 characters; Anyway therefore truncates it to 8, all other texts
to 15. Whether the radio itself reads via the index is open.

**Sections (rounds 9 and 10, `d890/runde-9/`, `d890/runde-10/`):**
- Records in sections of **200,000 bytes** (0x30D40) at `0x07900000`, `0x07980000`, … (spacing 0x80000),
  continuing beyond `0x08000000` without anything special (Europe: up to `0x0918DC80`).
- Index in sections of **256,000 bytes = 32,000 entries** at `0x07080000`, `0x07100000`, …; 16 sections
  (500,000 contacts, the maximum according to the manual) end exactly before `0x07900000`.
- Index offsets count continuously across all data sections; a record may cross a section boundary.
  The header contains the real memory address of the end.
- Padding at the end: `00` up to the next 16-byte boundary + 0xA0 (rounds 2 and 10; in round 9 the original
  software padded differently from its incomplete state).
- Verified: for 116,236 European contacts Anyway produces exactly the 674,147 blocks the original software wrote
  (capture round 10).

## Boot image (`0x03F80000`)

Shown when "StartDspSet" (setting `0x06`) is 2 = own picture. Pixel (x, y) is at `(x · 128 + y) · 2`, value
`RRRRRGGG GGGBBBBB` (big-endian). The original software truncates when converting (no rounding, no dithering).
Encoding: `src/lib/d890/bootimage.ts`.

According to the manual, "Start Display" has three values: AnyTone picture, text, own picture ("Customer's Pic") –
on the radio under Menu → Settings → Radio Set → Display Func → Start Display. The original software does not write
the picture during normal upload but separately (Tool → Boot Image); this has not been captured yet. The table
contains only the picture (followed by `ff`). Anyway therefore writes the whole 0xA000 bytes from `0x03F80000`
according to the general rule (page "Startbild"). **Confirmed on the radio (2026-11-24):** test picture read back
byte-identical after restart and shown correctly at power-on. `StartDspSet` = 2 is "Customer's Pic".
The original software also knows two standby background pictures (Tool → Standby BK Picture1/2), location unknown.

## General settings (`0x03500000`)

Determined in rounds 3 and 4. The order roughly follows the columns of `OptionalSetting.CSV`, but not throughout.
The confirmed single-byte fields (value = CSV value) are in `src/lib/d890/settings.ts` (`SETTING_BYTES`, plus
`SETTING_BYTES_MINUS_ONE` for the auto repeater selection, stored = CSV − 1). A test checks all of them against the
CSV exports of both rounds.

Caution: the CSV export before round 3 contained 0 for almost all fields although the radio had other values.
It is only usable as "before" if the settings were changed once in the original software beforehand.

| Offset | Content |
| --- | --- |
| `0x58`, `0x5C` | VFO scan UHF from/to, u32 LE in 10 Hz ✓ |
| `0x60`, `0x64` | VFO scan VHF from/to ✓ |
| `0x72` | alert tone 1: 5 × u16 frequency (Hz), then 5 × u16 duration (10 ms) ✓ |
| `0x86`, `0x9A` | alert tones 2 and 3 ✓ |
| `0xC4`–`0xD3` | auto repeater 1: VHF from/to, UHF from/to (u32, 10 Hz) ✓ |
| `0xF4`–`0x103` | auto repeater 2: VHF from/to, UHF from/to ✓ |
| `0x116`, `0x12A` | alert tones 4 and 5 ✓ (round 4) |
| `0x6F`, `0x70` | presumably PriZoneA/B (Work_Zone1/2 are at `0x1F`/`0x20`) |
| `0xB1` | Bluetooth (CSV "BlueToothOn"): 0 off, 1 on, 2 KISS TNC – rounds 3/4 = 1 as in the CSV, on 2026-11-29 = 2; `0xB2`/`0xB3` presumably BT + internal microphone/speaker, `0xB5` MeasurePeriod, `0xB6`/`0xB7` BT microphone/speaker level (values as in the CSV). Still to be confirmed on the radio |

Changed bytes without a CSV counterpart, presumably settings not contained in the CSV export (key assignment from
"Key Function"?): `0x10`–`0x14` (round 4 each +1 to +3), `0x1B`, `0x34`, `0x41`–`0x45`, `0x4A`–`0x4C`, `0x4E`,
`0xBE`, `0xC0`, `0xC1`, `0xC3`, `0x10F` (ApoKind or SmsFormat), `0x114`, `0x13E`, `0x143`, `0x158`, `0x15A`, `0x15B`.
Not found: RMV1/RMV2, PriZoneA/B (Work_Zone1/2 = `0x1F`/`0x20`, round 15), DigiMoniCc/Id, comVersion, CurWxChan,
Ext_Opt1, ZoneBarsEn, ApoKind/SmsFormat (one of them), StartTestGps, WorkCharDisColour, bkpic, VcallRpheader.
The APRS transmit frequency is not here (according to the original software it is under APRS, round 5).

## APRS (`0x03501000`)

Determined in round 5, values according to `APRS.CSV`; decoder `src/lib/d890/aprs.ts`.

| Offset | Content |
| --- | --- |
| `0x00` | dec path: 0 = path A, 1 = path B ✓ (round 15) |
| `0x0A` | manual TX interval in s ✓ |
| `0x0C` | CPS "APRS TX Tone": 1 = beacon is sent (and heard on the speaker), 0 = no beacon at all (round 35, presumably; 0 in the early rounds without a working beacon, 1 after the reset in round 32) |
| `0x0D` | upload beacon: 0 GPS, 1 fixed position ✓ (round 22; which FIX: settings `0x14E`) |
| `0x0B` | auto TX interval, index n = 45 + 15·n seconds (round 5: 120 s → 5; formula as for other AnyTone models, 600 s → 37 still to be checked on the radio) |
| `0x0E`–`0x15` | fixed position: latitude degrees, minutes, hundredths of minutes, N/S; longitude likewise, E/W ✓ |
| `0x16` | TOCALL, 6 characters ASCII ("APAT81"), `0x1C` TOCALL SSID ✓ |
| `0x1D` | own call sign, 6 characters ASCII, `0x23` SSID ✓ |
| `0x24` | digipeater path ASCII, up to `0x38` ✓ |
| `0x39`, `0x3A` | symbol table and symbol (ASCII) ✓ |
| `0x3B` | transmit power (0 Lo, 1 Mi, 2 Hi, 3 Turbo as in the channel; 0 ✓, rest assumed) |
| `0x3C` | 0x14 – transmit delay or prewave (200 ms each)? |
| `0x40` | digital APRS channels 1–8: u16 channel index (0 = channel 1, 4000 = VFO A) ✓ |
| `0x50` | talk groups 1–8, 4 bytes BCD each ✓ |
| `0x79` | slot of channel 1 (further ones presumably following) ✓ |
| `0xAC` | analog transmit frequencies 1–8, 4 bytes BCD in 10 Hz each ✓ |
| `0xCD` | positions "FIX 2"–"FIX 8": eight fields of 7 bytes each side by side (latitude degrees `0xCD`, minutes `0xD4`, hundredths `0xDB`, N/S `0xE2`, longitude degrees `0xE9`, minutes `0xF0`, hundredths `0xF7`, E/W `0xFE`). Decimal degrees are rounded to hundredths of minutes (47.802 → 47°48.12′) ✓. With German locale settings, the original software stores "47.802000" as 90°/180° |

"Fixed Location Beacon" is not here but in the general settings (`0x0350014E`, in the CSV also "SateLocalKind"):
0 = GPS, 1–8 = FIX 1–8 (round 5: FIX 2 → 2).

When APRS is selected, Anyway writes: call sign, SSID, symbol, path `WIDE1-1,WIDE2-1`, transmit frequency 1, auto TX
interval, beacon (GPS or FIX), FIX 1–8, upload text (`0x03501200`, UTF-16, padded with 00 to 0x60 bytes like the
original software, round 5; Anyway at most 40 ASCII characters), transmit power Hi, and on channel "APRS" APRS RX
(channel byte `0x21` bit 5; frequency selection 0 = transmit frequency 1). Digital APRS channels stay.
Round 31 (2026-11-29, changed on the radio and read): the menu "Upload Type" is channel byte `0x35` (None → 0,
Sel A APRS → 1); nothing changes in the settings `0x03500000–0x03502FFF`.
Round 33 (2026-12-03, channels 1–128 read): "Upload Type" applies per channel; only channel 0001 "APRS" had
Sel A APRS, the menu showed None on the channel of the main side (A, repeater). Since then Anyway sets `0x35` = 1 on
all amateur radio channels that may transmit (except PMR), so the beacon goes out regardless of the selected
channel. Confirmed on the radio (beacons go out with analog and digital repeaters on side A).
Round 15 (changed on the radio, read out, compared): settings `0x1F`/`0x20` = zone of side A/B (index,
= Work_Zone1/2 of the CSV) ✓, `0x2C` MainState = main side (0 = A, 1 = B) ✓, `0x16` changed from 1 to 0 during
operation (unknown). With APRS, Anyway puts side B on the zone "APRS", A becomes the main side, dec path B.
Round 16 (keys changed on the radio): settings `0x10`/`0x11`/`0x12` = PF1/PF2/PF3 short ✓ (presumably `0x13`/`0x14`
P1/P2, `0x41`–`0x45` long). Function numbers: 2 = TX Power, 18 = Monitor, 51 = APRS Send ✓.
The numbers follow the list in the manual (chap. 4.3: 0 Off, 1 Volt, 2 TX Power, … 18 Monitor).
Round 19: P1/P2 short `0x13`/`0x14` ✓, long PF1/PF2/PF3/P1/P2 `0x41`–`0x45` ✓. Measured: 4 Reverse, 10 Scan,
17 GPS Info, 29 Sub CH Hide, 48 GPS, 51 APRS Send, 56 Squelch, 59 RX NR; the rest from the order (manual up to 44,
programming guide from GPS on: 49 Ch. Name, 50 CDT Scan, 52 Analog APRS Info … 60 TX NR). Long press `0x46` =
seconds − 1, key lock `0x02` (0 manual). Factory setting: PF1 Volt, PF2 Monitor, PF3 Alarm, P1 main side, P2 VFO/MR.
The keys are set on the page "Einstellungen" (no longer by the wizard).
Tones/volume (option lists from screenshots, matched with radio values): `0x00` key tone, `0x39` power-on tone,
`0x31` talk permit (0 off, 1 digital, 2 analog, 3 both), `0x111`/`0x36` channel idle tone analog (off/on) or digital
(off, type 1–3), `0x29`/`0x2F` SMS/call tone (0 off, 1 ring), `0x3B`/`0x52` maximum volume/headphones = displayed
number (confirmed on the radio), `0x0F`/`0x113` microphone DMR/analog (0–4 = level 1–5, 5 auto), `0x147` DRC,
`0x148`/`0x149` RX/TX NR (0 off, 1–5).
Operation (tabs Other/STE/Digital, matched with factory values): `0x09`/`0x0A` squelch A/B (0 off, 1–5), `0x08`
step (0 2.5 · 1 5 · 2 6.25 · 3 8.33 · 4 10 · 5 12.5 · 6 20 · 7 25 · 8 30 · 9 50 kHz), `0x04` TOT (0 off,
n = n·30 s), `0x10B` TOT warning, `0x2E` TBST (0 1000, 1 1450, 2 1750, 3 2100 Hz), `0x10C` TX power AGC, `0x49`
digital monitor (0 off, 1 on, 2 both slots), `0x17` STE with CTCSS (0 off, 1 silent, 2 120°, 3 180°, 4 240°),
`0x18` STE without subtone (0 off, 1 55.2, 2 259.2 Hz), `0x106` STE time in 10 ms.
Round 17 (display changed on the radio): `0x01` channel name/frequency (0 name, 1 frequency) ✓, `0x51` show time
(1 on) ✓, `0xC0` colour of the standby font (CHG Font Color) ✓.
Colour lists (screenshots of the original software, confirmed with factory values): channel, zone and call sign
colour 0 orange, 1 red, 2 yellow, 3 green, 4 cyan, 5 blue, 6 white; standby font 0 white, 1 black, 2 orange, 3 red,
4 yellow, 5 green, 6 cyan, 7 blue. Auto backlight `0x27`: 0 always, 5/10/15/20/25/30 s, 1/2/3/4/5/15/30/45/60 min
(index). Last caller `0x4D`: 0 off, 1 ID, 2 call sign, 3 both. Call display mode `0xAF`: 0 talker alias off, 1 call
sign, 2 name. Round 18 (written with Anyway, checked on the radio): brightness `0x26` = level − 1 ✓; `0x110`
bit 0/1/2 = channel type/time slot/CC ✓; `0xE0`/`0xE5` = seconds (0 = off or always), only visible in the original
software. Not in the radio menu, therefore still open: volume bar.
Round 34 (2026-12-04, changed in the original software, read before/after): `0xBC` call sign colour ("Call Sign
Display Color", colour list as for channel names; factory 1 = red) ✓.
Round 20 (changed on the radio): `0x28` GPS on/off ✓, `0x30` time zone (14 = UTC+1, 15 = UTC+2) ✓; full list
(screenshots round 22): 0 UTC−12 … 8 UTC−4, 9 −3:30, 10 −3, 11 −2, 12 −1, 13 UTC, 14 +1, 15 +2, 16 +3, 17 +3:30,
18 +4, 19 +4:30, 20 +5, 21 +5:30, 22 +5:45, 23 +6, 24 +7, 25 +8, 26 +8:30, 27 +9, 28 +9:30, 29 +10, 30 +10:30,
31 +11, 32 +12, 33 +13. `0x105` satellite systems (0 GPS, 1 BDS, 2 GPS+BDS, 3 GLONASS, 4 GPS+GLONASS,
5 BDS+GLONASS, 6 all). `0x06` power-on display (0 default, 1 text, 2 own picture), text at `+0x900`/`+0x920` UTF-16
padded with 00 (original software: 14 characters). `0x03` auto power off (0 off, 10/30/60/120 min), `0x0B` power
save (0 off, 1 1:1, 2 2:1).

## Roaming settings (round 23)

On the radio, Roaming → Roaming Zone → ZONE ZWEI selected: settings `0xDB` 0 → 1 = active roaming zone ✓ (`0x1F`
zone A had been switched by hand – the roaming menu only appears on a DMR zone). Tab "Auto repeater" (factory
values from screenshots): `0xDC` repeater check (0 off), `0xDD` check interval (index, 5 = 30 s), `0xDE` retries
(index, 2 = 3), `0xE4` out-of-range notice (0 off, 1 bell, 2 voice), `0xE9` notices (index, 2 = 3), `0xE6` auto
roaming (on/off), `0xDF` start condition (0 fixed time, 1 out of range); written with Anyway, confirmed on the radio:
auto roaming ON, repeater check ON, `0xBA` fixed time (index, 0 = 1 min). Channel `0x34` bit 2 = excluded from
roaming.

## Satellites (`0x04A80000`, round 22)

Capture of "Tool → Satellite Data Update": 25 slots of 0x200 bytes each; the original software writes all 25
(free slots 00). +0x00 name 8 characters ASCII; +0x08 orbital data as text = TLE line 1 columns 19–43 + line 2
columns 9–68 (85 characters), rest up to +0x5F 00; +0x60 u32 downlink, +0x64 u32 uplink (10 Hz, LE); +0x68/+0x6A u16
subtone (67 Hz: both 1, none: 0 – which field means what is still open for other tones). Anyway produces the entries
byte-identically (test with CelesTrak TLE of the same epoch). Satellite operation in the settings: `0x14F` transmit
power (0 Lo … 3 Turbo), `0x150` squelch (0 off, 1–5), `0x151` minimum elevation in degrees.

## Device mode (test mode, round 32)

Setting: switch off, hold PTT + "1", switch on until "TEST MODE", select the mode with the knob, switch off.
Mode "00003" (as delivered) = amateur radio with VFO and menu "Chan Set"; "00000" = extended frequencies (e.g.
transmitting on PMR446), then **without VFO and without "Chan Set"** (confirmed on the radio 2026-11-29). Every mode
change resets the whole settings table `0x03500000` to factory values (settings, APRS, GPS roaming list deleted,
power-on text "WELCOME ANYTONE"). The mode itself is presumably not stored in this table: differences 00000 → 00003
apart from factory values only `0x34` 1 → 0 and `0x15C` 0 → 0x55; `0x15`/`0x16` (CSV order "RMV1/RMV2") stayed 1.
Further modes unverified.
