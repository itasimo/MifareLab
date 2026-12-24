# MifareLab

MifareLab is a desktop app for viewing, analyzing, comparing and converting MIFARE and NTAG card dumps. It is built with Tauri 2 and React.

It works on files only: it does not read cards or recover keys.

## Features

- **Guide**: press **?** next to any block, field or title to learn what it is and what it defines. The Guide page covers everything from how NFC works to each lock bit, for beginners and as a refresher
- **Examples**: 15 ready-made examples with invented data, covering every file format and every card
- **Tutorial**: the first time you open a file format or a card type, a lesson explains it step by step on your own file
- **View**: hex and ASCII, sector by sector. Click a byte to edit it: check bytes, value block copies, inverted access bits and the directory checksum are updated for you
- **Analyze**: colored fields that explain themselves, decoded value blocks, and what each key can do with every block. You can name byte ranges with colored markers, also one inside another, which are saved per card
- **Content**: lock and configuration bits, NDEF data (links, text, Wi-Fi), the MIFARE Application Directory, and a key list for Proxmark3 or MIFARE Classic Tool
- **Diff**: compare up to 4 dumps side by side, with equal values in the same color, and find balances, counters, dates and checksums
- **Access bits**: choose what each key may do and get the bytes, or the other way round
- **Convert**: save a dump in any supported format that can hold the card
- Italian, English and German, with light and dark themes

### Supported files

The format is recognized from the content, not from the extension. Files can also be dropped on the window.

| Format | Extensions | Keeps unread bytes |
| --- | --- | --- |
| Binary, with or without a Proxmark3 Ultralight header | `.bin` `.mfd` `.dump` | no |
| Flipper Zero | `.nfc` | Classic only |
| MIFARE Classic Tool | `.mct` `.txt` | yes |
| Proxmark3 JSON | `.json` | no |
| Proxmark3 emulator, or plain hex text | `.eml` `.txt` `.hex` | no |

When a format cannot mark unread bytes, they are saved as `00` and the app says so.

### Supported cards

- MIFARE Classic Mini, 1K, EV1 1K, 2K and 4K
- MIFARE Ultralight, Ultralight EV1 (UL11, UL21), Ultralight C and Ultralight AES
- NTAG203, NTAG213, NTAG215 and NTAG216

### Where the rules come from

Memory maps, access conditions, lock bits and configuration bits follow the NXP documents, and `tests/datasheets.test.js` checks the code against the examples printed in them.

| Subject | Document |
| --- | --- |
| MIFARE Classic EV1 1K and 4K | MF1S50YYX_V1 rev. 3.2, MF1S70YYX_V1 rev. 3.2 |
| MIFARE Ultralight, EV1, C and AES | MF0ICU1 rev. 3.9, MF0ULX1 rev. 3.3, MF0ICU2 rev. 3.5, MF0AES(H)20 rev. 3.3 |
| NTAG203, NTAG213/215/216 | NTAG203F rev. 3.4, NTAG213_215_216 rev. 3.2 |
| Card identification and IDs | AN10833 rev. 3.9, AN10927 rev. 4.1 |
| Application directory | AN10787 rev. 7.5 |
| MIFARE Classic Mini | MF1ICS20 rev. 1.1 |
| MIFARE Plus (2K layout) | MF1SPLUSx0y1 short data sheet rev. 3.2, MF1SEP(H)10x1 short data sheet rev. 3.1 |
| NDEF on Classic and on Type 2 tags | AN1304 rev. 1.3, AN1303 rev. 1.5 |
| NDEF records | NFC Forum NDEF 1.0, RTD-URI 1.0, RTD-Text 1.0, Smart Poster RTD 1.1 |

Some things the documents do not say, or that are easy to get wrong:

- **Block 0 stores the SAK as `88` or `98`**, but the card answers `08` or `18`. A 7-byte 4K card can also store the ATQA of a 1K, `44 00`. Data sheets only call these bytes "manufacturer data", so their meaning comes from real cards.
- **Zeros in place of a key are not a key.** A card answers zeros for keys that cannot be read.
- **The directory checksum starts from `C7`.** AN10787 says `E3`, which is the same bits in reverse order: only `C7` gives the result of its own example.
- **3DES and AES keys are stored backwards**, and Ultralight C reverses each half of the key on its own.
- **An Ultralight C dump has 44 pages, not 48**: the key pages cannot be read at all.

Wi-Fi records follow a Wi-Fi Alliance specification that was not available; they were checked against ndeflib and wpa_supplicant. MIFARE Plus dumps are read as in security level 1, where the card behaves like a Classic.

## Development

You need [Node.js](https://nodejs.org) 22.12 or later and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) (Rust and a C++ toolchain).

```sh
npm install
npm run app:dev     # run the desktop app with hot reload
npm run app:build   # build the app and its installers
```

| Script | Purpose |
| --- | --- |
| `npm run dev` | Run only the interface, at http://localhost:3000. No Rust needed |
| `npm test` | Run the tests |
| `npm run lint` | Check the code with ESLint |

### Project structure

```
├── design/          # Icon sources and unused font files (not shipped)
├── src/
│   ├── core/        # Card model, decoders, editing and value finder. No UI code
│   │   └── formats/ # One module per file format
│   ├── components/  # Shared React components
│   ├── pages/       # View, Analyze, Content, Diff, Access, Guide, Settings
│   ├── state/       # App state, settings and markers
│   ├── demo/        # Example files
│   ├── guide/       # Topics of the guide and their texts
│   ├── tutorial/    # Lessons and their texts
│   ├── lang/        # Translations of the interface
│   └── platform.js  # File dialogs and window controls (Tauri or browser)
├── src-tauri/       # Rust side: file dialogs and packaging
└── tests/
```

- **To add a file format**, write a module like the ones in `src/core/formats` and list it in `index.js` there.
- **To add a card**, add it to `src/core/cards.js`.
- **To add a language**, add a JSON file to `src/lang`, `src/guide` and `src/tutorial`, and list them in `src/lang/index.js`.

## Contributing

Contributions are welcome. For major features, open an issue first to discuss the approach.

1. Create a branch: `git checkout -b feature/your-feature-name`
2. Make your changes. Use functional components, Tailwind classes, JSDoc comments, PascalCase for components and camelCase for everything else
3. Run `npm run lint` and `npm test`
4. Open a pull request that describes the problem and the solution

When reporting a bug, include the steps to reproduce it, what you expected, and your operating system and MifareLab version. Dumps can contain personal data and keys, so remove them before sharing a file.

By contributing, you agree to license your code under the GNU General Public License v3.0.

## License

GNU General Public License v3.0. The Inconsolata font is under the SIL Open Font License.
