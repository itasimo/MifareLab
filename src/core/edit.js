import { isKnown } from './bytes';
import { blocksIn, decodeManufacturer, encodeAccess, firstBlockOf, isTrailer } from './classic';
import { getValue } from './dump';
import { MAD_AREAS, decodeMad, madCrc } from './mad';

/**
 * Changes one byte and returns a new dump that remembers the old one in `previous`.
 * @param {boolean} [fix] Also update the bytes that depend on it: check bytes, the copies inside a value
 *   block, the inverted access bits and the checksum of the application directory. Editing a check byte
 *   itself never triggers a fix, so wrong ones can still be written on purpose.
 */
export function setByte(dump, index, value, fix = true) {
    const next = { ...dump, bytes: dump.bytes.slice(), known: dump.known.slice(), meta: { ...dump.meta }, previous: dump };
    const put = (at, byte) => {
        next.bytes[at] = byte;
        next.known[at] = 1;
    };
    put(index, value);
    if (dump.family === 'classic') editClassic(dump, next, index, put, fix);
    else editUltralight(next, index, put, fix);
    return next;
}

function editClassic(before, after, index, put, fix) {
    const { bytes, known } = after;
    const block = index >> 4;
    const offset = index & 15;
    if (block === 0) {
        const { uidSize } = decodeManufacturer(before);
        if (offset >= uidSize) return;
        if (after.meta.uid) after.meta.uid = bytes.slice(0, uidSize);
        if (fix && uidSize === 4 && isKnown(known, 0, 4)) put(4, bytes[0] ^ bytes[1] ^ bytes[2] ^ bytes[3]);
        return;
    }
    if (!fix) return;
    if (isTrailer(block)) {
        if (offset >= 6 && offset <= 8) fixAccess(before.bytes[index], block * 16, offset, bytes, put);
        return;
    }
    if (getValue(before, block)) {
        const base = block * 16;
        // Bytes 4-7, 13 and 15 are inverted copies.
        const inverted = (at) => (at >= 4 && at < 8) || at === 13 || at === 15;
        const plain = inverted(offset) ? bytes[index] ^ 255 : bytes[index];
        const copies = offset < 12 ? [0, 4, 8].map((at) => at + (offset & 3)) : [12, 13, 14, 15];
        for (const at of copies) put(base + at, inverted(at) ? plain ^ 255 : plain);
    }
    const area = MAD_AREAS.findIndex(({ start, end }) => index > start && index < end);
    if (area >= 0 && decodeMad(before)?.crcValid[area]) {
        const { start, end } = MAD_AREAS[area];
        put(start, madCrc(bytes.subarray(start + 1, end)));
    }
}

/** Every access bit is stored twice, once inverted. Only the partner of a nibble that changed is updated. */
const ACCESS_PARTNERS = { '6h': '8l', '6l': '7h', '7h': '6l', '7l': '8h', '8h': '7l', '8l': '6h' };

function fixAccess(old, base, offset, bytes, put) {
    for (const half of ['h', 'l']) {
        const shift = half === 'h' ? 4 : 0;
        const nibble = (bytes[base + offset] >> shift) & 15;
        if (nibble === ((old >> shift) & 15)) continue;
        const [partner, partnerHalf] = ACCESS_PARTNERS[`${offset}${half}`];
        const at = base + Number(partner);
        put(at, partnerHalf === 'h' ? (bytes[at] & 0x0f) | ((~nibble & 15) << 4) : (bytes[at] & 0xf0) | (~nibble & 15));
    }
}

function editUltralight(after, index, put, fix) {
    const { bytes, known } = after;
    if (index === 3 || index > 7) return;
    if (after.meta.uid) after.meta.uid = Uint8Array.from([...bytes.slice(0, 3), ...bytes.slice(4, 8)]);
    if (!fix) return;
    if (index < 3 && isKnown(known, 0, 3)) put(3, 0x88 ^ bytes[0] ^ bytes[1] ^ bytes[2]);
    if (index > 3 && isKnown(known, 4, 8)) put(8, bytes[4] ^ bytes[5] ^ bytes[6] ^ bytes[7]);
}

/** Writes consecutive bytes as a single change that can be undone in one step. */
export function setBytes(dump, start, values, fix = true) {
    let next = dump;
    values.forEach((value, i) => {
        if (start + i < dump.bytes.length) next = setByte(next, start + i, value, fix);
    });
    return next === dump ? dump : { ...next, previous: dump };
}

/** Replaces the access bits of a sector. */
export function setAccess(dump, sector, groups) {
    const at = (firstBlockOf(sector) + blocksIn(sector) - 1) * 16 + 6;
    return setBytes(dump, at, encodeAccess(groups), false);
}

/** Bytes that differ from the version before any edit. */
export function countEdits(dump) {
    let original = dump;
    while (original.previous) original = original.previous;
    return dump.bytes.reduce((n, byte, i) => n + (byte !== original.bytes[i] || dump.known[i] !== original.known[i] ? 1 : 0), 0);
}

