import { hexRange, isKnown, toHex } from '../../../src/bytes';
import { ultralightBccValid } from '../../../src/dump';
import { decodeConfig, decodeKey, decodeLocks } from '../../../src/ultralight';

/** Explains a field of a page, following the NXP data sheets. */
export function describe(dump, page, kind) {
    const start = page * 4;
    const { bytes, known, card } = dump;
    if (!isKnown(known, start, start + 4)) return kind === 'key' ? [['neverReadable']] : [];
    if (kind === 'uid' && page === 0) return [[bytes[0] === 0x04 ? 'uidNxp' : 'uidOther', { code: toHex(bytes[0]) }]];
    if (kind === 'uid') return [['uidRest']];
    if (kind === 'internal') return [['internal']];
    if (kind === 'bcc' && isKnown(known, 0, 9)) {
        const expected = page === 0 ? 0x88 ^ bytes[0] ^ bytes[1] ^ bytes[2] : bytes[4] ^ bytes[5] ^ bytes[6] ^ bytes[7];
        const stored = page === 0 ? bytes[3] : bytes[8];
        return [ultralightBccValid(bytes) || expected === stored ? ['bccOk'] : ['bccBad', { expected: toHex(expected) }]];
    }
    if (kind === 'lock') return describeLocks(dump, page);
    if (kind === 'otp' || kind === 'cc') return describeOtp(dump, kind);
    if (kind === 'counter') return [['counter', { value: bytes[start] | (bytes[start + 1] << 8) }]];
    if (kind === 'config') return decodeConfig(dump, page);
    if (kind === 'pwd' || kind === 'pack') return bytes.subarray(start, start + (kind === 'pwd' ? 4 : 2)).every((byte) => byte === 0) ? [['neverReadable']] : [[kind === 'pwd' && bytes.subarray(start, start + 4).every((byte) => byte === 0xff) ? 'passwordFactory' : 'passwordStored']];
    if (kind === 'key') {
        const key = decodeKey(dump, page);
        return key ? [['keyOrder', { key: hexRange({ bytes: key, known: key.map(() => 1) }, 0, 16, '') }]] : [['neverReadable']];
    }
    // The byte after the dynamic lock bytes is fixed, except on Ultralight AES, which returns 00.
    if (kind === 'reserved' && page === card.locks?.page && bytes[start + 3] === 0xbd) return [['alwaysBd']];
    return kind === 'reserved' ? [['reservedData']] : [];
}

const formatRanges = (ranges) => ranges.map(([first, last]) => (first === last ? `${first}` : `${first}–${last}`)).join(', ');

function describeLocks(dump, page) {
    const locks = decodeLocks(dump, page);
    if (!locks) return [];
    return [
        locks.readOnly.length ? ['locked', { pages: formatRanges(locks.readOnly) }] : ['lockedNone'],
        ...(locks.frozen.length ? [['frozen', { pages: formatRanges(locks.frozen) }]] : []),
    ];
}

function describeOtp({ bytes }, kind) {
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
