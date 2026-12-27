# Spark Studio channel backup (`.spkbackup`)

Decoded 2026-12-15 from Spark Studio 0.1.4, firmware SPARK-20261213-R1.5.1, RT-950 PRO.
Samples: channel backups from Spark Studio (not in the repository).

## File

JSON, keys in this order: `format` ("spark-studio-backup"), `version` (1), `scope` ("channel-fields"),
`createdAt` (ISO time), `channelCount` (999), `channels` (array of 999), `checksum`.

`checksum = {"algorithm":"SHA-256","value": sha256(JSON.stringify(object without checksum))}`
(compact JSON, no spaces, same key order). Verified on all three samples.

## Channel

| Field | Values |
|---|---|
| `number` | 1–999 |
| `programmed` | false → all other fields null, `name` "", `banks` "" |
| `name` | text, up to 30 characters in Spark Studio; the radio's standard view shows 12 |
| `rxHz`, `txHz` | integer Hz |
| `rxTone`, `txTone` | 0 = off; CTCSS = Hz × 10 (885 = 88.5 Hz); DCS normal = 0x8000 + code as octal digits (023 → 0x8013); DCS inverted = 0xC000 + code (023 I → 0xC013) |
| `modulation` | 0 = FM (others unknown) |
| `bandwidth` | 0 = 25 kHz (FM), 1 = 12.5 kHz (NFM) |
| `power` | MIN = 8, LOW = 3, HIGH = 5, MAX = 6; TX Off, BLISKO, VLOW, MID unknown |
| `banks` | "" = no group, "#1" … "#12"; a channel can be in one group only |
| `scan` | boolean |
| `icon` | 0 = none, 1–16 in dropdown order: Plane, Car, Boat, Train, Repeater, Satellite, Weather, Emergency, Home, Mountain, Truck, Helicopter, Portable, Digital, Favorite, Work |

## Groups

12 groups, names up to 12 ASCII characters. Names are **not** in the backup; they are set in Spark
Studio's "Group names" table and sent to the radio from there.
