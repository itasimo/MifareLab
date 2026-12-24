import { DumpError, hexRange, isKnown } from './bytes';
import { CLASSIC_CARDS, UNIT_SIZE, classicBySize, findUltralight } from './cards';
import { blocksIn, decodeAccess, decodeManufacturer, decodeValue, firstBlockOf, isTrailer, realSak } from './classic';

/**
 * @typedef {Object} Dump
 * @property {'classic'|'ultralight'} family
 * @property {{id: string, name: string}} card
 * @property {Uint8Array} bytes Card memory
 * @property {Uint8Array} known 1 for each byte that was read, 0 for unknown ones
 * @property {Object} meta Extra data from the file: uid, atqa (MSB first), sak, version, signature, counters
 */

/** @returns {Dump} */
export function createClassic(bytes, known, meta = {}) {
    const card = classicBySize(bytes.length);
    if (!card) throw new DumpError('unsupportedSize', `${bytes.length}`);
    return { family: 'classic', card, bytes, known, meta };
}

/** @returns {Dump} */
export function createUltralight(bytes, known, meta = {}, cardId, nameFallback) {
    const pages = bytes.length / 4;
    if (!Number.isInteger(pages) || pages < 4) throw new DumpError('unsupportedSize', `${bytes.length}`);
    const found = findUltralight(pages, meta.version);
    const card = cardId ?? found ?? { id: `pages-${pages}`, name: nameFallback ?? `Ultralight/NTAG (${pages})`, units: pages, userEnd: pages - 1, areas: [] };
    return { family: 'ultralight', card, bytes, known, meta };
}

/**
 * Builds a Classic dump from numbered blocks, leaving missing ones unknown.
 * @param {Map<number, {bytes: Uint8Array, known: Uint8Array}>} blocks
 * @param {string} [cardId] Card type when the file states it
 */
export function classicFromBlocks(blocks, meta, cardId) {
    if (!blocks.size) throw new DumpError('noData');
    const last = Math.max(...blocks.keys());
    // A file holding exactly sectors 0-4 is a Mini; otherwise pick the smallest standard card.
    const card = CLASSIC_CARDS.find(({ id }) => id === cardId)
        ?? (blocks.size === 20 && last === 19 ? CLASSIC_CARDS[0] : CLASSIC_CARDS.find(({ id, units }) => id !== 'mini' && last < units));
    if (!card || last >= card.units) throw new DumpError('unsupportedSize', `${last + 1}`);
    const merged = mergeUnits(blocks, card.units, 16);
    return createClassic(merged.bytes, merged.known, meta);
}

/** Copies numbered blocks or pages into one buffer. */
export function mergeUnits(units, count, size) {
    const bytes = new Uint8Array(count * size);
    const known = new Uint8Array(count * size);
    for (const [index, unit] of units) {
        if (unit.bytes.length !== size || index >= count) throw new DumpError('invalidBlock', `${index}`);
        bytes.set(unit.bytes, index * size);
        known.set(unit.known, index * size);
    }
    return { bytes, known };
}

export const unitSize = (dump) => UNIT_SIZE[dump.family];
export const unitCount = (dump) => dump.bytes.length / unitSize(dump);

/** UID as bytes, or null when it was not read. */
export function getUid(dump) {
    if (dump.meta.uid) return dump.meta.uid;
    const { bytes, known } = dump;
    if (dump.family === 'classic') {
        const { uidSize } = decodeManufacturer(dump);
        return isKnown(known, 0, uidSize) ? bytes.slice(0, uidSize) : null;
    }
    if (!isKnown(known, 0, 8) || hidesUid(dump)) return null;
    return Uint8Array.from([...bytes.slice(0, 3), ...bytes.slice(4, 8)]);
}

/** Ultralight AES with Random ID answers zeros instead of its UID until a login (MF0AES(H)20, 8.5.2). */
const hidesUid = ({ card, bytes }) => card.id === 'ulaes' && bytes.subarray(0, 9).every((byte) => byte === 0);

/**
 * Groups blocks for display: Classic sectors, or a single group of pages.
 * @returns {{sector: number|null, first: number, count: number}[]}
 */
export function getSections(dump) {
    if (dump.family === 'ultralight') return [{ sector: null, first: 0, count: unitCount(dump) }];
    return Array.from({ length: dump.card.sectors }, (_, sector) => ({ sector, first: firstBlockOf(sector), count: blocksIn(sector) }));
}

/**
 * Splits a block or page into named fields.
 * @returns {{kind: string, start: number, end: number}[]} Absolute byte ranges, in order
 */
