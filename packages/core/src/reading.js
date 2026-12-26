/**
 * Makes a dump of what a card answered to a reader. The reader only sends commands and hands over the answers; what
 * they mean, and what is missing, is decided here, so every reader gives the same result.
 */
import { SYSTEM_BLOCK, chipCode } from '../cards/families/st25tb/memory';
import { DumpError, parseHex } from './bytes';
import { cardsOf } from './cards';
import { blocksIn, firstBlockOf, keyBUsable } from './classic';
import { classicFromBlocks, createDump, createUltralight, getAccess, getUid, mergeUnits } from './dump';
import { FORMATS } from './formats';

/** Format of dumps that come from a card and not from a file. */
export const NFC_FORMAT = 'nfc';

const read = (hex) => parseHex(hex).bytes;

/**
 * @typedef {Object} Reading Every value is hex text, unless it says otherwise
 * @property {'classic'|'pages'|'st25tb'} kind
 * @property {string} uid
 * @property {string} [atqa] Most significant byte first. Cards of type B have no ATQA and SAK
 * @property {number} [sak]
 * @property {number} [sectors] Classic: how many the card has
 * @property {Object<string, string>} [blocks] Classic and ST: the blocks that could be read, by address
 * @property {{sector: number, keyA?: string, keyB?: string}[]} [keys] Classic: the keys that opened each sector
 * @property {Object<string, string>} [pages] Ultralight and NTAG: answers of READ, 16 bytes each, by first page
 * @property {string} [version]
 * @property {string} [signature]
 * @property {{index: number, value: string, tearing?: string}[]} [counters]
 */

/**
 * @param {Reading} reading
 * @param {number} [time] When it was read, in milliseconds since 1970
 */
export function dumpFromReading(reading, time = Date.now()) {
    const meta = { uid: read(reading.uid), atqa: [...read(reading.atqa ?? '')], sak: reading.sak };
    if (meta.atqa.length !== 2) delete meta.atqa;
    if (meta.sak === undefined) delete meta.sak;
    const dump = { classic, pages, st25tb }[reading.kind](reading, meta);
    const uid = [...(getUid(dump) ?? [])].map((byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
    // Two readings of a card differ by when they were made. This works as a file name too.
    const [day, hour] = new Date(time - new Date(time).getTimezoneOffset() * 60000).toISOString().split('T');
    return { ...dump, name: `${uid} ${day} ${hour.slice(0, 8).replaceAll(':', '-')}`, format: NFC_FORMAT, time };
}

function classic({ sectors, blocks, keys }, meta) {
    const units = new Map(Object.entries(blocks).map(([block, hex]) => [Number(block), parseHex(hex)]));
    if (!units.size) throw new DumpError('noKeys');
    const sizes = cardsOf('classic').filter((card) => card.sectors === sectors);
    const card = sizes.find(({ sak }) => sak.includes(meta.sak)) ?? sizes[0];
    if (!card) throw new DumpError('unsupportedSize', `${sectors}`);
    const dump = classicFromBlocks(units, meta, card);
    // A card hides its keys and answers zeros. The key that opened the sector is known all the same.
    const { bytes, known } = dump;
    for (let sector = 0; sector < sectors; sector++) {
        const at = (firstBlockOf(sector) + blocksIn(sector) - 1) * 16;
        const { keyA, keyB } = keys.find((entry) => entry.sector === sector) ?? {};
        const access = getAccess(dump, sector);
        const keyBIsData = known[at + 10] && access?.valid && !keyBUsable(access.groups);
        for (const [start, key, isData] of [[at, keyA, false], [at + 10, keyB, keyBIsData]]) {
            if (isData) continue;
            if (key) bytes.set(read(key), start);
            else bytes.fill(0, start, start + 6);
            known.fill(key ? 1 : 0, start, start + 6);
        }
    }
    return dump;
}

function pages({ pages: answers, version, signature, counters = [] }, meta) {
    const units = new Map();
    const starts = Object.keys(answers).map(Number).sort((a, b) => a - b);
    if (starts[0] !== 0) throw new DumpError('noData');
    const head = answers[0].toUpperCase();
    for (const start of starts) {
        const hex = answers[start].toUpperCase();
        // After its last page, READ goes on from page 0 (NTAG21x, 10.2; MF0ULx1, 10.2). Page 0 has the UID, so it stands out.
        const own = start ? [1, 2, 3].find((count) => hex.slice(count * 8) === head.slice(0, 32 - count * 8)) ?? 4 : 4;
        for (let i = 0; i < own; i++) units.set(start + i, parseHex(hex.slice(i * 8, i * 8 + 8)));
        if (own < 4) break;
    }
    if (version) meta.version = read(version);
    if (signature) meta.signature = read(signature);
    if (counters.length) {
        meta.counters = [0, 1, 2].map((index) => {
            const { value = '000000', tearing = '00' } = counters.find((counter) => counter.index === index) ?? {};
            const [low, middle, high] = read(value);
            return { value: low | (middle << 8) | (high << 16), tearing: read(tearing)[0] };
        });
    }
    // The card says what it is, so pages behind its password are missing, not absent.
    const card = version && cardsOf('ultralight').find((entry) => entry.version && entry.version[2] === meta.version[2] && entry.version[6] === meta.version[6]);
    const { bytes, known } = mergeUnits(units, card ? card.units : Math.max(...units.keys()) + 1, 4);
    const dump = createUltralight(bytes, known, meta, card || undefined);
    // Passwords read as zeros (NTAG21x, 8.5.7), which says nothing about them.
    for (const [first, last, kind] of dump.card.areas) {
        const length = { pwd: 4, pack: 2 }[kind];
        for (let page = first; length && page <= last; page++) known.fill(0, page * 4, page * 4 + length);
    }
    return dump;
}

/** ST cards: block 255 has the lock bits, and files keep it right after the last block of the memory. */
function st25tb({ blocks }, meta) {
    const { [SYSTEM_BLOCK]: system, ...memory } = blocks;
    const count = Math.max(...Object.keys(memory).map(Number)) + 1;
    const fitting = cardsOf('st25tb').filter(({ units }) => units > count); // One more than the memory: block 255
    const card = fitting.find(({ codes }) => codes.includes(chipCode(meta.uid))) ?? fitting[0];
    if (!count || !card) throw new DumpError('unsupportedSize', `${count}`);
    const units = new Map(Object.entries(memory).map(([block, hex]) => [Number(block), parseHex(hex)]));
    if (system) units.set(card.units - 1, parseHex(system));
    const { bytes, known } = mergeUnits(units, card.units, 4);
    return createDump('st25tb', bytes, known, meta, card);
}

/** The format that keeps the most of a dump read from a card. */
export function bestFormat(dump) {
    const wanted = dump.card.keyed ? 'mct' : 'flipper';
    return FORMATS.find(({ id, supports }) => id === wanted && supports(dump)) ?? FORMATS.find(({ id, supports }) => id === 'pm3json' && supports(dump)) ?? FORMATS.find(({ supports }) => supports(dump));
}
