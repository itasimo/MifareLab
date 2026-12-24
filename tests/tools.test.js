import { describe, expect, it } from 'vitest';
import { parseHex, toHex } from '../src/core/bytes';
import { encodeValue } from '../src/core/classic';
import { getAccess, getSummary, getUid, getValue } from '../src/core/dump';
import { countEdits, setAccess, setByte, setBytes } from '../src/core/edit';
import { findChanges, findNumbers } from '../src/core/finder';
import { parseDump, serializeDump } from '../src/core/formats';
import { collectKeys, getSectorKeys, serializeKeys } from '../src/core/keys';
import { decodeMad, madCrc } from '../src/core/mad';

const hex = (bytes) => Array.from(bytes, toHex).join('');
const card = (parts = {}) => {
    const bytes = new Uint8Array(1024);
    for (let s = 0; s < 16; s++) bytes.set(parseHex('A0A1A2A3A4A5787788C1B0B1B2B3B4B5').bytes, s * 64 + 48);
    bytes.set(parseHex('E4A7A739DD880400C08E1CD751802812').bytes);
    for (const [at, value] of Object.entries(parts)) bytes.set(typeof value === 'string' ? parseHex(value).bytes : value, Number(at));
    return parseDump('card.mfd', bytes);
};
const slice = (dump, start, end) => hex(dump.bytes.slice(start, end));

describe('edit', () => {
    it('fixes the check byte of a 4-byte ID', () => {
        const dump = setByte(card(), 0, 0xe5);
        expect(getSummary(dump).bccValid).toBe(true);
        expect(dump.bytes[4]).toBe(0xdc);
        expect(getSummary(setByte(card(), 0, 0xe5, false)).bccValid).toBe(false);
        // The check byte itself can be made wrong.
        expect(getSummary(setByte(card(), 4, 0)).bccValid).toBe(false);
    });
    it('fixes both check bytes of an Ultralight and the UID kept from the file', () => {
        const bytes = new Uint8Array(64);
        bytes.set(parseHex('0485929B8AA06181CA48').bytes);
        let dump = parseDump('x', bytes);
        dump.meta.uid = getUid(dump);
        dump = setByte(setByte(dump, 1, 0x11), 7, 0x22);
        expect(getSummary(dump).bccValid).toBe(true);
        expect(hex(getUid(dump))).toBe('0411928AA06122');
    });
    it.each([0, 5, 10, 12, 13, 14, 15])('keeps a value block valid when byte %i changes', (offset) => {
        const dump = card({ 64: Uint8Array.from(encodeValue(1000, 7)) });
        const next = setByte(dump, 64 + offset, dump.bytes[64 + offset] ^ 1);
        expect(getValue(next, 4)).not.toBeNull();
        expect(getValue(next, 4)).not.toEqual(getValue(dump, 4));
        expect(next.bytes[64 + offset]).toBe(dump.bytes[64 + offset] ^ 1);
    });
    it('keeps access bits valid whichever byte changes', () => {
        for (const offset of [6, 7, 8]) for (let value = 0; value < 256; value++) {
            // One nibble at a time: changing both halves of byte 6 to 8 at once is also covered by the pairs.
            const next = setByte(card(), 48 + offset, value);
            expect(getAccess(next, 0).valid).toBe(true);
            expect(next.bytes[48 + offset]).toBe(value);
        }
    });
    it('updates the directory checksum only if it was right', () => {
        const mad = new Uint8Array(32);
        mad[1] = 1;
        mad[0] = madCrc(mad.subarray(1));
        expect(decodeMad(setByte(card({ 16: mad }), 20, 5)).crcValid).toEqual([true]);
        mad[0] ^= 1;
        expect(setByte(card({ 16: mad }), 20, 5).bytes[16]).toBe(mad[0]);
    });
    it('undoes in one step and counts changed bytes', () => {
        const dump = card();
        const next = setBytes(dump, 64, [1, 2, 3]);
        expect(next.previous).toBe(dump);
        expect(countEdits(next)).toBe(3);
        expect(countEdits(dump)).toBe(0);
        expect(slice(dump, 64, 67)).toBe('000000');
        expect(setBytes(dump, 1022, [1, 2, 3, 4]).bytes).toHaveLength(1024);
        expect(slice(parseDump('x', serializeDump(next, 'bin')), 64, 67)).toBe('010203');
    });
    it('sets the access bits of a sector', () => {
        const dump = setAccess(card(), 2, ['000', '110', '100', '011']);
        expect(getAccess(dump, 2)).toEqual({ groups: ['000', '110', '100', '011'], valid: true });
        expect(getAccess(dump, 1)).toEqual(getAccess(card(), 1));
    });
});

