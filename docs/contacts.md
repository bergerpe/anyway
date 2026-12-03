# Contacts from radioid.net

Source: <https://radioid.net/data-access-guide> (as of 2026-11-23). The key rules and what they mean for Anyway:

| radioid.net rule | Implementation in Anyway |
| --- | --- |
| Do not embed tokens in browser bundles, public repos or downloads | Anyway contains no token and never queries radioid.net itself |
| Redistribution only by agreement | Anyway ships no contact list; users download `user.csv` themselves |
| A personal key is only for your own radio or a private project, not for software for others | Anyway uses no key at all. If an API key is ever needed, register as a "community" application (free) |
| Credit the source: "Callsign data from RadioID.net" with a link | shown in the contact selection (`RADIOID_ATTRIBUTION`) |
| Regenerated daily from 05:00 UTC | note in the app: download the list again when needed |
| No paging through the API as a substitute for the dump | selection only from `user.csv`; "last heard" is not in the dump and is not offered |
| Keep DMR and NXDN IDs separate (`nxdn.csv`) | NXDN only once the radio supports it |

## Flow in the app

1. Link to the download page (`https://radioid.net/database/dumps`) or directly to `user.csv`.
2. Choose the file; it is read only in the browser.
3. Selection by region (first digit of the DMR ID), country or call sign prefix; shows count and memory required.
   The country list is ordered by distance from the location entered in the wizard; your own country (recognised
   by your own call sign in the list) is always at the top. "The nearest countries up to N contacts" takes whole
   countries in order until the next one no longer fits.

   Country locations: `src/lib/contacts/countries.ts`, with several points (large cities) for bigger countries so
   that neighbours are ordered correctly. Example from Salzburg: Austria, Germany (112 km, Munich), Czechia, Italy,
   Slovenia, Liechtenstein, Switzerland, Croatia, Slovakia, Hungary, France …
   Up to 50,000 contacts: Austria to Poland (13 countries).
4. Write to the radio.

Order of magnitude (2026-11-23): 318,000 IDs, ~29 MB in the radio's format; Europe ~116,000 IDs, ~10 MB.
