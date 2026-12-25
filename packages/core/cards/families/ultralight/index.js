import { isKnown } from '../../../src/bytes';
import { ultralightBccValid } from '../../../src/dump';
import { configPages, lockPages } from '../../../src/ultralight';
import { audit } from './audit';
import { controlsOf } from './controls';
import { describe } from './describe';
import { edit } from './edit';
import { createTag, ndefArea, ndefRoom, tagRoom } from './ndef';
import { rulesOf } from './rules';
import { command, operationsOf } from './simulate';

/** Proxmark3 puts a header before the pages: 56 bytes now, 48 in old versions. */
const PM3_HEADER = 56;
const PM3_OLD_HEADER = 48;

const hidesUid = (dump) => dump.card.hidesUid(dump);

/**
 * MIFARE Ultralight, NTAG and other NFC Forum Type 2 tags: pages of 4 bytes, the first four the same on every chip.
 * Pages after the user memory that are in no area are reserved.
 */
export default {
    id: 'ultralight',
    order: 20,
    topic: 'ultralight',
    accessTopic: 'lock',
    familyLesson: 'ultralight',
    unitSize: 4,
    userStart: 4,
    minUnits: 4,
    // The whole family answers the same (AN10833, 2.1).
    sak: [0x00],
    atqa: 0x44,
    proxmark: 'mfu',
    bccAt: 3,
    /** What page 3 is: 'otp', or 'cc' on chips sold as NFC tags. */
    page3: 'otp',
    /** Factory content of some pages: {page: bytes}. */
    blank: {},
    hidesUid: () => false,
    /** Keys are stored backwards (MF0AES(H)20, table 19). */
    orderKey: (stored) => stored.toReversed(),

    /** GET_VERSION data wins over the page count. Some readers omit the last page, so one less is accepted too. */
    findCard(cards, { bytes, meta: { version } }) {
        const pages = bytes.length / 4;
        return (version && cards.find((card) => card.version && card.version[2] === version[2] && card.version[6] === version[6]))
            ?? cards.find((card) => card.units === pages)
            ?? cards.find((card) => card.readable === pages)
            ?? cards.find((card) => !card.exactOnly && card.units - 1 === pages);
    },
    open(bytes, known, cards) {
        if (bytes.length < 16 || bytes.length % 4) return null;
        // The UID checksums show where page 0 really starts.
        const start = [0, PM3_HEADER, PM3_OLD_HEADER].find((at) => bytes.length >= at + 16 && ultralightBccValid(bytes, at));
        if (start) {
            const meta = { version: bytes.slice(0, 8), signature: start === PM3_HEADER ? bytes.slice(12, 44) : bytes.slice(16, 48) };
            if (!meta.version.some(Boolean)) delete meta.version;
            if (!meta.signature.some(Boolean)) delete meta.signature;
            if (start === PM3_HEADER) {
                meta.counters = [0, 1, 2].map((i) => {
                    const at = 44 + i * 4;
                    return { value: bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16), tearing: bytes[at + 3] };
                });
            }
            // Byte 11 is the highest page number; some files are padded beyond it.
            const pages = start === PM3_HEADER && bytes[11] >= 15 ? bytes[11] + 1 : Infinity;
            const end = Math.min(bytes.length, start + pages * 4);
            return { bytes: bytes.slice(start, end), known: known.slice(start, end), meta };
        }
        // Without valid checksums, only accept sizes of real cards.
        return start === 0 || this.findCard(cards, { bytes, meta: {} }) ? { bytes, known, meta: {} } : null;
    },
    unknownCard: (units, name) => (units < 4 ? null : { id: `pages-${units}`, name: name ?? `Ultralight/NTAG (${units})`, units }),

    readUid(dump) {
        const { bytes, known } = dump;
        return isKnown(known, 0, 8) && !hidesUid(dump) ? Uint8Array.from([...bytes.slice(0, 3), ...bytes.slice(4, 8)]) : null;
    },
    identify(dump) {
        const { bytes, known, meta } = dump;
        return {
            // With Random ID the ATQA is 00 00.
            atqa: meta.atqa ?? (hidesUid(dump) ? [0, 0] : [0, 0x44]),
            sak: meta.sak ?? 0,
            bccValid: isKnown(known, 0, 9) && !hidesUid(dump) ? ultralightBccValid(bytes) : null,
        };
    },
    fieldsOf({ card: { userEnd, areas, locks, page3 } }, page) {
        if (page === 0) return [['uid', 3], ['bcc', 1]];
        if (page === 1) return [['uid', 4]];
        if (page === 2) return [['bcc', 1], ['internal', 1], ['lock', 2]];
        if (page === 3) return [[page3, 4]];
        if (page <= userEnd) return [['data', 4]];
        if (page === locks?.page) return [['lock', locks.size], ['reserved', 4 - locks.size]];
        const kind = areas.find(([first, last]) => page >= first && page <= last)?.[2] ?? 'reserved';
        return kind === 'pack' || kind === 'counter' ? [[kind, 2], ['reserved', 2]] : [[kind, 4]];
    },
    mainField: (page) => (page === 2 ? 'lock' : null),
    placeOf({ bytes, known }, page) {
        const isNdef = isKnown(known, 12, 16) && bytes[12] === 0xe1 && page >= 4 && page < 4 + bytes[14] * 2;
        return isNdef ? { kind: 'ndef', topic: 'ndef' } : null;
    },
    describe,
    settingsUnits(dump) {
        const counter = dump.card.areas.find(([, , kind]) => kind === 'counter')?.[0];
        return [0, ...lockPages(dump), 3, ...configPages(dump), ...(counter ? [counter] : [])];
    },
    /** The bytes after the UID are worth comparing too: lock bits and OTP. */
    isUserByte: ({ card }, at) => at >= 10 && at < (card.userEnd + 1) * 4,
    windowsOf(dump) {
        return this.base.windowsOf(dump, 12);
    },

    rulesOf,
    controlsOf,
    actorsOf: ({ card }) => (card.config ? ['any', 'password'] : ['any']),
    audit,
    edit,
    operationsOf,
    command,
    ndefArea,
    ndefRoom,
    tagRoom,
    createTag,
};