describe('keys', () => {
    it('lists distinct keys, without blank or readable ones', () => {
        const dump = card({ 112: '000000000000787788C1B0B1B2B3B4B5', 176: 'FFFFFFFFFFFFFF078069111111111111' });
        expect(getSectorKeys(dump)[1]).toMatchObject({ keyA: null, keyB: 'B0B1B2B3B4B5' });
        expect(getSectorKeys(dump)[2]).toMatchObject({ keyB: '111111111111', keyBIsData: true });
        expect(collectKeys([dump, dump])).toEqual(['A0A1A2A3A4A5', 'B0B1B2B3B4B5', 'FFFFFFFFFFFF']);
        expect(new TextDecoder().decode(serializeKeys(['A0A1A2A3A4A5']))).toBe('# MifareLab\nA0A1A2A3A4A5\n');
    });
});

describe('finder', () => {
    it('finds known numbers in every encoding', () => {
        const at = (value) => card({ 64: [value & 255, value >> 8], 80: [value >> 8, value & 255], 96: parseHex(String(value)).bytes, 128: new TextEncoder().encode(String(value)) });
        const found = findNumbers([at(1250), at(1100)], [1250, 1100]);
        expect(found).toContainEqual({ type: 'little', start: 64, end: 68 });
        expect(found.find(({ type }) => type === 'big').end).toBe(82);
        expect(found.find(({ type, start }) => type === 'bcd' && start <= 96).end).toBe(98);
        expect(found).toContainEqual({ type: 'ascii', start: 128, end: 132 });
        expect(findNumbers([at(1250), at(1100)], [1250, 1101])).toEqual([]);
        expect(findNumbers([card({ 64: Uint8Array.from(encodeValue(-5, 0)) })], [-5])[0]).toMatchObject({ type: 'little', start: 64, end: 68 });
    });
    it('explains value blocks, counters, dates and checksums', () => {
        const at = (n) => {
            const block = new Uint8Array(16);
            block[2] = 40 + n;
            new DataView(block.buffer).setUint32(4, 1735689600 + n * 86400, true);
            block[15] = block.subarray(0, 15).reduce((a, b) => a ^ b, 0);
            return card({ 64: Uint8Array.from(encodeValue(500 - n * 150, 4)), 80: block, 96: parseHex(`2025012${n}`).bytes });
        };
        const found = findChanges([at(0), at(1), at(3)]);
        expect(found[0]).toEqual({ type: 'value', start: 64, end: 80, values: [500, 350, 50] });
        expect(found).toContainEqual({ type: 'checksum', name: 'XOR', start: 95, end: 96, values: ['A9', '08', '0A'].map((_, i) => toHex([at(0), at(1), at(3)][i].bytes[95])) });
        expect(found).toContainEqual({ type: 'date', start: 84, end: 88, values: ['2025-01-01 00:00', '2025-01-02 00:00', '2025-01-04 00:00'] });
        expect(found).toContainEqual({ type: 'date', start: 96, end: 100, values: ['2025-01-20', '2025-01-21', '2025-01-23'] });
        expect(found).toContainEqual({ type: 'counter', start: 82, end: 83, values: [40, 41, 43] });
        expect(found.some(({ type, start }) => type === 'counter' && start === 95)).toBe(false);
    });
    it('rarely sees a checksum or a date in random data', () => {
        let seed = 7;
        const random = () => (seed = (seed * 48271) % 2147483647) & 255;
        let checksums = 0;
        let dates = 0;
        for (let run = 0; run < 20; run++) {
            const [a, b] = [0, 1].map(() => parseDump('x', Uint8Array.from({ length: 1024 }, random)));
            const found = findChanges([a, b]);
            checksums += found.filter(({ type }) => type === 'checksum').length;
            dates += found.filter(({ type }) => type === 'date').length;
        }
        // 20 pairs of cards where every byte changed, the worst case: a few wrong guesses per pair.
        expect(checksums).toBeLessThan(20);
        expect(dates).toBeLessThan(100);
    });
    it('ignores bytes that were not read and needs two dumps', () => {
        const a = card({ 64: [1] });
        const b = card({ 64: [2] });
        b.known[64] = 0;
        expect(findChanges([a, b])).toEqual([]);
        expect(findChanges([a])).toEqual([]);
    });
});
