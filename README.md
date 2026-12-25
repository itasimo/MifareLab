# MifareLab

[![MifareLab turns the bytes of a card into code, then shows the 14 card types it knows](docs/trailer.webp)](docs/trailer.mp4)

*Click the preview for the full trailer, with sound (77 seconds).*

MifareLab is an app for Windows, Linux, macOS and Android for viewing, analyzing, comparing and converting MIFARE and NTAG card dumps. It is built with Tauri 2 and React.

The Android app also reads cards with the phone. MifareLab does not recover keys and does not write to cards.

## Features

- **Guide**: press **?** next to any block, field or title to learn what it is and what it defines. The Guide page covers everything from how NFC works to each lock bit, for beginners and as a refresher
- **Examples**: 15 ready-made examples with invented data, covering every file format and every card
- **Tutorial**: the first time you open a file format or a card type, a lesson explains it step by step on your own file
- **Read card** (Android): hold a MIFARE Classic, Ultralight or NTAG to the phone and it opens as a dump. See [Android](#android)
- **View**: hex and ASCII, sector by sector. Click a byte to edit it: check bytes, value block copies, inverted access bits and the directory checksum are updated for you
- **Analyze**: colored fields that explain themselves, decoded value blocks, and what each key can do with every block. You can name byte ranges with colored markers, also one inside another, which are saved per card
- **First start**: choose language, theme, size, menu layout, how much help you want and your habits, then a guided tour of 72 steps explains every feature on an example card. Take it again from the settings; your open files stay as they are
- **Structure**: automatic analysis, laid out like a decompiler. When a dump opens, its bytes become named and typed fields: values and their backups, dates, counters, checksums with the rule behind them, texts, logs, copies of the UID, NDEF and MAD entries. Hex and C-like code sit side by side and scroll together; every block shows which key can read, write, increment or decrement it, and fields can be renamed, retyped or split into bits
- **Edit by value**: change `1250` to `2000` in the structure and the app writes the bytes, inverted copies, backup and known checksums
- **Hypotheses**: write "paid €1.50 at 17:42" and get the fields that could hold it, with the strength of the evidence
- **Simulator**: try the operations of a reader on a copy of the card, and learn why it accepts or refuses them
- **Create tag**: forms for links, Wi-Fi, contacts, places and more, written as NDEF into a new or open dump
- **Scripts**: small JavaScript programs that add fields, checks and file formats. They run isolated, without network or files, for 3 seconds at most
- **Known formats**: templates of systems with a public layout are recognized on opening
- **History**: every edit with its bytes, notes, and a click to go back or forward
- **Tools**: every reading of the selected bytes, search with wildcards and regular expressions, a solver for unknown checksums (any 8 or 16-bit CRC, with or without the UID), and a map of entropy and equal blocks
- **Templates**: save the structure of a kind of card; it is recognized and applied to other dumps, and can be shared as a file
- **Project**: collect dumps with date and note, follow each field over time, and compare cards to see which bytes are fixed, unique or taken from the UID
- **Group analysis**: from three or more cards of a system, the shared fields and the cards that do not fit
- **Followed folder** (desktop): new dumps saved by another program, such as the Proxmark3 client, enter the project and are compared with the last one of the same card
- **Audit**: public or reused keys, rights that are too wide, missing locks and passwords. Reports in HTML and PDF, data in CSV and JSON
- **Content**: lock and configuration bits, NDEF data (links, text, Wi-Fi), the MIFARE Application Directory, and a key list for Proxmark3 or MIFARE Classic Tool
- **Diff**: compare up to 4 dumps side by side, with equal values in the same color, and find balances, counters, dates and checksums
- **Access bits**: choose what each key may do and get the bytes, or the other way round
- **Convert**: save a dump in any supported format that can hold the card
- **Menu**: four layouts to choose from: a list grouped by task, icons only, a short bar, or tabs on top
- **Help**: nothing in the way while you work. Press Help (F1) to have the page explained, then any row you click; names and block numbers also open their explanation
- **Settings**: 28 options for looks, menu, bytes, dates, start, analysis and files, which can be saved to a file for another computer
- Italian, English and German

### Known formats

The layouts come from public documentation and were not checked on real cards: [amiibo](https://www.3dbrew.org/wiki/Amiibo), [Bambu Lab spools](https://github.com/Bambu-Research-Group/RFID-Tag-Guide), Anycubic spools ([1](https://github.com/Molodos/anycubic-nfc-filament), [2](https://github.com/DnG-Crafts/ACE-RFID)), [TigerTag](https://github.com/TigerTag-Project/TigerTag-RFID-Guide), [LEGO Dimensions vehicles](https://github.com/Ellerbach/LegoDimensions) and [Compass tickets](http://www.lenrek.net/experiments/compass-tickets/).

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

Memory maps, access conditions, lock bits and configuration bits follow the NXP documents, and `packages/core/tests/datasheets.test.js` checks the code against the examples printed in them.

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

### What the automatic analysis can tell

Fields fixed by a data sheet are certain. The others are worked out from the content and get a name only with enough evidence: an 8-bit checksum, for example, must hold in at least two different blocks or dumps. Names underlined with dots are weak guesses. More dumps of the same card, open or in the project, give more and better results.

Chip names come from the block 0 patterns in the Proxmark3 client. A file can match them, but only a login to the card can confirm them.

## Command line

The same analysis works on whole folders. It needs Node.js 22.12 or later:

```sh
npm run build:cli
node dist-cli/index.js analyze dumps/ --format csv --out fields.csv
node dist-cli/index.js audit dumps/ --lang it
node dist-cli/index.js report dumps/ --out reports/
```

## Android

The Android app has the same pages as the desktop one, arranged for a phone. It needs Android 7.0 or later.

- **Reading**: open *Read card* and hold the card to the back of the phone. The reading is added to the project, and can be compared at once with the dump that is open
- **MIFARE Classic** needs a phone whose NFC chip is made by NXP; the app says so when it is not. Sectors open with the well-known public keys, or with keys you add yourself, by hand or from a `.dic` or `.keys` file. They are kept on the phone only. Sectors that no key opens stay marked as not read
- **Ultralight and NTAG** work on every phone with NFC. Pages behind a password stay marked as not read
- **Importing**: open a file from the app, or send it from another app with *Share* or *Open with*
- Following a folder, printing to PDF and writing to a card are not available

## Development

You need [Node.js](https://nodejs.org) 22.12 or later and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) (Rust and a C++ toolchain). For Android you also need JDK 17, the Android SDK (platform 36, build tools 36.0.0), NDK 27.1.12297006, the variables `ANDROID_HOME` and `NDK_HOME`, and the Rust targets:

```sh
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
```

| Script | Purpose |
| --- | --- |
| `npm run dev` | Run only the desktop interface, at http://localhost:3000. No Rust needed |
| `npm run dev -w @mifarelab/android` | The same for the phone, at http://localhost:3001, with a pretend card |
| `npm run desktop:dev`, `npm run android:dev` | Run the app with hot reload, on Android on a connected phone |
| `npm run build` | Check the core, then build both apps. Add `desktop` or `android` for only one |
| `npm run desktop:build`, `npm run android:build` | Build one app: installers, or an APK |
| `npm run check` | ESLint and tests |
| `npm run build:cli` | Build the command line into `dist-cli` |

### Pipeline

`.github/workflows/build.yml` runs the checks once and, only if they pass, builds the desktop apps (Windows, Linux, macOS) and the APK from the same commit, so both always hold the same core. A tag like `v1.2.0` also prepares a draft release with all the files.

Android installs an update only if it is signed with the same key as before. To sign the APK, add these repository secrets: `ANDROID_KEYSTORE` (the keystore in Base64), `ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_ALIAS`. Without them the pipeline makes a test APK. To sign on your computer, write `storeFile`, `password` and `keyAlias` in `apps/android/src-tauri/gen/android/keystore.properties`, which Git ignores.

### Project structure

```
├── packages/
│   ├── core/        # Shared by everything: card model, formats, analysis, reading. No UI code
│   │   ├── cards/   # One file per card, found by the program
│   │   ├── src/
│   │   └── tests/
│   ├── ui/          # Pages, components, texts, guide, tour. Shared by the two apps
│   │   └── src/platform/ # What an app must offer: files, windows, card reader
│   └── cli/         # Command line
├── apps/
│   ├── desktop/     # Tauri app for Windows, Linux and macOS
│   └── android/     # Tauri app for Android
├── plugins/
│   └── tauri-plugin-card-reader/ # NFC, files and shared files on Android, in Kotlin
├── scripts/         # Local pipeline
└── design/          # Icon sources and unused font files (not shipped)
```

The apps are thin: each one gives the interface its own `platform.js` and nothing else. The Android plugin only talks to the card; what the answers mean is decided by `packages/core/src/reading.js`, which has tests.

- **To add a file format**, write a module like the ones in `packages/core/src/formats` and list it in `index.js` there.
- **To add a card**, add a file to `packages/core/cards`. The program finds it by itself: nothing else has to change. See [how a card file works](packages/core/cards/README.md).
- **To add a language**, in `packages/ui/src` add a JSON file to `lang`, `guide`, `tutorial` and `tour`, and list them in `lang/index.js`.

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
