import { hexRange, isKnown, toHex } from './bytes';
import { decodeManufacturer, deriveNuid, isTrailer, realSak, sectorOfBlock } from './classic';
import { getSummary, getUid, getValue, ultralightBccValid, unitSize } from './dump';
import { NDEF_AID, decodeMad } from './mad';
import { decodeConfig, decodeKey, decodeLocks } from './ultralight';

const hexList = (bytes) => Array.from(bytes, toHex).join(' ');

/**
 * Explains a field of a block or page, following the NXP data sheets.
 * @returns {Array[]} Lines as [key, values], for the texts under `detail` in the language files
 */
export function describeField(dump, unit, kind) {
    const start = unit * unitSize(dump);
    return (dump.family === 'classic' ? describeClassic : describeUltralight)(dump, unit, kind, start);
}

function describeClassic(dump, block, kind, start) {
    const { bytes, known } = dump;
    if (block === 0) return isKnown(known, 0, 16) ? describeManufacturer(dump, kind) : [];
    const value = getValue(dump, block);
    if (value) return [['value', value], ...describeCopy(bytes, kind, start)];
    if (!isTrailer(block)) return [];
    if (kind === 'access') return isKnown(known, start + 6, start + 9) ? describeAccess(bytes.subarray(start + 6, start + 9)) : [];
    if (kind === 'userByte') return known[start + 9] ? describeUserByte(dump, block, bytes[start + 9]) : [];
    const at = { keyA: start, keyB: start + 10 }[kind];
    return at !== undefined && isKnown(known, at, at + 6) && bytes.subarray(at, at + 6).every((byte) => byte === 0) ? [['keyMasked']] : [];
}

/** Which copy of the value or address this is (MF1S50YYX_V1, 8.6.2.1). */
function describeCopy(bytes, kind, start) {
    const plain = bytes.subarray(start, start + 4);
    if (kind === 'value') return [['valuePlain', { bytes: hexList(plain), number: hexList([...plain].reverse()).replaceAll(' ', '') }]];
    if (kind === 'valueInverted') return [['valueInverted', { bytes: hexList(bytes.subarray(start + 4, start + 8)), plain: hexList(plain) }]];
    if (kind === 'address') return [['addressPlain']];
    return [['addressInverted', { byte: toHex(bytes[start + 13]), plain: toHex(bytes[start + 12]) }]];
}

/** Each half of the access bytes holds one of C1, C2 and C3 for the four groups of blocks (MF1S50YYX_V1, figure 10). */
function describeAccess([b6, b7, b8]) {
    const half = (byte, high) => (high ? byte >> 4 : byte & 15).toString(16).toUpperCase();
    return [
        ['accessByte6', { byte: toHex(b6), high: half(b6, true), low: half(b6) }],
        ['accessByte7', { byte: toHex(b7), high: half(b7, true), low: half(b7) }],
        ['accessByte8', { byte: toHex(b8), high: half(b8, true), low: half(b8) }],
        [((b6 ^ b7 >> 4) & 15) === 15 && ((b6 >> 4 ^ b8) & 15) === 15 && ((b7 ^ b8 >> 4) & 15) === 15 ? 'accessCopiesOk' : 'accessCopiesBad'],
    ];
}

function describeManufacturer(dump, kind) {
    const { bytes, card } = dump;
    const { uidSize, sakAt, atqaAt, bccValid } = decodeManufacturer(dump);
    if (kind === 'uid') {
        if (uidSize === 4) return [[nuidKind(bytes[0])]];
        const uid = getUid(dump);
        return [
            [uid[0] === 0x04 ? 'uidNxp' : 'uidOther', { code: toHex(uid[0]) }],
            ['uidLogin', { bytes: hexList(uid.slice(3)) }],
            ['uidNuid', { nuid: hexList(deriveNuid(uid)) }],
        ];
    }
    if (kind === 'bcc') return [bccValid ? ['bccOk'] : ['bccBad', { expected: toHex(bytes[0] ^ bytes[1] ^ bytes[2] ^ bytes[3]) }]];
    if (kind === 'sak') {
        const stored = bytes[sakAt];
        return [stored === realSak(stored) ? ['sakPlain'] : ['sakStored', { stored: toHex(stored), real: toHex(realSak(stored)) }], ['undocumented']];
    }
    if (kind === 'atqa') {
        const stored = [bytes[atqaAt + 1], bytes[atqaAt]];
        const { atqa } = getSummary(dump);
        const differs = atqa.some((byte, i) => byte !== stored[i]);
        return [differs ? ['atqaDiffers', { real: hexList(atqa) }] : ['atqaOrder', { real: hexList(atqa) }], ['undocumented']];
    }
    if (kind === 'loadMod' && card.ev1) {
        const mode = { 0x20: 'loadModStrong', 0x00: 'loadModNormal' }[bytes[11]];
        return mode ? [[mode]] : [];
    }
    return [];
}

