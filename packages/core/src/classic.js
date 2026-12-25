import { isKnown } from './bytes';

/** Sectors 0-31 have 4 blocks, sectors 32-39 have 16. */
export const sectorOfBlock = (block) => (block < 128 ? block >> 2 : 32 + ((block - 128) >> 4));
export const firstBlockOf = (sector) => (sector < 32 ? sector * 4 : 128 + (sector - 32) * 16);
export const blocksIn = (sector) => (sector < 32 ? 4 : 16);
export const isTrailer = (block) => block === firstBlockOf(sectorOfBlock(block)) + blocksIn(sectorOfBlock(block)) - 1;

/**
 * Decodes the three access bytes of a sector trailer.
 * @returns {{groups: string[], valid: boolean}} C1C2C3 for access groups 0-3. `valid` is
 *   false when the inverted copies disagree, which makes a real card lock the sector.
 */
export function decodeAccess(b6, b7, b8) {
    const c1 = b7 >> 4, c2 = b8 & 15, c3 = b8 >> 4;
    const valid = (b6 & 15) === (~c1 & 15) && b6 >> 4 === (~c2 & 15) && (b7 & 15) === (~c3 & 15);
    const groups = [0, 1, 2, 3].map((i) => `${(c1 >> i) & 1}${(c2 >> i) & 1}${(c3 >> i) & 1}`);
    return { groups, valid };
}

// Which keys allow each operation (NXP MF1S50YYX_V1, tables 7 and 8). "decrement" also covers transfer and restore.
const DATA_RULES = {
    '000': { read: 'AB', write: 'AB', increment: 'AB', decrement: 'AB' },
    '010': { read: 'AB', write: '', increment: '', decrement: '' },
    '100': { read: 'AB', write: 'B', increment: '', decrement: '' },
    '110': { read: 'AB', write: 'B', increment: 'B', decrement: 'AB' },
    '001': { read: 'AB', write: '', increment: '', decrement: 'AB' },
    '011': { read: 'B', write: 'B', increment: '', decrement: '' },
    '101': { read: 'B', write: '', increment: '', decrement: '' },
    '111': { read: '', write: '', increment: '', decrement: '' },
};
const TRAILER_RULES = {
    '000': { keyAWrite: 'A', accessRead: 'A', accessWrite: '', keyBRead: 'A', keyBWrite: 'A' },
    '010': { keyAWrite: '', accessRead: 'A', accessWrite: '', keyBRead: 'A', keyBWrite: '' },
    '100': { keyAWrite: 'B', accessRead: 'AB', accessWrite: '', keyBRead: '', keyBWrite: 'B' },
    '110': { keyAWrite: '', accessRead: 'AB', accessWrite: '', keyBRead: '', keyBWrite: '' },
    '001': { keyAWrite: 'A', accessRead: 'A', accessWrite: 'A', keyBRead: 'A', keyBWrite: 'A' },
    '011': { keyAWrite: 'B', accessRead: 'AB', accessWrite: 'B', keyBRead: '', keyBWrite: 'B' },
    '101': { keyAWrite: '', accessRead: 'AB', accessWrite: 'B', keyBRead: '', keyBWrite: '' },
    '111': { keyAWrite: '', accessRead: 'AB', accessWrite: '', keyBRead: '', keyBWrite: '' },
};

/** A readable key B is plain data: the card refuses every memory access after a login with it (table 7, note 1). */
export const keyBUsable = (groups) => TRAILER_RULES[groups[3]].keyBRead === '';

/** Conditions that never let the access bits be written again. */
export const isPermanent = (groups) => TRAILER_RULES[groups[3]].accessWrite === '';

/** The eight conditions of the data blocks and of the trailer, in datasheet order. */
export const CONDITIONS = Object.keys(DATA_RULES);
CONDITIONS.sort((x, y) => parseInt(x, 2) - parseInt(y, 2));

/**
 * @param {number} group 0-2 for data blocks (5 blocks each in 16-block sectors), 3 for the trailer
 * @param {boolean} [manufacturer] Block 0: write-protected in the factory, whatever the access bits say (8.6.1)
 * @returns {Object<string, string>} Operation -> keys that allow it ('', 'A', 'B' or 'AB')
 */
