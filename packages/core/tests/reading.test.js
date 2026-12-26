import { describe, expect, it } from 'vitest';
import { hexRange } from '../src/bytes';
import { getSummary, unitCount } from '../src/dump';
import { parseDump, serializeDump } from '../src/formats';
import { PUBLIC_KEYS, getSectorKeys, parseKeys, serializeKeys } from '../src/keys';
import { bestFormat, dumpFromReading } from '../src/reading';

const ZERO = '00'.repeat(16);
const row = (dump, unit, size) => hexRange(dump, unit * size, (unit + 1) * size, '');

/** A 1K whose sectors open with FF…, except sector 1, which stays closed, and sector 2, where only key B opens. */
function classicReading(change = {}) {
    const blocks = {};
    for (let block = 0; block < 64; block++) if (block >> 2 !== 1) blocks[block] = block % 4 === 3 ? '000000000000FF078069000000000000' : ZERO;
    blocks[0] = 'DEC0DE01C1880400C08E1CD751262026';
    const keys = Array.from({ length: 16 }, (_, sector) => (sector === 1 ? { sector } : sector === 2 ? { sector, keyB: 'B0B1B2B3B4B5' } : { sector, keyA: 'FFFFFFFFFFFF' }));
    blocks[11] = '0000000000007F078869000000000000';
    return { kind: 'classic', uid: 'DEC0DE01', atqa: '0004', sak: 8, sectors: 16, blocks, keys, ...change };
}

const uid = ['04A1B299', 'C3D4E580', '72480000', 'E1101200'];
/** What a chip with this many readable pages answers to READ: after the last page it starts again from page 0. */
function pageReading(count, change = {}) {
    const page = (n) => uid[n % count] ?? (n % count).toString(16).padStart(8, '0');
    const pages = {};
    for (let start = 0; start < count; start += 4) pages[start] = [0, 1, 2, 3].map((i) => page(start + i)).join('');
    return { kind: 'pages', uid: '04A1B2C3D4E580', atqa: '0044', sak: 0, pages, ...change };
}

describe('ST cards', () => {
    /** What a chip with this many blocks answers, with a block that holds its own number. */
    const stReading = (code, count, change = {}) => {
        const blocks = Object.fromEntries(Array.from({ length: count }, (_, block) => [block, block.toString(16).padStart(2, '0').repeat(4)]));
        return { kind: 'st25tb', uid: `D002${(code << 2).toString(16).padStart(2, '0').toUpperCase()}0102030405`, blocks: { ...blocks, 5: 'FEFFFFFF', 6: 'FFFFFFFF', 255: 'FFFFFFFE' }, ...change };
    };
    it('are named by the code in the UID, with block 255 at the end', () => {
        for (const [code, count, id] of [[3, 128, 'srix4k'], [7, 128, 'sri4k'], [15, 64, 'sri2k'], [6, 16, 'sri512'], [12, 16, 'srt512']]) {
            const dump = dumpFromReading(stReading(code, count));
            expect(dump.card.id).toBe(id);
            expect(row(dump, count - 1, 4)).toBe((count - 1).toString(16).padStart(2, '0').toUpperCase().repeat(4));
            expect(row(dump, count, 4)).toBe('FFFFFFFE');
            expect(getSummary(dump)).toMatchObject({ unknownBytes: 0 });
        }
    });
    it('keep what was not read as unknown, and can be saved', () => {
        const dump = dumpFromReading(stReading(7, 128, { blocks: { 5: 'FEFFFFFF', 6: 'FFFFFFFF', 7: '01020304' } }));
        expect(row(dump, 7, 4)).toBe('01020304');
        expect(row(dump, 8, 4)).toBe('--------');
        const whole = dumpFromReading(stReading(7, 128));
        const format = bestFormat(whole);
        expect([...parseDump('card.nfc', serializeDump(whole, format.id)).bytes]).toEqual([...whole.bytes]);
    });
});

