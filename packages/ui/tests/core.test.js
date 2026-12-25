import { describe, expect, it } from 'vitest';
import { parseHex, toHex } from '@mifarelab/core/bytes';
import { decodeAccess, decodeValue, keyBUsable, permissions, sectorOfBlock } from '@mifarelab/core/classic';
import { diffDumps } from '@mifarelab/core/diff';
import { getAccess, getFields, getSections, getSummary, getUid, getValue } from '@mifarelab/core/dump';
import { FORMATS, parseDump, serializeDump } from '@mifarelab/core/formats';
import { LANGUAGES } from '../src/lang';

const encode = (text) => new TextEncoder().encode(text);
const hex = (bytes) => Array.from(bytes, toHex).join('');
const load = (text, name = 'card') => parseDump(name, encode(text));

/** Classic card with a 4-byte UID and factory trailers. */
function classicBytes(blocks = 64) {
    const bytes = new Uint8Array(blocks * 16);
    bytes.set(parseHex('E4A7A739DD880400C08E1CD751802812').bytes);
    for (let b = 0; b < blocks; b++) {
        if (b < 128 ? b % 4 === 3 : b % 16 === 15) bytes.set(parseHex('FFFFFFFFFFFFFF078069FFFFFFFFFFFF').bytes, b * 16);
    }
    return bytes;
}

/** NTAG/Ultralight memory with valid UID checksums. */
function ultralightBytes(pages) {
    const bytes = new Uint8Array(pages * 4);
    bytes.set(parseHex('0485929B8AA06181CA480F00E1106D00').bytes);
    return bytes;
}

describe('classic', () => {
    it('maps blocks to sectors on 4K cards', () => {
        expect([0, 3, 4, 127, 128, 143, 144, 255].map(sectorOfBlock)).toEqual([0, 0, 1, 31, 32, 32, 33, 39]);
        const dump = parseDump('4k.mfd', classicBytes(256));
        const sections = getSections(dump);
        expect(sections).toHaveLength(40);
        expect(sections.reduce((n, s) => n + s.count, 0)).toBe(256);
        expect(getAccess(dump, 39)).toEqual({ groups: ['000', '000', '000', '001'], valid: true });
    });

    it('decodes access bits', () => {
        expect(decodeAccess(0xff, 0x07, 0x80)).toEqual({ groups: ['000', '000', '000', '001'], valid: true });
        // Values from the original project's sample card.
        expect(decodeAccess(0x78, 0x77, 0x88)).toEqual({ groups: ['100', '100', '100', '011'], valid: true });
        expect(decodeAccess(0xff, 0xff, 0xff).valid).toBe(false);
    });

    it('drops key B permissions when key B is readable', () => {
        const factory = ['000', '000', '000', '001'];
        expect(keyBUsable(factory)).toBe(false);
        expect(permissions(factory, 0).write).toBe('A');
        expect(permissions(['100', '100', '100', '011'], 0)).toEqual({ read: 'AB', write: 'B', increment: '', decrement: '' });
    });

    it('decodes value blocks, including negative values', () => {
        expect(decodeValue(parseHex('9CFFFFFF630000009CFFFFFF05FA05FA').bytes, 0)).toEqual({ value: -100, address: 5 });
        expect(decodeValue(parseHex('9CFFFFFF630000009CFFFFFF05FA05FB').bytes, 0)).toBeNull();
    });

    it('reads 4-byte and 7-byte UIDs', () => {
        const four = parseDump('a.mfd', classicBytes());
        expect(getSummary(four)).toMatchObject({ atqa: [0x00, 0x04], sak: 0x08, bccValid: true });
        const bytes = classicBytes();
        bytes.set(parseHex('04112233445566184200A1B2C3D4E5F6').bytes);
        const seven = parseDump('b.mfd', bytes);
        expect(hex(getUid(seven))).toBe('04112233445566');
        expect(getSummary(seven)).toMatchObject({ atqa: [0x00, 0x42], sak: 0x18, bccValid: null });
    });

    it('accepts an unusual SAK, which crashed the old parser', () => {
        const bytes = classicBytes();
        bytes.set([0x20, 0x44, 0x03], 5);
        expect(getSummary(parseDump('a.mfd', bytes)).sak).toBe(0x20);
    });

    it('always covers a block completely with fields', () => {
        const bytes = classicBytes(256);
        bytes.set(parseHex('9CFFFFFF630000009CFFFFFF05FA05FA').bytes, 16);
        const dump = parseDump('a.mfd', bytes);
        expect(getValue(dump, 1).value).toBe(-100);
        for (let b = 0; b < 256; b++) {
            const fields = getFields(dump, b);
            expect(fields[0].start).toBe(b * 16);
            expect(fields.at(-1).end).toBe(b * 16 + 16);
        }
    });
});

