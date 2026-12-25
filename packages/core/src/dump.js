import { DumpError, hexRange, isKnown } from './bytes';
import { FAMILIES, buildCard, cardsOf, findCard } from './cards';
import { blocksIn, decodeAccess, firstBlockOf } from './classic';

/**
 * @typedef {Object} Dump
 * @property {string} family Id of a family in `packages/core/cards/families`
 * @property {Object} card A card file of `packages/core/cards` with what its family adds: all that depends on the kind of card is asked to it
 * @property {Uint8Array} bytes Card memory
 * @property {Uint8Array} known 1 for each byte that was read, 0 for unknown ones
 * @property {Object} meta Extra data from the file: uid, atqa (MSB first), sak, version, signature, counters
 */

/**
 * @param {Object} [card] The card, when it is known; otherwise it is recognized from the memory
 * @param {string} [name] Name for a card that is not listed
 * @returns {Dump}
 */
export function createDump(family, bytes, known, meta = {}, card, name) {
    const { fixedSize, unitSize: size, unknownCard } = FAMILIES.get(family);
    const fits = ({ units, unitSize: own }) => !fixedSize || units * own === bytes.length;
    let found = card && fits(card) ? card : findCard(family, { bytes, known, meta });
    if (!found && unknownCard && bytes.length && bytes.length % size === 0) {
        const stand = unknownCard(bytes.length / size, name);
        found = stand && buildCard({ family, ...stand });
    }
    if (!found || bytes.length % found.unitSize || bytes.length < found.minUnits * found.unitSize) throw new DumpError('unsupportedSize', `${bytes.length}`);
    return { family, card: found, bytes, known, meta };
}

export const createClassic = (bytes, known, meta) => createDump('classic', bytes, known, meta);
export const createUltralight = (bytes, known, meta, card, name) => createDump('ultralight', bytes, known, meta, card, name);

/**
 * Builds a dump of a card with sectors from numbered blocks, leaving missing ones unknown.
 * @param {Map<number, {bytes: Uint8Array, known: Uint8Array}>} blocks
 * @param {Object} [stated] The card, when the file states it
 */
export function classicFromBlocks(blocks, meta, stated) {
    if (!blocks.size) throw new DumpError('noData');
    const last = Math.max(...blocks.keys());
    const cards = cardsOf('classic').toSorted((a, b) => a.units - b.units);
    // Otherwise pick the smallest card that fits.
    const card = stated
        ?? cards.find(({ exactOnly, units }) => exactOnly && blocks.size === units && last === units - 1)
        ?? cards.find(({ exactOnly, units }) => !exactOnly && last < units);
    if (!card || last >= card.units) throw new DumpError('unsupportedSize', `${last + 1}`);
    const merged = mergeUnits(blocks, card.units, 16);
    return createDump('classic', merged.bytes, merged.known, meta, card);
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

export const unitSize = (dump) => dump.card.unitSize;
export const unitCount = (dump) => dump.bytes.length / unitSize(dump);

/** Number of a block or page as the data sheet of the card gives it, which is not always its place in the file. */
export const unitNumber = (dump, unit) => dump.card.numberOf(dump, unit);
/** The unit with a number, or -1. */
export const unitByNumber = (dump, number) => Array.from({ length: unitCount(dump) }, (_, unit) => unitNumber(dump, unit)).indexOf(number);
/** Where a byte is, as "block+byte". */
export const placeOfByte = (dump, at) => `${unitNumber(dump, Math.floor(at / unitSize(dump)))}+${at % unitSize(dump)}`;

/** UID as bytes, or null when it was not read. */
export const getUid = (dump) => dump.meta.uid ?? dump.card.readUid(dump);

/**
 * Groups blocks for display: sectors, or a single group of pages.
 * @returns {{sector: number|null, first: number, count: number}[]}
 */
export const getSections = (dump) => dump.card.sectionsOf(dump);

/**
 * Splits a block or page into named fields.
 * @returns {{kind: string, start: number, end: number}[]} Absolute byte ranges, in order
 */
export function getFields(dump, unit) {
    let at = unit * unitSize(dump);
    return (dump.card.layout[unit] ?? dump.card.fieldsOf(dump, unit)).map(([kind, length]) => ({ kind, start: at, end: (at += length) }));
}

/** Decoded value block, or null. */
export const getValue = (dump, block) => dump.card.valueOf(dump, block);

/** Access conditions of a sector, or null when they were not read. */
export function getAccess(dump, sector) {
    const at = (firstBlockOf(sector) + blocksIn(sector) - 1) * 16 + 6;
    return isKnown(dump.known, at, at + 3) ? decodeAccess(dump.bytes[at], dump.bytes[at + 1], dump.bytes[at + 2]) : null;
}

/**
 * Facts shown in the summary bar. ATQA (MSB first) and SAK are what the card answers over the air, which
 * is not always what block 0 stores. `bccValid` is null when there is no BCC to check.
 */
export const getSummary = (dump) => ({ uid: getUid(dump), ...dump.card.identify(dump), unknownBytes: dump.known.reduce((n, k) => n + (k ? 0 : 1), 0) });

/** Check bytes of a 7-byte UID, as Type 2 tags store it. */
export function ultralightBccValid(bytes, at = 0) {
    return (0x88 ^ bytes[at] ^ bytes[at + 1] ^ bytes[at + 2]) === bytes[at + 3]
        && (bytes[at + 4] ^ bytes[at + 5] ^ bytes[at + 6] ^ bytes[at + 7]) === bytes[at + 8];
}

/** Stable key for data saved per card, such as markers. */
export function getCardKey(dump) {
    const uid = getUid(dump);
    return `${dump.card.id}:${uid ? hexRange({ bytes: uid, known: uid.map(() => 1) }, 0, uid.length, '') : dump.name}`;
}