describe('MIFARE Classic', () => {
    it('puts the keys that worked in the trailers and leaves the others unknown', () => {
        const time = new Date(2026, 4, 3, 9, 8, 7).getTime();
        const dump = dumpFromReading(classicReading(), time);
        expect(dump.card.id).toBe('1k');
        expect(dump.time).toBe(time);
        expect(dump.name).toBe('DEC0DE01 2026-05-03 09-08-07');
        // With FF 07 80 key B is plain data, and the card gives it
        expect(row(dump, 3, 16)).toBe('FFFFFFFFFFFFFF078069000000000000');
        expect(row(dump, 7, 16)).toBe('--'.repeat(16));
        expect(row(dump, 11, 16)).toBe('------------7F078869B0B1B2B3B4B5');
        expect(getSectorKeys(dump)[2]).toMatchObject({ keyA: null, keyB: 'B0B1B2B3B4B5' });
        expect(getSummary(dump)).toMatchObject({ sak: 8, atqa: [0, 4] });
    });
    it('knows the card by its sectors', () => {
        for (const [sectors, sak, id] of [[5, 9, 'mini'], [16, 8, '1k'], [32, 0x19, '2k'], [40, 0x18, '4k']]) {
            expect(dumpFromReading(classicReading({ sectors, sak, blocks: { 0: classicReading().blocks[0] } })).card.id).toBe(id);
        }
    });
    it('says when no key opened anything', () => {
        expect(() => dumpFromReading(classicReading({ blocks: {} }))).toThrow('noKeys');
    });
    it('is saved without losing what is missing', () => {
        const dump = dumpFromReading(classicReading());
        const format = bestFormat(dump);
        expect(format.keepsUnknown(dump)).toBe(true);
        const again = parseDump('card.mct', serializeDump(dump, format.id));
        expect([...again.bytes]).toEqual([...dump.bytes]);
        expect([...again.known]).toEqual([...dump.known]);
    });
});

describe('Ultralight and NTAG', () => {
    it('stops where the memory starts again', () => {
        for (const [count, id] of [[16, 'ultralight'], [42, 'ntag203'], [44, 'ulc']]) {
            const dump = dumpFromReading(pageReading(count));
            expect(unitCount(dump)).toBe(count);
            expect(dump.card.name, id).not.toMatch(/\(/);
        }
    });
    it('believes the version, and hides the password', () => {
        const dump = dumpFromReading(pageReading(45, { version: '0004040201000F03', signature: 'AB'.repeat(32), counters: [{ index: 2, value: '010200' }] }));
        expect(dump.card.id).toBe('ntag213');
        expect(unitCount(dump)).toBe(45);
        expect(row(dump, 43, 4)).toBe('--------');
        expect(row(dump, 44, 4)).toBe('----002C');
        expect(dump.meta.counters[2]).toEqual({ value: 0x0201, tearing: 0 });
        expect(dump.meta.signature).toHaveLength(32);
        expect(bestFormat(dump).id).toBe('flipper');
    });
    it('keeps the size of a card whose last pages need a password', () => {
        const dump = dumpFromReading(pageReading(30, { version: '0004040201001303' }));
        expect(dump.card.id).toBe('ntag216');
        expect(unitCount(dump)).toBe(231);
        expect(row(dump, 29, 4)).toBe('0000001D');
        expect(row(dump, 30, 4)).toBe('--------');
    });
});

it('reads key lists', () => {
    expect(parseKeys('# mine\nffffffffffff\r\nA0 A1 A2 A3 A4 A5 # MAD\nFFFFFFFFFFFF\nnope\n')).toEqual(['FFFFFFFFFFFF', 'A0A1A2A3A4A5']);
    expect(parseKeys(new TextDecoder().decode(serializeKeys(PUBLIC_KEYS)))).toEqual(PUBLIC_KEYS);
});