describe('formats', () => {
    it.each([[20, 'mini'], [64, '1k'], [72, '1k-ev1'], [128, '2k'], [256, '4k']])('identifies %i-block binaries', (blocks, id) => {
        expect(parseDump('x', classicBytes(blocks)).card.id).toBe(id);
    });

    it.each([[16, 'ul'], [20, 'ul11'], [41, 'ul21'], [48, 'ulc'], [60, 'ulaes'], [42, 'ntag203'], [45, 'ntag213'], [135, 'ntag215'], [231, 'ntag216'],
        // Dumps missing the last page, which the original code listed as supported.
        [19, 'ul11'], [40, 'ul21'], [47, 'ulc'], [59, 'ulaes']])('identifies %i-page binaries', (pages, id) => {
        const dump = parseDump('x', ultralightBytes(pages));
        expect(dump.card.id).toBe(id);
        const last = getFields(dump, pages - 1);
        expect(last.at(-1).end).toBe(pages * 4);
    });

    it.each([[56, 45, 'ntag213'], [56, 16, 'ul'], [48, 48, 'ulc'], [48, 45, 'ntag213']])('strips a %i-byte Proxmark3 header (%i pages)', (header, pages, id) => {
        const bytes = new Uint8Array(header + pages * 4);
        bytes.set(ultralightBytes(pages), header);
        if (header === 56) bytes[11] = pages - 1;
        const dump = parseDump('x.bin', bytes);
        expect(dump.card.id).toBe(id);
        expect(hex(getUid(dump))).toBe('0485928AA06181');
    });

    const cards = [
        ['mini', classicBytes(20)], ['1K', classicBytes()], ['2K', classicBytes(128)], ['4K', classicBytes(256)],
        ['UL11', ultralightBytes(20)], ['NTAG215', ultralightBytes(135)],
    ];
    const pairs = cards.flatMap(([name, bytes]) => {
        const dump = parseDump(name, bytes);
        return FORMATS.filter((format) => format.supports(dump)).map((format) => [name, format.id, dump]);
    });
    it.each(pairs)('round-trips %s through %s', (_name, format, dump) => {
        const again = parseDump('again', serializeDump(dump, format));
        expect(again.format).toBe(format);
        expect(again.card.id).toBe(dump.card.id);
        expect(again.bytes).toEqual(dump.bytes);
        expect(hex(getUid(again))).toBe(hex(getUid(dump)));
        expect(getSummary(again).atqa ?? getSummary(dump).atqa).toEqual(getSummary(dump).atqa ?? getSummary(again).atqa);
    });

    it('keeps unknown bytes in MCT and Flipper files', () => {
        const dump = load(`+Sector: 1\n${'00'.repeat(16)}\n${'00'.repeat(16)}\n${'00'.repeat(16)}\n------------FF078069FFFFFFFFFFFF\n+Sector: 2\n*No keys found or dead sector\n`);
        expect(dump.card.id).toBe('1k');
        expect(getUid(dump)).toBeNull();
        expect(dump.known[7 * 16]).toBe(0);
        expect(dump.known[7 * 16 + 6]).toBe(1);
        expect(dump.known[8 * 16]).toBe(0);
        const again = parseDump('x', serializeDump(dump, 'mct'));
        expect(again.known).toEqual(dump.known);
        expect(() => serializeDump(dump, 'flipper')).toThrow('missingUid');
    });

    it('reads a Flipper NTAG216 with pages it could not read', () => {
        const pages = Array.from({ length: 231 }, (_, i) => `Page ${i}: ${['04 85 92 9B', '8A A0 61 81', 'CA 48 0F 00'][i] ?? '00 00 00 00'}`);
        const dump = load(['Filetype: Flipper NFC device', 'Version: 4', '# comment', 'Device type: NTAG/Ultralight', 'UID: 04 85 92 8A A0 61 81', 'ATQA: 00 44', 'SAK: 00',
            'Data format version: 2', 'NTAG/Ultralight type: NTAG216', 'Mifare version: 00 04 04 02 01 00 13 03', 'Pages total: 231', 'Pages read: 229', ...pages].join('\r\n'));
        expect(dump.card.id).toBe('ntag216');
        expect(getSummary(dump)).toMatchObject({ atqa: [0, 0x44], sak: 0, bccValid: true, unknownBytes: 8 });
    });

    it('hides keys missing from Flipper version 1 key maps', () => {
        const blocks = Array.from({ length: 64 }, (_, i) => `Block ${i}: ${'00 '.repeat(16).trim()}`);
        const dump = load(['Filetype: Flipper NFC device', 'Version: 2', 'Device type: Mifare Classic', 'UID: 01 02 03 04', 'ATQA: 04 00', 'SAK: 08', 'Mifare Classic type: 1K',
            'Data format version: 1', ...blocks, 'Key A map: 0000000000000001', 'Key B map: 000000000000FFFF'].join('\n'));
        expect([dump.known[48], dump.known[7 * 16], dump.known[7 * 16 + 10]]).toEqual([1, 0, 1]);
        expect(dump.meta.atqa).toEqual([0, 4]);
    });

    it('reads Proxmark3 JSON metadata', () => {
        const blocks = Object.fromEntries(Array.from({ length: 64 }, (_, i) => [i, hex(classicBytes().slice(i * 16, i * 16 + 16))]));
        const dump = load(JSON.stringify({ Created: 'proxmark3', FileType: 'mfc v2', Card: { UID: 'E4A7A739', ATQA: '0400', SAK: '08' }, blocks }));
        expect(getSummary(dump)).toMatchObject({ atqa: [0, 4], sak: 8 });
        expect(dump.format).toBe('pm3json');
    });

    it.each([
        ['an empty file', new Uint8Array(0), 'emptyFile'],
        ['an unknown size', new Uint8Array(1000), 'unsupportedSize'],
        ['broken JSON', encode('{"blocks":'), 'invalidJson'],
        ['JSON without blocks', encode('{"a":1}'), 'noData'],
        ['text that is no dump', encode('ABC'), 'noData'],
        ['an unsupported Flipper device', encode('Filetype: Flipper NFC device\nDevice type: ISO15693'), 'unsupportedDevice'],
        ['a huge block number', encode('{"FileType":"mfu","blocks":{"99999999":"00000000"}}'), 'invalidBlock'],
        ['a huge page count', encode('Filetype: Flipper NFC device\nPages total: 999999999\nPage 0: 00 00 00 00'), 'unsupportedSize'],
    ])('rejects %s', (_name, bytes, code) => {
        expect(() => parseDump('x', bytes)).toThrow(expect.objectContaining({ code }));
    });
});

describe('diff', () => {
    it('groups equal values and ignores unknown bytes', () => {
        const dumps = [0, 1, 2, 3].map(() => parseDump('x', classicBytes()));
        dumps[1].bytes[20] = 7;
        dumps[3].bytes[20] = 7;
        dumps[2].known[20] = 0;
        dumps[1].known[21] = 0;
        dumps[1].bytes[21] = 9;
        const { groups, count } = diffDumps(dumps);
        expect(count).toBe(1);
        expect([...groups[20]]).toEqual([0, 1, -1, 1]);
        expect(groups[21]).toBeNull();
    });

    it('refuses to compare different card types', () => {
        expect(() => diffDumps([parseDump('a', classicBytes()), parseDump('b', classicBytes(256))])).toThrow('typeMismatch');
    });
});

describe('translations', () => {
    const keys = (node, prefix = '') => Object.entries(node).flatMap(([key, value]) => (typeof value === 'object' ? keys(value, `${prefix}${key}.`) : `${prefix}${key}`));
    it('have the same keys in every language', () => {
        const [first, ...others] = Object.values(LANGUAGES).map(({ strings }) => keys(strings).sort());
        for (const other of others) expect(other).toEqual(first);
    });
});
