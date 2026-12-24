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
    const { locks, freezes } = isStatic ? { locks: STATIC_LOCKS, freezes: STATIC_FREEZES } : dynamicLocks(card);
    const base = page * 4;
    if (!isKnown(known, isStatic ? base + 2 : base, isStatic ? base + 4 : base + card.locks.size)) return null;
    const pick = (bits) => joinRanges(bits.filter(([byte, bit]) => (bytes[base + byte] >> bit) & 1).map(([, , first, last]) => [first, last]));
    return { readOnly: pick(locks), frozen: pick(freezes) };
}

/** Pages holding lock bytes. */
export const lockPages = ({ card, known }) => [2, card.locks?.page].filter((page) => page && page * 4 < known.length);

const hex = (byte) => byte.toString(16).padStart(2, '0').toUpperCase();

/** "Login needed from page X" as a line for `describeField`. */
const protection = (first, lastPage, readToo) => (first > lastPage ? ['authOff'] : [readToo ? 'authReadWrite' : 'authWrite', { page: first }]);

/** MF0ULx1 tables 5-8 and NTAG21x tables 8-11: they differ in the mirror and in the NFC counter. */
function passwordConfig(page, first, at, lastPage, readAt, ntag) {
    if (page === first) {
        const accessRead = readAt(first + 1, 0);
        const lines = [protection(at(3), lastPage, accessRead === null ? false : Boolean(accessRead & 0x80))];
        lines.push([at(0) & 4 ? 'strongModulation' : 'normalModulation']);
        if (ntag) {
            const mode = at(0) >> 6;
            // A page of 03h or lower turns the mirror off.
            lines.push(mode && at(2) > 3 ? [['', 'mirrorUid', 'mirrorCounter', 'mirrorBoth'][mode], { page: at(2), byte: (at(0) >> 4) & 3 }] : ['mirrorOff']);
        }
        return lines;
    }
    const access = at(0);
    const lines = [
        [access & 0x40 ? 'configLocked' : 'configOpen'],
        access & 7 ? ['authLimit', { count: access & 7 }] : ['authNoLimit'],
    ];
    if (ntag) lines.push([access & 0x10 ? (access & 8 ? 'nfcCounterProtected' : 'nfcCounterOn') : 'nfcCounterOff']);
    else lines.push(['vctid', { value: hex(at(1)) }]);
    return lines;
}

/** MF0ICU2, 7.5.8. AUTH0 and AUTH1 are byte 0 of pages 42 and 43. */
function ulcConfig(page, first, at, lastPage, readAt) {
    if (page !== first) return [[at(0) & 1 ? 'auth1Write' : 'auth1ReadWrite']];
    const auth1 = readAt(first + 1, 0);
    return [protection(at(0), lastPage, auth1 !== null && !(auth1 & 1))];
}

/** MF0AES(H)20 tables 7-15. */
function aesConfig(page, first, at, lastPage, readAt) {
    if (page === first) {
        const cnt = readAt(first + 1, 0);
        return [
            protection(at(3) & 0x7f, lastPage, cnt !== null && Boolean(cnt & 0x80)),
            [at(0) & 1 ? 'randomIdOn' : 'randomIdOff'],
            [at(0) & 2 ? 'secureMessagingOn' : 'secureMessagingOff'],
        ];
    }
    if (page === first + 1) {
        const limit = at(2) | ((at(3) & 3) << 8);
        return [
            [at(0) & 0x40 ? 'configLocked' : 'configOpen'],
            [at(0) & 8 ? 'counter2IncrementFree' : 'counter2IncrementAuth'],
            [at(0) & 4 ? 'counter2ReadFree' : 'counter2ReadAuth'],
            limit ? ['authLimit', { count: limit }] : ['authNoLimit'],
            ['vctid', { value: hex(at(1)) }],
        ];
    }
    return [
        [at(0) & 0x40 ? 'key0Locked' : 'key0Open'],
        [at(0) & 0x80 ? 'key1Locked' : 'key1Open'],
        ...(at(0) & 0x20 ? [['keyLocksFrozen']] : []),
    ];
}

const DECODERS = { ev1: passwordConfig, ntag: passwordConfig, ulc: ulcConfig, aes: aesConfig };

/** Pages with configuration bytes. */
export const configPages = ({ card }) => card.areas.filter(([, , kind]) => kind === 'config')
    .flatMap(([first, last]) => Array.from({ length: last - first + 1 }, (_, i) => first + i));

/** @returns {Array[]} What a configuration page says, as lines for `describeField`; empty when it was not read */
export function decodeConfig({ card, bytes, known }, page) {
    if (!isKnown(known, page * 4, page * 4 + 4)) return [];
    const readAt = (p, byte) => (known[p * 4 + byte] ? bytes[p * 4 + byte] : null);
    return DECODERS[card.config](page, configPages({ card })[0], (byte) => bytes[page * 4 + byte], card.units - 1, readAt, card.config === 'ntag');
}

/**
 * Keys are stored backwards: an AES key as a whole (MF0AES(H)20, table 19), a 3DES key in two
 * halves of 8 bytes (MF0ICU2, table 11).
 * @returns {Uint8Array|null} The key containing `page` in normal order, or null when it was not read
 */
export function decodeKey({ card, bytes, known }, page) {
    const [first] = card.areas.find(([from, to, kind]) => kind === 'key' && page >= from && page <= to);
    const start = (first + ((page - first) & ~3)) * 4;
    if (!isKnown(known, start, start + 16)) return null;
    const stored = bytes.slice(start, start + 16);
    if (stored.every((byte) => byte === 0)) return null;
    return card.config === 'ulc' ? Uint8Array.from([...stored.slice(0, 8).reverse(), ...stored.slice(8).reverse()]) : stored.reverse();
}
