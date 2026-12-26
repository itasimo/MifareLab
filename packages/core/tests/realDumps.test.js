import { describe, expect, it } from 'vitest';
import { audit } from '../src/audit';
import { parseHex } from '../src/bytes';
import { codeText, decompile } from '../src/decompile';
import { parseDump } from '../src/formats';
import { findHypotheses, parseFacts } from '../src/hypotheses';
import { dumpFromReading } from '../src/reading';
import { analyze, valueOf } from '../src/structure';

// Cases met in tags read with a phone and in dumps found online.

const open = (text, name = 'file.nfc') => parseDump(name, new TextEncoder().encode(text));
const codeOf = (run) => { try { run(); } catch (error) { return error.code; } return null; };
const kinds = (dump) => analyze(dump).profile.kinds.map(({ id }) => id);

/** An NTAG213 with a short link, and what an older, longer one left behind. */
function tagReading(change = {}) {
    const start = '53221FE6BB730001C9480000E11012000103A00C340312D1010E5500687474703A2F2F612E746573';
    const memory = `${start}74FE0000696F732F69636F6E2E6A7067FE`.padEnd(160 * 2, '0') + '000000BD040000FF000500000000000000000000';
    const pages = {};
    for (let page = 0; page < 44; page += 4) pages[page] = memory.slice(page * 8, page * 8 + 32);
    pages[44] = `00000000${memory.slice(0, 24)}`;
    return { kind: 'pages', uid: '53221FBB730001', atqa: '0044', sak: 0, version: '0053040201000F03', signature: '00'.repeat(32), pages, ...change };
}
const idsOf = (reading) => audit(dumpFromReading(reading)).map(({ id }) => id);

describe('compatible NTAG', () => {
    it('is still an NTAG213 with its link', () => {
        const dump = dumpFromReading(tagReading());
        expect(dump.card.name).toBe('NTAG213');
        expect(kinds(dump)).toEqual(['ndef']);
    });
    it('is told from an original by its maker or its signature', () => {
        expect(idsOf(tagReading())).toContain('notOriginal');
        expect(idsOf(tagReading({ version: '0004040201000F03' }))).toContain('notOriginal');
        expect(idsOf(tagReading({ version: '0004040201000F03', signature: 'A5'.repeat(32) }))).not.toContain('notOriginal');
        expect(idsOf(tagReading({ version: '0004040201000F03', signature: undefined }))).not.toContain('notOriginal');
    });
    it('shows what an older message left', () => {
        expect(idsOf(tagReading())).toContain('ndefLeftover');
        const clean = tagReading();
        for (const page of [8, 12, 16]) clean.pages[page] = page === 8 ? `${clean.pages[8].slice(0, 20)}FE`.padEnd(32, '0') : '0'.repeat(32);
        expect(idsOf(clean)).not.toContain('ndefLeftover');
    });
});

describe('files that are not dumps', () => {
    it('says so for lists of keys and other text', () => expect(codeOf(() => open('# Keys\nFFFFFFFFFFFF\nA0A1A2A3A4A5\n'.repeat(60)))).toBe('noData'));
    it('names a card it does not support, with or without blocks', () => {
        expect(codeOf(() => open('{"FileType":"mfdes v2","Card":{"UID":"04268512A25680"}}', 'a.json'))).toBe('unsupportedDevice');
        expect(codeOf(() => open('{"id":"acme"}', 'a.json'))).toBe('noData');
    });
});

/** A 1K whose sectors only key B can top up. */
function classic(blocks) {
    const bytes = new Uint8Array(1024);
    bytes.set(parseHex('DEC0DE01C1880400C08E1CD751262026').bytes);
    for (let sector = 0; sector < 16; sector++) bytes.set(parseHex('A0A1A2A3A4A518778E69B0B1B2B3B4B5').bytes, sector * 64 + 48);
    for (const [block, hex] of Object.entries(blocks)) bytes.set(parseHex(hex).bytes, block * 16);
    return parseDump('card.bin', bytes);
}

it('does not take a counter that starts from the highest number for credit', () => {
    expect(kinds(classic({ 5: 'E20400001DFBFFFFE204000005FA05FA' }))).toContain('purse');
    const counter = kinds(classic({ 5: 'F7FFFF7F08000080F7FFFF7F05FA05FA' }));
    expect(counter).toContain('values');
    expect(counter).not.toContain('purse');
});

it('finds a checksum that covers each sector, even where little is written', () => {
    const { fields } = analyze(classic({
        4: '72004501449410810000A96AFFFF3F00', 5: '00000038000000000000000000000000', 6: '00000000000000000000000000000057',
        9: '000000000000001000000000F8010000', 10: '0080C0FFFF1FFF00000000000000009B', 14: '00000000000000000000000000FF1FE2',
    }));
    expect(fields.filter(({ role }) => role === 'checksum').map(({ start }) => start)).toEqual(expect.arrayContaining([111, 239]));
});

