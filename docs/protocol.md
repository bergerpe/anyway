# AT-D890UV – cable protocol (as of 2026-11-20)

Device: USB `0483:5740` "STM32 Virtual ComPort", Linux driver `cdc_acm` → `/dev/ttyACM0`.
Baud rate does not matter (USB CDC).

## Confirmed on the radio

| Command | Response | Meaning |
| --- | --- | --- |
| `PROGRAM` | `51 58 06` (`QX` ACK) | programming mode |
| `02` | `49 "D890UV" 00 03 "V100" 00 00 06` (16 B) | identification: model, variant `0x03`, HW V100 |
| `R` addr(4, BE) len(1)=`10` | `W` addr len data[16] csum `06` (24 B) | read 16 bytes, ~0.4 ms/block |
| `END` | `06` | leave programming mode |

- `csum = (sum of address and length bytes + data bytes) & 0xFF` – correct for all reads.
- **After `END` the radio restarts**: USB disconnects and re-enumerates after 1–16 s.
  Do several reads in one session for that reason.
- Reading works over the whole range `0x00000000–0x04000000` without errors.

## Memory (coarse scan, 1 block per 4 KB, `d890/scan-4k.tsv`)

- `0x00000000–0x00413000`: firmware resources (fonts/bitmaps, e.g. `0x000F0000`, `0x00400000`).
- `0x00440000–0x00FC0000`: one block every `0x40000` with header `55 55 …` (purpose unknown).
- `0x00FC0000` = `0x01000000` (same content, starts with `43 55 25 00`).
- `0x02940000…`: table with consecutive numbers (1, 2, 3, …) in 16-byte entries.
- Further used areas between `0x01F40000` and `0x03FCA000`.
- **Different from the D878UV**: nothing at `0x00800000` (channels) and `0x02500000` (settings).

Writing (`W` addr len data csum → `06`) and the full memory layout are described in [memory-map.md](memory-map.md).

## Open

- Firmware update protocol (bootloader).
