import { describe, expect, it } from 'vitest';
import { audit } from '../src/audit';
import { parseHex } from '../src/bytes';
import { codeText, decompile } from '../src/decompile';
import { parseDump } from '../src/formats';
import { findHypotheses, parseFacts } from '../src/hypotheses';
import { dumpFromReading } from '../src/reading';
import { findSimilar } from '../src/similar';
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

    /** Blocks whose bytes in memory are `data` and a check made by `rule` from them and the block number. */
    const checked = (first, datas, rule, at) => Object.fromEntries(datas.map((data, i) => {
        const block = first + i;
        const memory = [...data];
        memory.splice(at, 0, rule(data, block) & 0xff);
        return [block, memory.map((byte) => byte.toString(16).padStart(2, '0')).join('')];
    }));
    const DATA = [[0x12, 0x34, 0x56], [0x00, 0x07, 0xd0], [0xa1, 0x02, 0x33], [0x41, 0x42, 0x43], [0x10, 0x00, 0x01], [0x7f, 0x80, 0x81]];
    it.each([
        ['sum8', -1, 3, (data, block) => data[0] + data[1] + data[2] - block],
        ['xor8_inv', 1, 0, (data, block) => ~(data[0] ^ data[1] ^ data[2] ^ block)],
        ['nibbles8', 0, 3, (data) => data.reduce((sum, byte) => sum + (byte >> 4) + (byte & 15), 0)],
    ])('find the rule of a check byte in every block: %s', (algorithm, sign, at, rule) => {
        const dump = sri4k(checked(40, DATA, rule, at));
        const checks = analyze(dump).fields.filter(({ role }) => role === 'checksum');
        expect(checks.map(({ start }) => start)).toEqual(DATA.map((_, i) => (40 + i) * 4 + at));
        expect(checks[1].refs[0]).toMatchObject({ kind: 'covers', algorithm, offset: sign * 41, start: 41 * 4 + (at ? 0 : 1) });
        if (sign) expect(codeText(decompile(dump, analyze(dump)))).toContain(`${algorithm}(`);
        // A block that breaks the rule is left alone; the others still follow it.
        const broken = analyze(sri4k({ ...checked(40, DATA, rule, at), 42: 'A1023300' })).fields.filter(({ role }) => role === 'checksum');
        expect(broken.map(({ start }) => start)).not.toContain(42 * 4 + at);
    });
    it('do not see a check byte in plain data', () => {
        const plain = Object.fromEntries(DATA.map((data, i) => [40 + i, [...data, 0x5a + i].map((byte) => byte.toString(16).padStart(2, '0')).join('')]));
        expect(analyze(sri4k(plain)).fields.some(({ role }) => role === 'checksum')).toBe(false);
    });
    it('find a log with a short date in every block, beside a block of another kind', () => {
        // Day, month and years in 16 bits, then an amount; the block after the log points at its newest entry.
        const entries = (count, type) => Object.fromEntries(Array.from({ length: count }, (_, i) => {
            const date = type === 'dos' ? ((44 << 9) | (5 << 5) | (10 + i)) : (((10 + i) << 11) | (5 << 7) | 24);
            return [60 + i, (date * 65536 + 100 * i + 25).toString(16).padStart(8, '0')];
        }));
        for (const type of ['dos', 'dmy']) {
            const dump = sri4k({ ...entries(5, type), 65: '9C3A77E1' });
            const dates = analyze(dump).fields.filter(({ role }) => role === 'date');
            expect(dates.map((field) => [field.start, valueOf(dump, field)])).toEqual(Array.from({ length: 5 }, (_, i) => [(60 + i) * 4, `2024-05-${10 + i}`]));
            // Three short dates in a row are too easy to meet by chance.
            expect(analyze(sri4k(entries(3, type))).fields.some(({ role }) => role === 'date')).toBe(false);
        }
    });

    const hexOf = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
    const xor = (a, b) => hexOf(parseHex(a).bytes.map((byte, i) => byte ^ parseHex(b).bytes[i]));
    const fieldAt = (dump, start) => analyze(dump).fields.find((field) => field.start === start);
    it('read a small number hidden by XOR with the UID', () => {
        // The UID ends with 02 03 04 05
        const dump = sri4k({ 40: xor('02030405', '00000007'), 41: '5A6B7C8D' });
        expect(fieldAt(dump, 160)).toMatchObject({ role: 'masked', opened: '0x00000007', refs: [{ kind: 'uid', xor: true }] });
        expect(codeText(decompile(dump, analyze(dump)))).toMatch(/0x00000007 \^/);
        expect(fieldAt(dump, 164)?.role).not.toBe('masked');
    });
    it('read a block hidden by XOR with another block only when it then passes the check of the others', () => {
        const rule = (data, block) => data[0] + data[1] + data[2] - block;
        const blocks = checked(40, DATA, rule, 3);
        const open = [0, 0, 9];
        const hidden = xor('9C3A77E1', hexOf([...open, rule(open, 50) & 0xff]));
        expect(fieldAt(sri4k({ ...blocks, 49: '9C3A77E1', 50: hidden }), 200)).toMatchObject({ role: 'masked', refs: [{ kind: 'xorWith', start: 196 }] });
        expect(fieldAt(sri4k({ ...blocks, 49: '9C3A77E1', 50: xor('9C3A77E1', '00000901') }), 200)?.role).not.toBe('masked');
    });
    it('find the pointer of a log, plain or masked', () => {
        const log = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [60 + i, ((((10 + i) << 11) | (5 << 7) | 24) * 65536 + 100 * i + 25).toString(16).padStart(8, '0')]));
        // The newest entry is the last, block 64
        const plain = fieldAt(sri4k({ ...log, 65: '00000004' }), 263);
        expect(plain).toMatchObject({ role: 'pointer', refs: [{ kind: 'pointsTo', start: 256, end: 260 }] });
        const masked = fieldAt(sri4k({ ...log, 65: xor('02030405', '00000005') }), 260);
        expect(masked).toMatchObject({ role: 'pointer', opened: '0x00000005' });
        expect(masked.refs.map(({ kind }) => kind)).toEqual(['uid', 'pointsTo']);
        expect(fieldAt(sri4k({ ...log, 65: '00000009' }), 263)?.role).not.toBe('pointer');
    });
    it('read three BCD bytes as day, month and year when the century follows them', () => {
        const dateOf = (blocks) => { const dump = sri4k(blocks); const field = analyze(dump).fields.find(({ role }) => role === 'date'); return [field.type, valueOf(dump, field)]; };
        expect(dateOf({ 40: '17052320' })).toEqual(['dmy6', '2023-05-17']);
        expect(dateOf({ 40: '17052300' })).toEqual(['ymd6', '2017-05-23']);
    });
    it('find a date counted again in days from an epoch, where it repeats', () => {
        const days = String((Date.UTC(2023, 4, 17) - Date.UTC(2000, 0, 1)) / 86400000).padStart(4, '0');
        const dump = sri4k({ 40: '17052023', 44: `5A01${days}`, 47: `6B02${days}` });
        const counts = analyze(dump).fields.filter(({ role }) => role === 'days');
        expect(counts.map(({ start, type, refs }) => [start, type, refs[0].epoch])).toEqual([[178, 'bcd', 2000], [190, 'bcd', 2000]]);
        expect(codeText(decompile(dump, analyze(dump)))).toContain('days_since(2000,');
        expect(analyze(sri4k({ 40: '17052023', 44: `5A01${days}` })).fields.some(({ role }) => role === 'days')).toBe(false);
    });
    it('offer to define the same field in blocks laid out the same way and in copies, never by value', () => {
        // A log of amounts in cents, and elsewhere one block with the same amount as the first entry.
        const log = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [60 + i, ((((10 + i) << 11) | (5 << 7) | 24) * 65536 + 100 * i + 25).toString(16).padStart(8, '0')]));
        const blocks = { ...log, 90: '00000019', 100: '12AB34CD', 110: '12AB34CD' };
        const amount = { start: 62 * 4 + 2, end: 62 * 4 + 4, name: 'amount_62', type: 'u16be', scale: 100, unit: '€' };
        const dump = sri4k(blocks);
        const { fields } = analyze(dump, { user: [amount] });
        const similar = findSimilar(dump, fields, fields.find(({ source }) => source === 'user'));
        expect(similar.map(({ unit, reason }) => [unit, reason])).toEqual([[61, 'layout'], [63, 'layout'], [60, 'layout'], [64, 'layout'], [65, 'layout']]);
        expect(similar[0]).toMatchObject({ start: 246, end: 248, name: 'amount_61' });
        expect(similar[0].text).toMatch(/^1.25 €$/);
        // The lone block with the same number is not offered: only the place counts.
        expect(similar.some(({ unit }) => unit === 90)).toBe(false);
        const copy = { start: 400, end: 404, name: 'serial', type: 'u32be' };
        const withCopy = analyze(dump, { user: [copy] }).fields;
        expect(findSimilar(dump, withCopy, withCopy.find(({ source }) => source === 'user')).map(({ start, reason, name }) => [start, reason, name])).toEqual([[440, 'copy', 'serial_copy_110']]);
    });
    it('find copies of a block at any distance, but not of small numbers', () => {
        expect(fieldAt(sri4k({ 40: '12AB34CD', 77: '12AB34CD' }), 308).refs).toEqual([{ kind: 'copyOf', start: 160, end: 164 }]);
        expect(analyze(sri4k({ 40: '00000005', 77: '00000005' })).fields.some(({ refs }) => refs.some(({ kind }) => kind === 'copyOf'))).toBe(false);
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