export function getFields(dump, unit) {
    const size = unitSize(dump);
    const base = unit * size;
    const split = (...parts) => {
        let at = base;
        return parts.map(([kind, length]) => ({ kind, start: at, end: (at += length) }));
    };
    if (dump.family === 'ultralight') return split(...ultralightFields(dump.card, unit));
    if (unit === 0) {
        return decodeManufacturer(dump).uidSize === 7
            ? split(['uid', 7], ['sak', 1], ['atqa', 2], ['manufacturer', 1], ...lastManufacturerBytes(dump.card))
            : split(['uid', 4], ['bcc', 1], ['sak', 1], ['atqa', 2], ['manufacturer', 3], ...lastManufacturerBytes(dump.card));
    }
    if (isTrailer(unit)) return split(['keyA', 6], ['access', 3], ['userByte', 1], ['keyB', 6]);
    if (getValue(dump, unit)) {
        return split(['value', 4], ['valueInverted', 4], ['value', 4], ['address', 1], ['addressInverted', 1], ['address', 1], ['addressInverted', 1]);
    }
    return split(['data', 16]);
}

/** Bytes 11-15 of block 0. Byte 11 is the load modulation status (MF1S50YYX_V1, figure 14). */
const lastManufacturerBytes = (card) => (card.ev1 ? [['loadMod', 1], ['manufacturer', 4]] : [['manufacturer', 5]]);

function ultralightFields({ userEnd, areas, locks, ntag }, page) {
    if (page === 0) return [['uid', 3], ['bcc', 1]];
    if (page === 1) return [['uid', 4]];
    if (page === 2) return [['bcc', 1], ['internal', 1], ['lock', 2]];
    if (page === 3) return [[ntag ? 'cc' : 'otp', 4]];
    if (page <= userEnd) return [['data', 4]];
    if (page === locks?.page) return [['lock', locks.size], ['reserved', 4 - locks.size]];
    const kind = areas.find(([first, last]) => page >= first && page <= last)?.[2] ?? 'reserved';
    return kind === 'pack' || kind === 'counter' ? [[kind, 2], ['reserved', 2]] : [[kind, 4]];
}

/** Decoded value block, or null. */
export function getValue(dump, block) {
    if (dump.family !== 'classic' || block === 0 || isTrailer(block)) return null;
    return isKnown(dump.known, block * 16, block * 16 + 16) ? decodeValue(dump.bytes, block * 16) : null;
}

/** Access conditions of a sector, or null when they were not read. */
export function getAccess(dump, sector) {
    const at = (firstBlockOf(sector) + blocksIn(sector) - 1) * 16 + 6;
    return isKnown(dump.known, at, at + 3) ? decodeAccess(dump.bytes[at], dump.bytes[at + 1], dump.bytes[at + 2]) : null;
}

/**
 * Facts shown in the summary bar. ATQA (MSB first) and SAK are what the card answers over the air, which
 * is not always what block 0 stores. `bccValid` is null when there is no BCC to check.
 */
export function getSummary(dump) {
    const { bytes, known, meta, card } = dump;
    const uid = getUid(dump);
    let { atqa = null, sak = null } = meta;
    let bccValid = null;
    if (dump.family === 'classic') {
        const { sakAt, atqaAt, uidSize, ...info } = decodeManufacturer(dump);
        bccValid = info.bccValid;
        if (sak === null && known[sakAt]) sak = realSak(bytes[sakAt]);
        if (!atqa && card.atqa && card.sak.includes(sak)) atqa = [0, card.atqa | (uidSize === 7 ? 0x40 : 0)];
        else if (!atqa && isKnown(known, atqaAt, atqaAt + 2)) atqa = [bytes[atqaAt + 1], bytes[atqaAt]];
    } else {
        if (isKnown(known, 0, 9) && !hidesUid(dump)) bccValid = ultralightBccValid(bytes);
        // The whole family answers the same (AN10833, 2.1). With Random ID the ATQA is 00 00.
        atqa ??= hidesUid(dump) ? [0, 0] : [0, 0x44];
        sak ??= 0;
    }
    return { uid, atqa, sak, bccValid, unknownBytes: known.reduce((n, k) => n + (k ? 0 : 1), 0) };
}

export function ultralightBccValid(bytes, at = 0) {
    return (0x88 ^ bytes[at] ^ bytes[at + 1] ^ bytes[at + 2]) === bytes[at + 3]
        && (bytes[at + 4] ^ bytes[at + 5] ^ bytes[at + 6] ^ bytes[at + 7]) === bytes[at + 8];
}

/** Stable key for data saved per card, such as markers. */
export function getCardKey(dump) {
    const uid = getUid(dump);
    return `${dump.card.id}:${uid ? hexRange({ bytes: uid, known: uid.map(() => 1) }, 0, uid.length, '') : dump.name}`;
}
