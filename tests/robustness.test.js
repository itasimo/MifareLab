/** Every decoder on every card, with random content: nothing may crash or lack a text. */
import { describe, expect, it } from 'vitest';
import { CLASSIC_CARDS, ULTRALIGHT_CARDS } from '../src/core/cards';
import { describeField, fieldLabel } from '../src/core/details';
import { createClassic, createUltralight, getFields, getSummary, unitCount } from '../src/core/dump';
import { setByte } from '../src/core/edit';
import { collectKeys } from '../src/core/keys';
import { clusterKey, decodeCardHolder, decodeMad } from '../src/core/mad';
import { decodeNdef } from '../src/core/ndef';
import { GROUPS, LAYOUTS, RELATED, TOPICS, placeOfUnit, topicOfField, topicOfUnit } from '../src/guide';
import { LANGUAGES, createTranslator } from '../src/lang';

let seed = 42;
const random = () => (seed = (seed * 48271) % 2147483647);
const t = createTranslator('en');
const expectText = (key, vars) => {
    const text = t(key, vars);
    expect(text, key).not.toBe(key);
    expect(text, key).not.toMatch(/undefined|NaN|\{/);
};

describe.each([...CLASSIC_CARDS, ...ULTRALIGHT_CARDS].map((card) => [card.name, card]))('%s', (_name, card) => {
    it('handles random content', () => {
        const size = CLASSIC_CARDS.includes(card) ? 16 : 4;
        for (let run = 0; run < 25; run++) {
            const bytes = Uint8Array.from({ length: card.units * size }, () => (random() % 3 ? random() & 255 : 0));
            const known = Uint8Array.from(bytes, () => (run % 2 && random() % 20 === 0 ? 0 : 1));
            if (size === 16) bytes[57] = [0xc1, 0xc2, 0x81][run % 3];
            else if (run % 2) bytes.set([0xe1, 0x10, 0x12, 0], 12);
            const dump = size === 16 ? createClassic(bytes, known) : createUltralight(bytes, known, {}, card);
            getSummary(dump);
            for (let unit = 0; unit < unitCount(dump); unit++) {
                expect(TOPICS).toContain(topicOfUnit(dump, unit));
                const place = placeOfUnit(dump, unit);
                if (place) expectText(`guide.belongs.${place.kind}`, { aid: 'x', name: 'y' });
                const fields = getFields(dump, unit);
                expect(fields.at(-1).end).toBe((unit + 1) * size);
                for (const { kind } of fields) {
                    expectText(`field.${fieldLabel(dump, kind)}`);
                    expect(TOPICS).toContain(topicOfField(kind));
                    for (const [key, vars] of describeField(dump, unit, kind)) expectText(`detail.${key}`, vars);
                }
            }
            const ndef = decodeNdef(dump);
            if (ndef?.problem) expectText(`ndef.problem.${ndef.problem}`);
            if (ndef?.state) expectText(`ndef.state.${ndef.state}`);
            for (const record of ndef?.records ?? []) expectText(`ndef.kind.${record.kind}`);
            const mad = decodeMad(dump);
            for (const { status } of mad?.sectors ?? []) if (status) expectText(`mad.status.${status}`);
            if (mad) decodeCardHolder(dump, mad);
            collectKeys([dump]);
            for (let i = 0; i < 20; i++) {
                const at = random() % bytes.length;
                const value = random() & 255;
                expect(setByte(dump, at, value).bytes[at]).toBe(value);
            }
        }
    });
});

it('names every function cluster listed in AN10787', () => {
    const listed = '01 07 08 09 10 11 12 14 18 19 20 21 28 30 31 38 40 47 48 49 4A 4B 4C 50 51 54 55 56 58 60 68 70 71 75 78 79 80 88 90 91 95 97 98 A0 A8 B0 B8 C0 C8 C9 D0 D8 E0 E1 E8 F0 F8 FF'.split(' ');
    for (const code of listed) expectText(`mad.cluster.${clusterKey(parseInt(code, 16) << 8)}`);
});

describe('guide', () => {
    const files = Object.fromEntries(['it', 'en', 'de'].map((lang) => [lang, LANGUAGES[lang].strings]));
    const keysOf = (node, path = '') => (typeof node === 'string' ? [path] : Object.entries(node).flatMap(([key, child]) => keysOf(child, `${path}.${key}`)));

    it('has the same texts in every language', () => {
        const keys = keysOf(files.en).sort();
        expect(keysOf(files.it).sort()).toEqual(keys);
        expect(keysOf(files.de).sort()).toEqual(keys);
    });
    it('explains and links every topic', () => {
        expect([...TOPICS].sort()).toEqual(Object.keys(files.en.topic).sort());
        for (const topic of TOPICS) {
            expectText(`topic.${topic}.title`);
            expectText(`topic.${topic}.what`);
            for (const other of RELATED[topic]) expect(TOPICS, `${topic} → ${other}`).toContain(other);
        }
        for (const { id } of GROUPS) expectText(`guide.group.${id}`);
        for (const fields of Object.values(LAYOUTS)) for (const [kind] of fields) expectText(`field.${kind}`);
    });
});
