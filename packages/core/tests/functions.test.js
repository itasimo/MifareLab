import { describe, expect, it } from 'vitest';
import { CHECKSUMS } from '../src/checksums';
import { explainCall } from '../src/functions';
import { dumpFromReading } from '../src/reading';

// An ST memory of 4-byte blocks with made-up content.
const UID = 'D0021C0102030405';
const card = (blocks) => dumpFromReading({ kind: 'st25tb', uid: UID, blocks: { ...Object.fromEntries(Array.from({ length: 128 }, (_, b) => [b, 'FFFFFFFF'])), 255: 'FFFFFFFE', ...blocks } });

describe('functions of the code view', () => {
    it('add up a block step by step, counting its address, and agree with the rule', () => {
        // Block 8: three bytes of data and a check of sum8 with the address
        const data = [0x12, 0x34, 0x05];
        const check = (data.reduce((a, b) => a + b, 0) + 8) & 0xff;
        const dump = card({ 8: [...data, check].map((b) => b.toString(16).padStart(2, '0')).join('') });
        const call = { id: 'sum8', field: { start: 35, end: 36, type: 'u8' }, start: 32, end: 35, offset: 8, withUid: false };
        const info = explainCall(dump, call);
        expect(info.steps.map(({ value }) => value)).toEqual(['0x08', '0x1A', '0x4E', '0x53']);
        expect(info).toMatchObject({ family: 'sum', result: '0x53', stored: '0x53', matches: true });
        expect(info.args.map(({ name, value }) => `${name}=${value}`)).toEqual(['data=12 34 05', 'length=3', 'address=0x08']);
        expect(info.source.join('\n')).toContain('check += data[i];');
    });

    it('run every CRC to the result of the rule, and say when the stored one differs', () => {
        const dump = card({ 10: '11223344', 11: '5566AA00' });
        for (const rule of CHECKSUMS.filter(({ crc }) => crc)) {
            const info = explainCall(dump, { id: rule.id, field: { start: 44, end: 44 + rule.width, type: rule.width === 1 ? 'u8' : 'u16be' }, start: 40, end: 44, offset: 0, withUid: false });
            expect(info.result, rule.id).toBe(`0x${rule.compute(Uint8Array.from([0x11, 0x22, 0x33, 0x44])).toString(16).toUpperCase().padStart(rule.width * 2, '0')}`);
            expect(info.steps.at(-1).value, rule.id).toBe(info.result);
            expect(info.steps.filter(({ index }) => index !== null)).toHaveLength(4);
            expect(info.source[0], rule.id).toContain(`${rule.id}(const uint8_t *data, int length)`);
        }
        const constants = (id) => explainCall(dump, { id, field: { start: 44, end: 45, type: 'u8' }, start: 40, end: 44, offset: 0, withUid: false }).source.join('\n');
        expect(constants('crc8_mad')).toContain('crc = crc & 0x80 ? (crc << 1) ^ 0x1D : crc << 1;');
        expect(constants('crc_a')).toContain('crc = crc & 1 ? (crc >> 1) ^ 0x8408 : crc >> 1;');
        const mad = explainCall(dump, { id: 'crc8_mad', field: { start: 44, end: 45, type: 'u8' }, start: 40, end: 44, offset: 0, withUid: false });
        expect(mad.matches).toBe(false);
    });

    it('put the UID before the data when the rule counts it', () => {
        const info = explainCall(card({}), { id: 'xor8', field: { start: 44, end: 45, type: 'u8' }, start: 40, end: 42, offset: 0, withUid: true });
        expect(info.bytes).toHaveLength(10);
        expect(info.args[0].name).toBe('uid');
    });

    it('turn a UID round and count days from the start of a year', () => {
        const dump = card({});
        const reversed = explainCall(dump, { id: 'reverse', field: { start: 0, end: 8, type: 'hex' } });
        expect(reversed.steps).toHaveLength(9);
        expect(reversed.result.split(' ')).toHaveLength(8);
        // 2026-12-04 as a DOS date, big-endian, and its day count from 2000 in the next block
        const days = Math.round((Date.UTC(2026, 11, 4) - Date.UTC(2000, 0, 1)) / 86400000);
        const dos = ((2026 - 1980) << 9) | (12 << 5) | 4;
        const dated = card({ 20: dos.toString(16).padStart(4, '0') + days.toString(16).padStart(4, '0') });
        const info = explainCall(dated, { id: 'days_since', field: { start: 82, end: 84, type: 'u16be' }, epoch: 2000, date: { start: 80, end: 82, type: 'dosdatebe' } });
        expect(info).toMatchObject({ result: String(days), stored: String(days), matches: true });
        expect(info.steps[0].text).toBe('2000-01-01');
        expect(info.steps.at(-1).text).toBe('2026-12-04');
    });
});
