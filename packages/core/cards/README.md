# Cards

Every file in this folder is a card. The program finds the files by itself, so **supporting a new card means adding one file here**: it then appears in the comparison table, is recognized when a dump is opened, and works in the analysis, the audit, the simulator and the exports.

## A card like one that exists

Give the file a family and describe its memory. This would be all of an NTAG with 100 pages:

```js
import { ntagConfig, passwordAreas } from './families/ultralight/config';
import { evenLocks } from './families/ultralight/locks';

export default {
    id: 'ntag999',              // Never change it: saved projects and bookmarks use it
    name: 'NTAG999',
    family: 'ultralight',
    units: 100,                 // Pages
    userEnd: 94,                // Last page of user data
    areas: passwordAreas(96),   // What follows: configuration, PWD, PACK
    locks: evenLocks(95, 2, 4),
    config: ntagConfig,
    version: [0x00, 0x04, 0x04, 0x02, 0x01, 0x00, 0x7f, 0x03], // Answer to GET_VERSION
};
```

## A card unlike the others

Use the `memory` family: numbered pages without rules of their own. Here the card also says how to recognize it and brings its own texts:

```js
export default {
    id: 'museum',
    name: 'Museum card',
    family: 'memory',
    unitSize: 8,
    units: 32,
    userStart: 2,
    userEnd: 29,
    uidAt: [[0, 8]],
    layout: { 0: [['uid', 8]], 1: [['afi', 1], ['reserved', 7]] },
    areas: [[30, 31, 'config']],
    recognize: ({ bytes }) => bytes.length === 256 && bytes[7] === 0xe0,
    describe: (dump, unit, kind) => (kind === 'afi' ? [['afi', { value: dump.bytes[8] }]] : []),
    texts: {
        en: { field: { afi: 'Application family' }, detail: { afi: 'Family {value}.' } },
        it: { field: { afi: 'Famiglia applicativa' }, detail: { afi: 'Famiglia {value}.' } },
    },
};
```

## How a card is recognized

1. A card with `recognize({ bytes, known, meta })` decides by itself, and has the last word: when it returns false, its size does not count.
2. Otherwise its family decides. `ultralight` looks at `version` and then at the number of pages; `st25tb` looks at the UID and then at the size; `classic` and `memory` look at the size.
3. When several cards fit, the one with the lowest `order` wins. Cards without `order` come last, so a new card never takes files from the others.

Flipper Zero files state the card: write its name there in `flipper`.

## Properties

| Property | Meaning |
| --- | --- |
| `id`, `name`, `family`, `units` | Required. `units` is the number of blocks or pages |
| `order` | Place in lists and priority in recognition, inside the family |
| `recognize` | Whether a memory is of this card |
| `userStart`, `userEnd` | First and last unit with user data |
| `areas` | Units after the user data, as `[first, last, field kind]` |
| `layout` | Units with several fields: `{unit: [[field kind, bytes], …]}` |
| `topic`, `lesson` | Guide topic and lesson about the card |
| `texts` | Texts of the card by language, in the same structure as `packages/ui/src/lang` |
| `ndef` | Makes the card one of those that can be created as NFC tags. `rank` is its place in the list |
| `flipper` | Name in Flipper Zero files. Without it, that export is not offered |

Only for `classic`: `sectors`, `sak`, `atqa`, `ev1` (byte 11 of block 0 is the load modulation), `exactOnly` (never guess this card from an incomplete file).

Only for `ultralight`:

| Property | Meaning |
| --- | --- |
| `version` | The 8 bytes of GET_VERSION |
| `readable` | Pages a reader can get, when fewer than `units` |
| `page3` | `'otp'`, or `'cc'` on chips sold as NFC tags |
| `locks` | Lock bits after page 15: `evenLocks` or `mixedLocks` |
| `config` | Function that explains the configuration pages |
| `login` | Where the settings of the password are, so that the Permissions page can change them |
| `counters` | Number of counters outside the memory |
| `blank` | Factory content of some pages, for new tags |
| `ndef.size` | Third byte of the capability container |
| `hidesUid`, `orderKey` | When the UID is hidden, and the byte order of the key |

Only for `st25tb` (ST SRI, SRIX, SRT and ST25TB), where `units` also counts block 255, which files keep after the last block:

| Property | Meaning |
| --- | --- |
| `codes` | Codes in the UID (bits 42-47) that stand for this chip |
| `lockBits` | Lock bits in block 255: 8 for blocks 7-15, or 16 for blocks 0-15 |
| `reloads` | Whether blocks 0-4 are one-way bits that counter 6 can refill |
| `selectsLocks` | Whether new lock bits count only after the card is selected again |

Field kinds with a name, a color and a guide topic are under `field` in `packages/ui/src/lang/en.json`; any other needs its name in `texts`.

## Families

A family is a folder in `families` with an `index.js`, also found by itself. It holds what its cards share: how a unit splits into fields, access rules, audit, simulator, NDEF. [`families/memory/index.js`](families/memory/index.js) lists everything a family can define, with a default for each; a card file can replace any of it for itself.

If a file has a mistake, the program stops at start and says which file and what is wrong. `npm test` checks every card too.
