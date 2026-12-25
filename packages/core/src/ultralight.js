import { isKnown } from './bytes';

/** Static lock bytes, the same on the whole family: [byte, bit, first page, last page] in page 2. */
const STATIC_LOCKS = [
    ...[3, 4, 5, 6, 7].map((page) => [2, page, page, page]),
    ...[8, 9, 10, 11, 12, 13, 14, 15].map((page) => [3, page - 8, page, page]),
];
const STATIC_FREEZES = [[2, 0, 3, 3], [2, 1, 4, 9], [2, 2, 10, 15]];

/** Lists the lock bits of pages 16 and up. In the even layout, byte 2 holds the block-locking bits. */
function dynamicLocks({ locks, userEnd }) {
    if (!locks) return { locks: [], freezes: [] };
    if (locks.locks) return locks;
    const list = (step, firstByte) => Array.from({ length: Math.ceil((userEnd - 15) / step) }, (_, i) => {
        const first = 16 + i * step;
        return [firstByte + (i >> 3), i & 7, first, Math.min(first + step - 1, userEnd)];
    });
    return { locks: list(locks.step, 0), freezes: list(locks.blockStep, 2) };
}

/** Lock bits of a page as [byte, bit, first page, last page]: those that lock pages, and those that freeze lock bits. */
export const listLockBits = (card, page) => (page === 2 ? { locks: STATIC_LOCKS, freezes: STATIC_FREEZES } : dynamicLocks(card));

/** Joins ranges that touch. */
function joinRanges(ranges) {
    const out = [];
    for (const [first, last] of ranges.toSorted((a, b) => a[0] - b[0])) {
        const previous = out.at(-1);
        if (previous && first <= previous[1] + 1) previous[1] = Math.max(previous[1], last);
        else out.push([first, last]);
    }
    return out;
}

/**
 * Decodes the lock bytes in page 2, or the dynamic ones in the chip's own lock page.
 * @returns {{readOnly: number[][], frozen: number[][]}|null} Page ranges that can no longer be written, and
 *   ranges whose lock bits can no longer change. Null when the bytes were not read.
 */
export function decodeLocks({ card, bytes, known }, page) {
    const isStatic = page === 2;
    const { locks, freezes } = listLockBits(card, page);
    const base = page * 4;
    if (!isKnown(known, isStatic ? base + 2 : base, isStatic ? base + 4 : base + card.locks.size)) return null;
    const pick = (bits) => joinRanges(bits.filter(([byte, bit]) => (bytes[base + byte] >> bit) & 1).map(([, , first, last]) => [first, last]));
    return { readOnly: pick(locks), frozen: pick(freezes) };
}

/** Pages holding lock bytes. */
export const lockPages = ({ card, known }) => [2, card.locks?.page].filter((page) => page && page * 4 < known.length);

/** Pages with configuration bytes. */
export const configPages = ({ card }) => card.areas.filter(([, , kind]) => kind === 'config')
    .flatMap(([first, last]) => Array.from({ length: last - first + 1 }, (_, i) => first + i));

/** @returns {Array[]} What a configuration page says, as lines for `describeField`; empty when it was not read */
export function decodeConfig({ card, bytes, known }, page) {
    if (!isKnown(known, page * 4, page * 4 + 4)) return [];
    const readAt = (p, byte) => (known[p * 4 + byte] ? bytes[p * 4 + byte] : null);
    return card.config({ page, first: configPages({ card })[0], at: (byte) => bytes[page * 4 + byte], lastPage: card.units - 1, readAt });
}

/** @returns {Uint8Array|null} The key containing `page` in normal order, or null when it was not read */
export function decodeKey({ card, bytes, known }, page) {
    const [first] = card.areas.find(([from, to, kind]) => kind === 'key' && page >= from && page <= to);
    const start = (first + ((page - first) & ~3)) * 4;
    if (!isKnown(known, start, start + 16)) return null;
    const stored = bytes.slice(start, start + 16);
    if (stored.every((byte) => byte === 0)) return null;
    return card.orderKey(stored);
}
