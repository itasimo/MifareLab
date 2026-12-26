import { describe, expect, it } from 'vitest';
import { CHECKSUMS, crc, solveChecksum } from '../src/checksums';
import { interpret, readBits, readField } from '../src/decoders';

const dump = (...bytes) => ({ bytes: Uint8Array.from(bytes), known: new Uint8Array(bytes.length).fill(1) });
const read = (type, ...bytes) => readField(dump(...bytes), { start: 0, end: bytes.length, type })?.text;

describe('field types', () => {
    it.each([
        ['u16le', [0x34, 0x12], '4660'], ['u16be', [0x12, 0x34], '4660'], ['i16le', [0xfe, 0xff], '-2'], ['i32be', [0xff, 0xff, 0xff, 0xff], '-1'],
        ['u24be', [1, 0, 0], '65536'], ['u32le', [0xff, 0xff, 0xff, 0xff], '4294967295'], ['bcd', [0x12, 0x50], '1250'], ['bcd', [0x1a], undefined],
        ['unixbe', [0x65, 0x92, 0x00, 0x80], '2024-01-01 00:00:00'], ['ymd8', [0x20, 0x27, 0x06, 0x30], '2027-06-30'], ['dmy6', [0x30, 0x06, 0x27], '2027-06-30'],
        ['ymd6', [0x27, 0x02, 0x30], undefined], ['days1997', [0, 0], '1997-01-01'], ['days2000', [0, 31], '2000-02-01'], ['minutes', [0x05, 0x9f], '23:59'], ['minutes', [0x05, 0xa0], undefined],
        // 2024-05-17 13:45:10 as a FAT date and time
        ['dosbe', [0x58, 0xb1, 0x6d, 0xa5], '2024-05-17 13:45:10'], ['dosdatele', [0xb1, 0x58], '2024-05-17'],
        // The same day with day, month and years from 2000 in 5, 4 and 7 bits
        ['dmy16be', [0x8a, 0x98], '2024-05-17'], ['dmy16le', [0x98, 0x8a], '2024-05-17'], ['dmy16be', [0x8e, 0x98], undefined],
        ['text', [0x43, 0x69, 0x61, 0x6f, 0, 0], 'Ciao'], ['text', [0xe8], 'è'], ['bool', [1], 'true'], ['bool', [2], undefined], ['hex', [1, 0xab], '01 AB'],
    ])('%s %j', (type, bytes, text) => expect(read(type, ...bytes)).toBe(text));

    it('reads bits in both orders, also across bytes', () => {
        expect(readBits([0b00010110, 0b10000000], 3, 6)).toBe(0b101101);
        expect(readBits([0b00010110, 0b00000001], 1, 8, true)).toBe(0b10001011);
        // EN 1545 style: 14 bits of days, then 11 of minutes
        const bits = (10000).toString(2).padStart(14, '0') + (615).toString(2).padStart(11, '0') + '0000000';
        const card = dump(...bits.match(/.{8}/g).map((byte) => parseInt(byte, 2)));
        expect(readField(card, { start: 0, end: 2, type: 'days1997', bits: [0, 14] }).text).toBe('2024-05-19');
        expect(readField(card, { start: 0, end: 4, type: 'minutes', bits: [14, 11] }).text).toBe('10:15');
    });

    it('scales numbers, adds units and names values', () => {
        const at = { start: 0, end: 2, type: 'u16le' };
        expect(readField(dump(0xe2, 4), { ...at, scale: 100, unit: '€' })).toEqual({ text: '12.50 €', number: 1250 });
        expect(readField(dump(2, 0), { ...at, values: { 2: 'student' } }).text).toBe('student');
        expect(readField({ bytes: Uint8Array.of(1, 2), known: Uint8Array.of(1, 0) }, at)).toBe(null);
    });

    it('reads every wider type from a single byte, but only exact ones from a selection', () => {
        const card = dump(1, 0, 0, 0, 0);
        expect(interpret(card, 0, 1).map(({ type }) => type)).toEqual(expect.arrayContaining(['u8', 'u16le', 'u32be']));
        expect(interpret(card, 0, 2).every(({ end }) => end === 2)).toBe(true);
        expect(interpret(card, 4, 5).some(({ type }) => type === 'u16le')).toBe(false);
    });
});

describe('checksums', () => {
    it('match the published check values for "123456789"', () => {
        const data = new TextEncoder().encode('123456789');
        const sum = (id) => CHECKSUMS.find((entry) => entry.id === id).compute(data);
        expect([sum('crc8'), sum('crc8_maxim'), sum('crc16_ccitt'), sum('crc16_xmodem'), sum('crc_a'), sum('crc_b'), sum('crc16_modbus'), sum('crc16_arc')])
            .toEqual([0xf4, 0xa1, 0x29b1, 0x31c3, 0xbf05, 0x906e, 0x4b37, 0xbb3d]);
    });

    let seed = 3;
    const random = () => (seed = (seed * 48271) % 2147483647) & 255;
    /** Dumps of 32 bytes whose bytes 20 on hold a checksum of bytes 4-19. */
    const samples = (count, width, compute, useUid) => Array.from({ length: count }, () => {
        const uid = Uint8Array.from({ length: 4 }, random);
        const bytes = Uint8Array.from({ length: 32 }, random);
        const sum = compute(useUid ? Uint8Array.from([...uid, ...bytes.subarray(4, 20)]) : bytes.subarray(4, 20));
        if (width === 1) bytes[20] = sum;
        else bytes.set([sum & 255, sum >> 8], 20);
        return { bytes, uid };
    });
    const ranges = Array.from({ length: 18 }, (_, start) => [start, 20]);

    it('finds a known algorithm, its range and whether the UID counts', () => {
        const [best] = solveChecksum(samples(3, 2, crc({ width: 16, poly: 0x1021, init: 0xffff }), true), { at: 20, width: 2, ranges });
        expect(best).toMatchObject({ name: 'CRC-16 CCITT', order: 'le', start: 4, end: 20, uid: true });
    });

    it('works out a CRC nobody listed', () => {
        const odd = crc({ width: 8, poly: 0x9b, init: 0x5a, xorout: 0x33 });
        const [best] = solveChecksum(samples(6, 1, odd, false), { at: 20, width: 1, ranges });
        expect(best).toMatchObject({ name: 'CRC-8 poly 9B', start: 4, end: 20 });
        const wide = crc({ width: 16, poly: 0x3d65, init: 0x1234, reflected: true });
        expect(solveChecksum(samples(4, 2, wide, false), { at: 20, width: 2, ranges: [[4, 20]] })[0]).toMatchObject({ name: 'CRC-16 poly 3D65 (reflected)', order: 'le' });
    });

    it('says nothing when the evidence is not enough', () => {
        expect(solveChecksum(samples(1, 1, () => 7, false), { at: 20, width: 1, ranges })).toEqual([]);
        for (let i = 0; i < 20; i++) expect(solveChecksum(samples(3, 1, random, false), { at: 20, width: 1, ranges })).toEqual([]);
    });
});
