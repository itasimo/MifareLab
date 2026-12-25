import { describe, expect, it } from 'vitest';
import { CARDS } from '../src/cards';
import { createDump } from '../src/dump';
import { describePart, locateNdef } from '../src/ndef';
import { findTexts, textAt } from '../src/text';

const ascii = (text) => [...text].map((char) => char.charCodeAt(0));
function dumpOf(id, ...parts) {
    const card = CARDS.find((entry) => entry.id === id);
    const bytes = new Uint8Array(card.units * card.unitSize);
    for (const [at, values] of parts) bytes.set(values, at);
    return createDump(card.family, bytes, new Uint8Array(bytes.length).fill(1), {}, card);
}

describe('texts', () => {
    it('joins the pages of a link and adds its prefix', () => {
        const rest = ascii('example.org/page');
        const dump = dumpOf('ntag213', [12, [0xe1, 0x10, 0x12, 0]], [16, [3, rest.length + 5, 0xd1, 1, rest.length + 1, 0x55, 3, ...rest, 0xfe]], [60, ascii('icon.jpg')]);
        const texts = findTexts(dump);
        expect(texts.map(({ text, ndef, start, end }) => [text, ndef, start, end])).toEqual([['http://example.org/page', true, 22, 39], ['icon.jpg', false, 60, 68]]);
        expect(textAt(texts, 24, 28)).toBe(texts[0]);
        expect(textAt(texts, 40, 44)).toBeNull();
    });
    it('explains every byte of the NDEF data, up to the FE that ends it', () => {
        // Lock control block, a link, the end, and an FE left from older content.
        const dump = dumpOf('ntag213', [12, [0xe1, 0x10, 0x12, 0]], [16, [1, 3, 0xa0, 0x0c, 0x34, 3, 8, 0xd1, 1, 4, 0x55, 4, ...ascii('a.b'), 0xfe, 0x41, 0xfe]]);
        const parts = locateNdef(dump);
        const explain = (at) => describePart(dump, textAt(parts, at), at);
        expect(Array.from({ length: 16 }, (_, i) => explain(16 + i)[0])).toEqual(['lockControl', 'blockLength', 'lockPosition', 'lockSize', 'lockUnit', 'message', 'blockLength', 'flags', 'typeLength', 'contentLength', 'type', 'prefix', 'content', 'content', 'content', 'end']);
        expect(explain(27)).toEqual(['prefix', { code: '04', prefix: 'https://' }]);
        expect(textAt(parts, 33)).toBeNull();
        // Memory content at delivery of NTAG213 (table 5): 12 bits in page 40, for two pages each.
        expect([18, 19, 20].map((at) => explain(at)[1])).toEqual([{ page: 40, byte: 0 }, { count: 12 }, { count: 8, unit: 16 }]);
    });
    it('goes on after a trailer', () => {
        const trailer = [255, 255, 255, 255, 255, 255, 255, 7, 128, 105, 255, 255, 255, 255, 255, 255];
        const [{ text, ranges }] = findTexts(dumpOf('1k', [96, ascii('Written over two')], [112, trailer], [128, ascii(' sectors')]));
        expect([text, ranges]).toEqual(['Written over two sectors', [[96, 112], [128, 136]]]);
    });
    it('leaves out data that looks like text by chance', () => {
        expect(findTexts(dumpOf('ntag213', [16, [0x91, 0x41, 0x42, 0x43, 0x44, 0x45, 0x92]], [32, Array(12).fill(0x55)], [60, ascii('{|}~^`\\')]))).toEqual([]);
    });
    it('does not read over bytes that are missing', () => {
        const dump = dumpOf('ntag213', [16, ascii('Hello world, hello')]);
        dump.known.fill(0, 24, 28);
        expect(findTexts(dump).map(({ text }) => text)).toEqual(['Hello wo', 'hello'].filter((text) => text.length > 3).map((text) => (text === 'hello' ? ' hello' : text)));
    });
});
