<div align="center">

<img src="design/icon.svg" alt="" width="96">

# MifareLab

**Open the dump of a contactless card and understand every byte.**

View, analyze, compare and convert MIFARE, NTAG and ST SRI/SRIX card dumps, on your computer or phone.

Opens the files of **Proxmark3**, **Flipper Zero** (`.nfc`), **MIFARE Classic Tool** and plain binary or hex dumps.

### [▶ Try it in your browser](https://itasimo.github.io/MifareLab/?demo)

<sub>No install: it opens an example card right away, and you can open a file of yours. It stays on your device.</sub>

![Windows, Linux, macOS, Android](https://img.shields.io/badge/runs_on-Windows_·_Linux_·_macOS_·_Android-2f8fff)
![Built with Tauri 2](https://img.shields.io/badge/built_with-Tauri_2-24c8db)
![Languages: English, Italian, German](https://img.shields.io/badge/languages-EN_·_IT_·_DE-9b6bff)
[![Latest release](https://img.shields.io/github/v/release/itasimo/MifareLab?label=download&color=ff8a3d)](https://github.com/itasimo/MifareLab/releases/latest)
[![License: GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-2fb457)](LICENSE)

[Try it](https://itasimo.github.io/MifareLab/?demo) · [Features](#features) · [Get started](#get-started) · [Cards and files](#cards-and-files) · [Desktop reader](#reading-cards-on-desktop) · [Android](#android) · [Command line](#command-line) · [Development](#development)

[![MifareLab turns the bytes of a card into code, shows the MIFARE and NTAG cards it knows, then reads a card with a phone](docs/trailer.webp)](docs/trailer.mp4)

*Click the preview for the full trailer, with sound (80 seconds).*

</div>

A dump is a copy of the memory of a card: hundreds of bytes that say nothing by themselves. MifareLab tells you which ones are the UID, the keys, a balance, a date or a counter, who can change them, and how it knows.

- **Exact**: memory maps and rules follow the NXP and ST documents, and the tests check them against the examples printed there
- **Clear**: every byte explains itself, and a lesson walks you through your first file
- **Private**: it works offline, and your files stay on your device
- **Read-only**: MifareLab does not write to cards and does not recover keys

What it does today:

| | |
| --- | --- |
| **Reads cards** | With the NFC of an Android phone, or on desktop with a PN532 reader on USB (partial support) |
| **Opens dumps** | From Proxmark3, Flipper Zero, MIFARE Classic Tool and others, and converts between them |
| **Finds the structure by itself** | Values, dates, counters, texts, logs and their pointers, backups, fields hidden by XOR and encrypted areas |
| **Says how sure it is** | Each field is certain, likely or a guess, and the facts of the data sheets are kept apart |
| **Identifies checksums** | It recognizes the known ones, also those of a small block that count its address, and solves unknown 8 and 16-bit ones from examples |
| **Compares dumps** | Up to 4 side by side, and any number over time in a project |
| **Tests your ideas** | Write what you remember, and it shows the bytes that could hold it |
| **Explains every byte** | In hex, as colored fields and as code, all in sync |
| **Can be extended** | JavaScript plugins, templates to share, and one file for each kind of card |
| **Makes reports** | HTML, PDF, CSV and JSON, also from the [command line](#command-line) |

## Features

### Bytes that become code

<img src="docs/screenshots/structure.png" alt="Structure page: the bytes of a card on the left, colored by field, and the same fields as C-like code on the right">

Open a file and **Structure** lays it out like a decompiler: values and their backups, dates, counters, texts, logs, and checksums with the rule behind them. Hex and code scroll together, and every block shows who can read or write it.

- Rename fields, change their type or split them into bits
- **Same field elsewhere**: define `250` as `2.50 €` once, and it lists the places that are probably the same thing, such as the other entries of a log and the copies, with their values. They are found from the layout of the card, never because a value looks alike, and only the ones you tick are defined
- **Edit by value**: change `1250` to `2000`, and the bytes, inverted copies, backup and known checksums follow
- **Hypotheses**: write "paid €1.50 at 17:42" and get the fields that could hold it
- **Tools**: search with wildcards, a solver for unknown 8 and 16-bit checksums, a map of entropy and equal blocks
- **Templates**: save the structure of a kind of card, and it is applied to the next ones

### Every byte explained

<img src="docs/screenshots/analyze.png" alt="Analyze page: colored fields and a side panel that explains a sector trailer">

**Analyze** colors each field and says what it is. Click the number of a block to learn what it is for and what these exact bytes mean. **Learn** has a full guide, from how NFC works to each lock bit, and lessons that use your own file.

### What changed?

<img src="docs/screenshots/diff.png" alt="Diff page: two dumps of the same card side by side, with the changed bytes highlighted">

**Diff** puts up to 4 dumps side by side and finds the balances, counters, dates and checksums that changed. **Project** collects dumps over time and follows each field. With three or more cards of a system, it also tells what they share and which ones do not fit.

### Would the card accept it?

<img src="docs/screenshots/simulate.png" alt="Simulate page: an SRIX4K refuses to raise a countdown counter and accepts to lower it">

**Simulate** tries the commands of a reader on a copy of the card, and explains why it accepts or refuses them, with the bytes exchanged.

### And also

| | |
| --- | --- |
| **View** | Hex and ASCII editor. Check bytes, value copies and access bits stay right while you type |
| **Content** | Lock and configuration bits, NDEF data (links, text, Wi-Fi, contacts), application directory, key list |
| **Audit** | Public or reused keys, rights that are too wide, missing locks. Reports in HTML and PDF, data in CSV and JSON |
| **Permissions** | Who may read and write each part of any card. Change access bits, lock bits and password settings without counting bits |
| **Create tag** | Forms for links, Wi-Fi, contacts, places and more, written as NDEF into a dump |
| **Export** | Save a dump in any supported format that can hold the card |
| **Markers** | Name byte ranges with your colors, also one inside another |
| **History** | Every edit, with notes, and a click to go back or forward |
| **Scripts** | Small JavaScript programs that add fields, checks and formats. They run isolated, without network or files |
| **Followed folder** | On desktop, new dumps saved by another program are compared with the last one of the same card |
| **Your way** | Four menu layouts, light and dark themes, colors, text size, and a tour that explains it all. Drag the edge of a panel to make it bigger, such as the bytes against the code in Structure; a double click brings it back |

## Get started

To try it without installing anything, open the [web version](https://itasimo.github.io/MifareLab/). Reading cards and following a folder need the app.

Download the app from the [latest release](https://github.com/itasimo/MifareLab/releases/latest):

| System | File |
| --- | --- |
| **Windows** 10 and 11 | `MifareLab_…_x64-setup.exe`, or the `.msi` |
| **macOS** on Apple silicon | `MifareLab_…_aarch64.dmg` |
| **Linux** | `MifareLab_…_amd64.AppImage`, the `.deb` or the `.rpm` |
| **Android** 7.0 or later | `MifareLab_…_android-test.apk` |

The files are not signed yet, so the system may warn you the first time:

- **Windows**: in *Windows protected your PC*, choose *More info → Run anyway*
- **macOS**: if it says the app cannot be opened, go to *System Settings → Privacy & Security* and choose *Open Anyway*
- **Linux**: make the AppImage executable with `chmod +x`, or install the package
- **Android**: allow installing apps from your browser or file manager when asked. This is a test build: a future signed version will have to replace it, not update it

### Build it yourself

To try the interface in your browser you only need [Node.js](https://nodejs.org) 22.12 or later:

```sh
git clone https://github.com/itasimo/MifareLab.git
cd MifareLab
npm install
npm run dev        # then open http://localhost:3000
```

To build the real app, install the [Tauri prerequisites](https://tauri.app/start/prerequisites/) and run `npm run desktop:build`. For the phone, see [Development](#development).

No card at hand? Open **Learn → Examples**: 17 examples with invented data cover every file format.

## Cards and files

### Supported cards

| Family | Cards |
| --- | --- |
| **MIFARE Classic** | Mini, 1K, EV1 1K, 2K, 4K |
| **MIFARE Ultralight** | Ultralight, EV1 (UL11, UL21), C, AES |
| **NTAG** | NTAG203, NTAG213, NTAG215, NTAG216 |
| **ST SRI, SRIX, SRT and ST25TB** | SRIX4K, SRIX512, SRI4K / ST25TB04K, SRI2K / ST25TB02K, SRI512 / ST25TB512-AC, SRT512 / ST25TB512-AT |

Is yours missing? A card is [a single file](packages/core/cards/README.md), and the program finds it by itself.

### Supported files

The format is recognized from the content, not from the extension. You can also drop files on the window.

| Format | Extensions | Cards | Keeps unread bytes |
| --- | --- | --- | --- |
| Binary | `.bin` `.mfd` `.dump` | all | no |
| Flipper Zero | `.nfc` | all | Classic only |
| MIFARE Classic Tool | `.mct` `.txt` | Classic | yes |
| Proxmark3 JSON | `.json` | all | no |
| Proxmark3 emulator, or plain hex text | `.eml` `.txt` `.hex` | all | no |

When a format cannot mark unread bytes, they are saved as `00` and the app says so.

ST cards do not keep the UID in their memory. MifareLab reads it from the file name, as in `hf-14b-D0020C…-dump.bin`, and writes it there when you export. Without it, chips of the same size cannot be told apart, and the app says that the chip is a guess.

### Known systems

Some systems with a public layout are recognized on opening: [amiibo](https://www.3dbrew.org/wiki/Amiibo), [Bambu Lab spools](https://github.com/Bambu-Research-Group/RFID-Tag-Guide), Anycubic spools ([1](https://github.com/Molodos/anycubic-nfc-filament), [2](https://github.com/DnG-Crafts/ACE-RFID)), [TigerTag](https://github.com/TigerTag-Project/TigerTag-RFID-Guide), [LEGO Dimensions vehicles](https://github.com/Ellerbach/LegoDimensions) and [Compass tickets](http://www.lenrek.net/experiments/compass-tickets/). The layouts come from public documentation and were not checked on real cards.

### Where the rules come from

Memory maps, access conditions, lock bits and configuration bits follow the documents of the makers. The tests in `packages/core/tests` check the code against the examples printed in them.

<details>
<summary><b>Documents used</b></summary>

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
| SRIX4K, SRIX512 | [SRIX4K](https://mm.digikey.com/Volume0/opasdata/d220001/medias/docus/1143/SRIX4K.pdf) rev. 8, [SRIX512](https://www.st.com/resource/en/datasheet/srix512.pdf) rev. 6 |
| SRI512, SRI2K | [SRI512](https://mm.digikey.com/Volume0/opasdata/d220001/medias/docus/961/SRI512.pdf) rev. 5, [SRI2K](https://static.datasheets.com/doc/15235494-stmicroelectronics-sri2k-w4-1ge-ds.pdf) rev. 3 |
| ST25TB04K, ST25TB02K | [DS11364](https://www.st.com/resource/en/datasheet/st25tb04k.pdf) rev. 7, [DS11469](https://www.st.com/resource/en/datasheet/st25tb02k.pdf) rev. 7 |
| ST25TB512-AC, ST25TB512-AT | [DS11495](https://www.st.com/resource/en/datasheet/st25tb512-ac.pdf) rev. 11, [DS11456](https://www.st.com/resource/en/datasheet/st25tb512-at.pdf) rev. 9 |

The data sheets of SRI4K and SRT512 were not available: they follow those of the chips that took their place, ST25TB04K and ST25TB512-AT.

</details>

<details>
<summary><b>Things that are easy to get wrong</b></summary>

- **Block 0 stores the SAK as `88` or `98`**, but the card answers `08` or `18`. A 7-byte 4K card can also store the ATQA of a 1K, `44 00`. Data sheets only call these bytes "manufacturer data", so their meaning comes from real cards.
- **Zeros in place of a key are not a key.** A card answers zeros for keys that cannot be read.
- **The directory checksum starts from `C7`.** AN10787 says `E3`, which is the same bits in reverse order: only `C7` gives the result of its own example.
- **3DES and AES keys are stored backwards**, and Ultralight C reverses each half of the key on its own.
- **An Ultralight C dump has 44 pages, not 48**: the key pages cannot be read at all.
- **SRIX512 locks blocks like the 4K chips**, with 8 bits for blocks 7 to 15. The SRI512, of the same size, has 16 bits for blocks 0 to 15. The Proxmark3 client treats them alike; the data sheets do not.
- **SRI512 is the ST25TB512-AC and SRT512 the ST25TB512-AT**, as the codes in their UIDs say. Flipper Zero shows the names the other way round.
- **ST chips never answer a write**, so silence can mean both yes and no: only reading the block again tells.

Wi-Fi records follow a Wi-Fi Alliance specification that was not available; they were checked against ndeflib and wpa_supplicant. MIFARE Plus dumps are read as in security level 1, where the card behaves like a Classic.

</details>

<details>
<summary><b>How far to trust the automatic analysis</b></summary>

Fields fixed by a data sheet are certain. The others are worked out from the content and get a name only with enough evidence: an 8-bit checksum, for example, must hold in at least two different blocks or dumps. Names underlined with dots are weak guesses. More dumps of the same card, open or in the project, give more and better results.

Chip names come from the block 0 patterns in the Proxmark3 client. A file can match them, but only a login to the card can confirm them.

</details>

## Reading cards on desktop

> **Partial support.** Reading on desktop was tested only with a PN532 board, and on a real card only with an ST SRI4K key fob. Other readers are not supported yet, and the other cards were tested only in simulations.

Connect a **PN532** board through a USB serial adapter (CH340, CP210x, FTDI or Prolific), open *Read card* and put the card on the antenna. The app finds the reader by itself.

- Set the switches of the board to **HSU**: both off on the common PN532 V2 and V3 modules
- If the reader is not found, the driver of the adapter may be missing. On Windows, look in *Windows Update → Optional updates*
- It is made to read **MIFARE Classic, Ultralight, NTAG** and **ST SRI, SRIX, SRT and ST25TB**. MIFARE Classic opens with the well-known public keys or the ones you add; what no key opens stays marked as not read
- *Read card* is also in **Diff**, to compare a card with the open dumps, and in **Project**, to read many cards one after the other. Diff can also take dumps *From project*. A card left on the reader is not read twice
- Nothing is ever written to the card

## Android

The Android app has the same pages as the desktop one, arranged for a phone. It needs Android 7.0 or later: get the APK from the [latest release](https://github.com/itasimo/MifareLab/releases/latest).

- **Reading**: open *Read card* and hold the card to the back of the phone. The reading is added to the project, and can be compared at once with the dump that is open
- **MIFARE Classic** needs a phone whose NFC chip is made by NXP; the app says so when it is not. Sectors open with the well-known public keys, or with keys you add yourself, by hand or from a `.dic` or `.keys` file. They are kept on the phone only. Sectors that no key opens stay marked as not read
- **Ultralight and NTAG** work on every phone with NFC. Pages behind a password stay marked as not read
- **Importing**: open a file from the app, or send it from another app with *Share* or *Open with*
- **ST SRI, SRIX and ST25TB** cards cannot be read with the phone yet, but their files open as on the desktop
- Following a folder, printing to PDF and writing to a card are not available

## Command line

The same analysis works on whole folders. It needs Node.js 22.12 or later:

```sh
npm run build:cli
node dist-cli/index.js analyze dumps/ --format csv --out fields.csv
node dist-cli/index.js audit dumps/ --lang it
node dist-cli/index.js report dumps/ --out reports/
```

## What comes next

- More USB readers, such as the ACR122U: [help is welcome](https://github.com/itasimo/MifareLab/issues/1), above all if you have one
- Opening the traces recorded by a Proxmark3, to explain what card and reader say to each other

### What was tested

- **Files**: 376 public files from GitHub. Every dump that opened was recognized as the card it says it is. The others were cards or file formats not supported, lists of keys, or damaged files
- **Real cards**: an NTAG213 with an Android phone, and an ST SRI4K key fob with a PN532 V2 on Windows. On the key fob the analysis found by itself the check byte of each block, which counts the block address, the dates of its log and its production date
- **Analysis**: every new pattern (checks that count the address, fields hidden by XOR, log pointers, day counts, copies) has tests with made-up data, and was run again on the 376 public files to make sure it adds nothing false. On them, *Same field elsewhere* offers places for about one field in eight
- **Not yet**: MIFARE Classic and Ultralight cards were only read in simulations

If a dump opens in the wrong way, please [open an issue](https://github.com/itasimo/MifareLab/issues).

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
├── docs/            # Trailer and screenshots of this page
└── design/          # Icon sources and unused font files (not shipped)
```

The apps are thin: each one gives the interface its own `platform.js` and nothing else. The Android plugin and the PN532 reader (`apps/desktop/src-tauri/src/reader`) only talk to the card; what the answers mean is decided by `packages/core/src/reading.js`, which has tests.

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

## Credits

MifareLab was made with Claude. The memory maps and rules are checked against the NXP and ST data sheets, and the tests run them on the examples printed there and on hundreds of public dumps.

## License

GNU General Public License v3.0. The Inconsolata font is under the SIL Open Font License.