export function permissions(groups, group, manufacturer = false) {
    if (group === 3) return TRAILER_RULES[groups[3]];
    const rules = DATA_RULES[groups[group]];
    return Object.fromEntries(Object.entries(rules).map(([op, keys]) => [
        op, manufacturer && op !== 'read' ? '' : keyBUsable(groups) ? keys : keys.replace('B', ''),
    ]));
}

/** The inverse of decodeAccess. @returns {number[]} Bytes 6 to 8 of the trailer */
export function encodeAccess(groups) {
    const [c1, c2, c3] = [0, 1, 2].map((bit) => groups.reduce((n, group, i) => n | (Number(group[bit]) << i), 0));
    return [((~c2 & 15) << 4) | (~c1 & 15), (c1 << 4) | (~c3 & 15), (c3 << 4) | c2];
}

/** @returns {{value: number, address: number}|null} Decoded value block, or null if it is not one */
export function decodeValue(bytes, start) {
    for (let i = 0; i < 4; i++) {
        const v = bytes[start + i];
        if (v !== bytes[start + 8 + i] || v !== (bytes[start + 4 + i] ^ 0xff)) return null;
    }
    const address = bytes[start + 12];
    if (address !== bytes[start + 14] || (address ^ 0xff) !== bytes[start + 13] || (address ^ 0xff) !== bytes[start + 15]) return null;
    const value = new DataView(bytes.buffer, bytes.byteOffset + start, 4).getInt32(0, true);
    return { value, address };
}

/** @returns {number[]} Value block: value, inverted value, value, then the address twice plain and twice inverted */
export function encodeValue(value, address) {
    const plain = [0, 8, 16, 24].map((shift) => (value >> shift) & 255);
    return [...plain, ...plain.map((byte) => byte ^ 255), ...plain, address, address ^ 255, address, address ^ 255];
}

/** Cards store their SAK with the top bit set (88, 98) but answer without it (08, 18). */
export const realSak = (stored) => stored & 0x7f;

const KNOWN_SAKS = [0x08, 0x09, 0x18, 0x19];

/**
 * Works out whether block 0 holds a 4-byte ID (NUID, followed by its BCC) or a 7-byte UID.
 *
 * The datasheets call everything after the ID "manufacturer data". That it starts with the SAK and the
 * ATQA is an observation from real cards. A 7-byte card can show 44 00 there whether it is a 1K or a 4K.
 */
export function decodeManufacturer({ bytes, known, meta }) {
    const looksLike = (sakAt) => isKnown(known, sakAt, sakAt + 3) && KNOWN_SAKS.includes(realSak(bytes[sakAt])) && bytes[sakAt + 2] === 0;
    const bccValid = isKnown(known, 0, 5) ? (bytes[0] ^ bytes[1] ^ bytes[2] ^ bytes[3]) === bytes[4] : null;
    const single = bccValid && looksLike(5) && (bytes[6] & 0xf0) === 0;
    const double = looksLike(7) && (bytes[8] & 0xf0) === 0x40;
    const uidSize = meta.uid?.length ?? (double && !single ? 7 : 4);
    return uidSize === 7 ? { uidSize, sakAt: 7, atqaAt: 8, bccValid: null } : { uidSize: 4, sakAt: 5, atqaAt: 6, bccValid };
}

/**
 * The 4-byte NUID that a 7-byte card uses when personalized with option UIDF3 (AN10927, chapter 6).
 * @param {Uint8Array} uid 7 bytes
 */
export function deriveNuid(uid) {
    const crc = (preset, data) => data.reduce((value, byte) => {
        let ch = (byte ^ value) & 0xff;
        ch = (ch ^ (ch << 4)) & 0xff;
        return ((value >> 8) ^ (ch << 8) ^ (ch << 3) ^ (ch >> 4)) & 0xffff;
    }, preset);
    const first = crc(0x6363, uid.slice(0, 3));
    const second = crc(first, uid.slice(3));
    return Uint8Array.from([((first >> 8) | 0x0f) & 0xef, first & 255, second >> 8, second & 255]);
}
