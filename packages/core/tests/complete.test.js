import { describe, expect, it } from 'vitest';
import { complete, tokenize } from '../src/complete';
import { cleanField } from '../src/templates';
import { TYPES } from '../src/decoders';

/** Suggestions where the text has a ¦. */
const at = (text, forced) => complete(text.replace('¦', ''), text.indexOf('¦'), forced);
const labels = (text, forced) => at(text, forced).items.map(({ label }) => label);
const script = (body) => `plugin({\n    name: 'X',\n    ${body}\n});\n`;

describe('suggestions', () => {
    it('knows the card, whatever its name is', () => {
        expect(labels(script('fields: (card) => [{ text: card.u1¦ }],'))).toEqual(['u16le', 'u16be']);
        expect(labels(script('checks(c) { return c.car¦'))).toEqual(['card', 'cardName']);
        expect(labels(script('open: (file) => file.¦'))).toEqual(['text', 'bytes', 'name']);
        expect(labels(script('fields: (card) => card.bytes.fil¦'))).toEqual(['filter']);
    });
    it('knows the keys of each object, less those already there', () => {
        expect(labels('plugin({ ¦', true)).toContain('fields');
        expect(labels(script('fi¦'))).toEqual(['fields']);
        expect(labels(script("fields: (card) => [{ block: 1, na¦ }],"))).toEqual(['name']);
        expect(labels(script("fields: (card) => [{ block: 1, ¦ }],"), true)).not.toContain('block');
        expect(labels(script("fields: (card) => [], checks: (card) => [{ s¦ }],"))).toEqual(['severity']);
        expect(labels(script('fields: (card) => { for (const a of card.bytes) { con¦'))).toContain('const');
    });
    it('knows the values that go between quotes', () => {
        expect(labels(script("fields: (card) => [{ type: 'unix¦' }],"))).toEqual(['unixle', 'unixbe']);
        expect(labels(script("fields: (card) => [{ type: '¦"))).toEqual(Object.keys(TYPES).slice(0, 30));
        expect(labels(script("checks: () => [{ severity: '¦' }],"))).toEqual(['high', 'medium', 'low', 'info']);
        expect(labels(script("match: (card) => card.family === '¦'"))).toEqual(expect.arrayContaining(['classic', 'ultralight']));
        expect(labels(script("match: (card) => card.card === 'ntag21¦'"))).toEqual(['ntag213', 'ntag215', 'ntag216']);
    });
    it('stays quiet in comments, other strings, numbers and finished words', () => {
        for (const text of ['// car¦', "'car¦'", '0x1f¦', script('fields: (card) => 12¦'), script('fields: (card) => ¦')]) expect(labels(text), text).toEqual([]);
        expect(labels(script("fields: (card) => [{ type: 'unixle¦' }],"))).toEqual([]);
    });
    it('suggests the names of the script', () => expect(labels(script('fields: (card) => { const found = []; return fou¦'))).toEqual(['found']));
    it('offers only field keys that the app accepts', () => {
        const base = { start: 16, end: 18, name: 'a', type: 'u16le' };
        const values = { unit: 'g', scale: 10, comment: 'c', values: { 1: 'one' }, bits: [0, 12] };
        for (const [key, value] of Object.entries(values)) expect(cleanField({ ...base, [key]: value }, 16)).toHaveProperty(key);
        expect(labels(script('fields: () => [{ ¦ }],'), true)).toEqual(expect.arrayContaining([...Object.keys(values), 'block', 'offset', 'length', 'start', 'end', 'name', 'type', 'text', 'lsb']));
    });
});

it('splits a script without losing anything', () => {
    for (const text of ["const a = /[/'\"]+/g.test(b) / 2; // it's\n`x${1}`", "'open\nx", '/* open', '', 'è €\r\n\t']) expect(tokenize(text).map((token) => token.text).join('')).toBe(text);
    expect(tokenize("/it's/.test(a)")[0]).toMatchObject({ kind: 'string', text: "/it's/" });
});