describe('files with damage', () => {
    it('lose only the byte that misses a digit', () => {
        const lines = Array.from({ length: 64 }, (_, block) => `Block ${block}: ${block === 16 ? '7B B6 95 34 19 E5 4A 73 BC 36 0F A7 F8 1D 3F B' : '00 '.repeat(16).trim()}`);
        const dump = open(`Filetype: Flipper NFC device\nVersion: 3\nDevice type: Mifare Classic\nUID: 0F 1C 44 FC\nATQA: 00 04\nSAK: 08\nMifare Classic type: 1K\nData format version: 2\n${lines.join('\n')}\n`);
        expect([...dump.known.subarray(256, 272)]).toEqual([...Array(15).fill(1), 0]);
        expect(dump.bytes[270]).toBe(0x3f);
    });
});

describe('dates', () => {
    const datesOf = (dump) => analyze(dump).fields.filter(({ role }) => role === 'date').map((field) => [field.start, field.type, valueOf(dump, field).slice(0, 10)]);
    it('are read in the column where the rides of a card agree, not one byte before', () => {
        // Same layout as an EasyCard: a sequence, then the time
        const dump = classic({ 13: '610FCD6E52110F004A001232A4331200', 16: '6110CC6E520000004A001233AABBCC00', 17: '6100CA6E52000A004A00120511223300' });
        expect(datesOf(dump).filter(([, type]) => type.startsWith('unix'))).toEqual([[209, 'unixle', '2013-10-28'], [257, 'unixle', '2013-10-28'], [273, 'unixle', '2013-10-28']]);
    });
    it('are not seen in text, round numbers and random bytes', () => {
        expect(datesOf(classic({ 1: '504C4100000000000000000000000000' }))).toEqual([]);
        expect(datesOf(classic({ 1: '00000000000000000000005F00000000' }))).toEqual([]);
        expect(datesOf(classic({ 1: '610FCD52A3990F124A771232A4331288' }))).toEqual([]);
    });
});

/** An SRI4K, blank but for the given blocks. */
function sri4k(blocks) {
    const all = Object.fromEntries(Array.from({ length: 128 }, (_, block) => [block, 'FFFFFFFF']));
    return dumpFromReading({ kind: 'st25tb', uid: 'D0021C0102030405', blocks: { ...all, 255: 'FFFFFFFE', ...blocks } });
}

describe('ST memories', () => {
    it('show blocks never written as padding', () => {
        const { fields } = analyze(sri4k({ 8: '01020304' }));
        expect(fields.filter(({ start, source }) => start >= 36 && source === 'auto').every(({ role }) => role === 'padding')).toBe(true);
        const dump = sri4k({ 8: '01020304' });
        const code = codeText(decompile(dump, analyze(dump)));
        expect(code).toMatch(/\d+ FF bytes/);
        expect(code).not.toContain('zero bytes');
    });
    it('show a backup whose blocks have a check byte that counts the address', () => {
        const blocks = { 16: 'E1123456', 17: 'D7ABCDEF', 18: 'E0000102', 19: 'E4040013', 20: 'DD123456', 21: 'D3ABCDEF', 22: 'DC000102', 23: 'E0040013' };
        const { fields } = analyze(sri4k(blocks));
        expect(fields.filter(({ role }) => role === 'checksum').map(({ start }) => start)).toEqual([64, 68, 72, 76, 80, 84, 88, 92]);
        expect(fields.find(({ start }) => start === 81).refs).toEqual([{ kind: 'copyOf', start: 65, end: 68 }]);
        const other = analyze(sri4k({ ...blocks, 20: 'DE123456', 21: 'D4ABCDEF', 22: 'DD000102' })).fields;
        expect(other.some(({ role }) => role === 'checksum')).toBe(false);
    });
});

describe('hypotheses about small numbers', () => {
    // Block 5 has the layout of a filament tag: weight and diameter; block 6 temperatures
    const dump = classic({ 5: 'FF6A13FFE80300000000E03F00000000', 6: '3700080001002D00E600BE0000000000' });
    const first = (sentence) => { const [best] = findHypotheses(dump, [], parseFacts(sentence)); return best && [best.start, best.type]; };
    it('finds them where they make sense', () => {
        expect(first('1000 g')).toEqual([84, 'u32le']);
        expect(first('55 °C')).toEqual([96, 'u16le']);
        expect(first('230 °C')).toEqual([104, 'u16le']);
        expect(first('190')).toEqual([106, 'u16le']);
        expect(first('77')).toBeUndefined();
    });
    it('finds numbers with decimals, also as floats', () => {
        expect(first('1.75 mm')).toEqual([88, 'f32le']);
        expect(first('5,5 h')).toEqual([96, 'u16le']);
        expect(parseFacts('1.75 mm')).toEqual([{ raw: '1.75', kind: 'number', value: 1.75 }]);
        expect(parseFacts('1.50')).toEqual([{ raw: '1.50', kind: 'amount', value: 150 }]);
    });
});
