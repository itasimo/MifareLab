import { isKnown } from '../../../core/bytes';
import { decodeManufacturer, isTrailer } from '../../../core/classic';
import { getValue } from '../../../core/dump';
import { MAD_AREAS, decodeMad, madCrc } from '../../../core/mad';

/** Updates the check byte, the copies inside a value block, the inverted access bits and the checksum of the directory. */
export function edit(before, after, index, put, fix) {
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