/** Meaning of the first byte of a 4-byte ID (AN10927, table 1). */
function nuidKind(first) {
    if (first === 0x88) return 'nuidInvalid';
    if (first === 0xf8) return 'nuidReserved';
    if (first === 0x08) return 'nuidRandom';
    return (first & 15) === 15 ? 'nuidFixed' : 'nuidReused';
}

/** Byte 9 of a trailer: free to use, but MAD and NDEF sectors give it a meaning. */
function describeUserByte(dump, block, value) {
    const sector = sectorOfBlock(block);
    if (value === 0x69) return [['userByteFactory']];
    const mad = decodeMad(dump);
    if (sector === 0 && mad) return [['madByte', { version: mad.version }], [mad.multi ? 'madMulti' : 'madMono']];
    if (mad?.sectors.some((entry) => entry.sector === sector && entry.aid === NDEF_AID)) {
        return [['ndefByte', { version: `${value >> 6}.${(value >> 4) & 3}` }], [(value & 3) === 3 ? 'ndefReadOnly' : 'ndefWritable']];
    }
    return [];
}

function describeUltralight(dump, page, kind, start) {
    const { bytes, known, card } = dump;
    if (!isKnown(known, start, start + 4)) return kind === 'key' ? [['neverReadable']] : [];
    if (kind === 'uid' && page === 0) return [[bytes[0] === 0x04 ? 'uidNxp' : 'uidOther', { code: toHex(bytes[0]) }]];
    if (kind === 'bcc' && isKnown(known, 0, 9)) {
        const expected = page === 0 ? 0x88 ^ bytes[0] ^ bytes[1] ^ bytes[2] : bytes[4] ^ bytes[5] ^ bytes[6] ^ bytes[7];
        const stored = page === 0 ? bytes[3] : bytes[8];
        return [ultralightBccValid(bytes) || expected === stored ? ['bccOk'] : ['bccBad', { expected: toHex(expected) }]];
    }
    if (kind === 'lock') return describeLocks(dump, page);
    if (kind === 'otp' || kind === 'cc') return describeOtp(dump, kind);
    if (kind === 'counter') return [['counter', { value: bytes[start] | (bytes[start + 1] << 8) }]];
    if (kind === 'config') return decodeConfig(dump, page);
    if (kind === 'pwd' || kind === 'pack') return bytes.subarray(start, start + (kind === 'pwd' ? 4 : 2)).every((byte) => byte === 0) ? [['neverReadable']] : [];
    if (kind === 'key') {
        const key = decodeKey(dump, page);
        return key ? [['keyOrder', { key: hexRange({ bytes: key, known: key.map(() => 1) }, 0, 16, '') }]] : [['neverReadable']];
    }
    // The byte after the dynamic lock bytes is fixed, except on Ultralight AES, which returns 00.
    if (kind === 'reserved' && page === card.locks?.page && bytes[start + 3] === 0xbd) return [['alwaysBd']];
    return [];
}

/** Name of a field under `field` in the language files. A 4-byte Classic ID is a NUID, not a UID. */
export const fieldLabel = (dump, kind) => (kind === 'uid' && dump.family === 'classic' && decodeManufacturer(dump).uidSize === 4 ? 'nuid' : kind);

const formatRanges = (ranges) => ranges.map(([first, last]) => (first === last ? `${first}` : `${first}–${last}`)).join(', ');

export function describeLocks(dump, page) {
    const locks = decodeLocks(dump, page);
    if (!locks) return [];
    return [
        locks.readOnly.length ? ['locked', { pages: formatRanges(locks.readOnly) }] : ['lockedNone'],
        ...(locks.frozen.length ? [['frozen', { pages: formatRanges(locks.frozen) }]] : []),
    ];
}

export function describeOtp({ bytes }, kind) {
    const lines = [];
    // An Ultralight becomes a Type 2 tag when a capability container is written to its OTP page.
    if (bytes[12] === 0xe1) {
        lines.push(['cc', { version: `${bytes[13] >> 4}.${bytes[13] & 15}`, size: bytes[14] * 8 }], [(bytes[15] & 15) === 15 ? 'ndefReadOnly' : 'ndefWritable']);
    } else if (kind === 'otp') {
        const used = bytes.subarray(12, 16).reduce((n, byte) => n + byte.toString(2).replaceAll('0', '').length, 0);
        lines.push(['otpUsed', { count: used }]);
    }
    return [...lines, ['oneWay']];
}
