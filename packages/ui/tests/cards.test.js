/** Card files: each one is valid and recognized, and a new one works everywhere without other changes. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { audit } from '@mifarelab/core/audit';
import { CARDS, FAMILIES, cardById, findCardProblem, registerCard } from '@mifarelab/core/cards';
import { decompile } from '@mifarelab/core/decompile';
import { describeField } from '@mifarelab/core/details';
import { classicFromBlocks, createDump, getFields, getSummary, getUid, unitCount } from '@mifarelab/core/dump';
import { setByte } from '@mifarelab/core/edit';
import { findChanges } from '@mifarelab/core/finder';
import { FORMATS, parseDump, serializeDump } from '@mifarelab/core/formats';
import { TAGS, createTag, findRoom } from '@mifarelab/core/ndefWrite';
import { decodeNdef } from '@mifarelab/core/ndef';
import { packDump, unpackDump } from '@mifarelab/core/project';
import { rulesOf } from '@mifarelab/core/rules';
import { operationsOf, runCommand, startCard } from '@mifarelab/core/simulate';
import { mapDump } from '@mifarelab/core/stats';
import { analyze } from '@mifarelab/core/structure';
import { createTemplate, matchesTemplate, parseTemplate, serializeTemplate } from '@mifarelab/core/templates';
import { TOPICS, topicOfUnit, typeOfUnit } from '../src/guide';
import { createTranslator } from '../src/lang';
import { CHAPTERS, chaptersOf, resolveStep, stepsOf } from '../src/tutorial';

const full = (length) => new Uint8Array(length).fill(1);
const ascii = (text) => [...new TextEncoder().encode(text)];

describe.each(CARDS.map((card) => [card.id, card]))('%s', (id, card) => {
    it('only refers to things that exist', () => {
        const t = createTranslator('en');
        for (const topic of [card.topic, card.settingsTopic, card.dataTopic].filter(Boolean)) expect(TOPICS).toContain(topic);
        for (const lesson of [card.familyLesson, card.lesson].filter(Boolean)) expect(CHAPTERS.map((chapter) => chapter.id)).toContain(lesson);
        for (const [, , kind] of card.areas) expect(t(`field.${kind}`)).not.toBe(`field.${kind}`);
        for (const [unit, data] of Object.entries(card.blank ?? {})) expect(Number(unit) < card.units && data.length <= card.unitSize).toBe(true);
    });
    it('is recognized by its size and by its version', () => {
        const bytes = new Uint8Array(card.units * card.unitSize);
        // ST chips of the same size differ only in the UID, which is not in the memory.
        const meta = card.codes ? { uid: Uint8Array.from([0xd0, 0x02, card.codes[0] << 2, 0, 0, 0, 0, 1]) } : {};
        expect(createDump(card.family, bytes, full(bytes.length), meta).card.id).toBe(id);
        // The version is worth more than the size, which some readers cut short.
        if (card.version) expect(createDump(card.family, bytes.slice(0, 32), full(32), { version: Uint8Array.from(card.version) }).card.id).toBe(id);
    });
});

it('keeps the first card that fits when the file says little', () => {
    const block = { bytes: new Uint8Array(16), known: full(16) };
    const blocks = (count) => new Map(Array.from({ length: count }, (_, i) => [i, block]));
    expect([1, 20, 21, 65, 73, 129].map((count) => classicFromBlocks(blocks(count), {}).card.id)).toEqual(['1k', 'mini', '1k', '1k-ev1', '2k', '4k']);
});

it('explains what is wrong with a card file', () => {
    const good = { id: 'x', name: 'X', family: 'memory', units: 8 };
    expect(findCardProblem(good)).toBe(null);
    for (const [change, problem] of [
        [{ id: '' }, '`id`'], [{ name: '' }, '`name`'], [{ family: 'none' }, 'not a family'], [{ units: 1.5 }, '`units`'], [{ userEnd: 8 }, '`userEnd`'],
        [{ areas: [[7, 8, 'config']] }, 'area'], [{ layout: { 0: [['uid', 3]] } }, '`layout`'], [{ recognize: true }, '`recognize`'], [{ family: 'classic' }, '`sectors`'],
    ]) expect(findCardProblem({ ...good, ...change })).toContain(problem);
    expect(findCardProblem(undefined)).toContain('default export');
    expect(() => registerCard({ ...good, id: '1k' })).toThrow('already has the id');
});

describe('a new card', () => {
    // A chip like an NTAG with another size, and one with a memory unlike any other.
    const TAG = { id: 'test-tag', name: 'Test tag', family: 'ultralight', units: 100, userEnd: 95, areas: [[97, 99, 'reserved']], version: [0, 4, 9, 1, 1, 0, 0x77, 3], page3: 'cc', ndef: { size: 0x2e } };
    const ODD = {
        id: 'test-odd', name: 'Odd card', family: 'memory', unitSize: 8, units: 32, userStart: 2, userEnd: 29, uidAt: [[0, 8]],
        layout: { 0: [['uid', 8]], 1: [['afi', 1], ['reserved', 7]] }, areas: [[30, 31, 'config']],
        recognize: ({ bytes }) => bytes.length === 256 && bytes[7] === 0xe0,
        describe: (dump, unit, kind) => (kind === 'afi' ? [['afi', { value: dump.bytes[8] }]] : []),
        texts: { en: { field: { afi: 'Application family' }, detail: { afi: 'Family {value}' } }, it: { field: { afi: 'Famiglia applicativa' } } },
    };
    beforeAll(() => [TAG, ODD].forEach((card) => registerCard(card)));
    afterAll(() => [TAG, ODD].forEach(({ id }) => CARDS.splice(CARDS.indexOf(cardById(id)), 1)));

    const oddBytes = () => {
        const bytes = new Uint8Array(256);
        bytes.set([1, 2, 3, 4, 5, 6, 7, 0xe0, 0x31]);
        bytes.set(ascii('MUSEUM PASS'), 16);
        return bytes;
    };

    it('of a known family needs only data', () => {
        const bytes = new Uint8Array(400);
        expect(parseDump('a.bin', bytes).card.id).toBe('test-tag');
        const dump = createDump('ultralight', bytes, full(400), { version: Uint8Array.from(TAG.version) });
        expect([getFields(dump, 3)[0].kind, getFields(dump, 95)[0].kind, getFields(dump, 96)[0].kind]).toEqual(['cc', 'data', 'reserved']);
        expect(findRoom(dump).room).toBe(0x2e * 8);
        expect(FORMATS.filter((format) => format.supports(dump)).map(({ id }) => id)).toEqual(['bin', 'pm3json', 'eml']);
        for (const format of ['bin', 'pm3json', 'eml']) expect(parseDump('a', serializeDump(dump, format)).card.id).toBe('test-tag');
    });

    it('with its own memory works in every tool', () => {
        const dump = parseDump('odd.bin', oddBytes());
        expect([dump.family, dump.card.id, unitCount(dump)]).toEqual(['memory', 'test-odd', 32]);
        // Same size, but the card says it is not its own.
        expect(() => parseDump('no.bin', oddBytes().fill(0, 7, 8))).toThrow('unsupportedSize');

        expect([...getUid(dump)]).toEqual([1, 2, 3, 4, 5, 6, 7, 0xe0]);
        expect(getSummary(dump)).toMatchObject({ atqa: null, sak: null, bccValid: null, unknownBytes: 0 });
        expect(getFields(dump, 1)).toEqual([{ kind: 'afi', start: 8, end: 9 }, { kind: 'reserved', start: 9, end: 16 }]);
        const [[key, vars]] = describeField(dump, 1, 'afi');
        expect(createTranslator('en')(`detail.${key}`, vars)).toBe('Family 49');
        expect(createTranslator('it')('field.afi')).toBe('Famiglia applicativa');
        expect(createTranslator('de')('field.afi')).toBe('Application family');

        for (let unit = 0; unit < 32; unit++) {
            expect(TOPICS).toContain(topicOfUnit(dump, unit));
            expect(createTranslator('en')(typeOfUnit(dump, unit).key)).not.toBe(typeOfUnit(dump, unit).key);
            expect(rulesOf(dump, unit)).toBe(null);
        }
        const program = analyze(dump, { siblings: [dump] });
        expect(program.fields.find(({ role }) => role === 'text')).toMatchObject({ start: 16 });
        expect(decompile(dump, program).length).toBeGreaterThan(0);
        expect(mapDump(dump).kinds[2]).toBe('text');
        expect(audit(dump)).toEqual([]);
        expect(decodeNdef(dump)).toBe(null);
        expect(findRoom(dump)).toBe(null);

        const changed = setByte(dump, 40, 7);
        expect(findChanges([dump, changed]).every(({ start }) => start >= 16)).toBe(true);
        expect(operationsOf(dump)).toEqual(['read', 'write']);
        const written = runCommand(startCard(dump), { op: 'write', unit: 5, data: new Array(8).fill(9) });
        expect([written.ok, written.state.dump.bytes[40], dump.bytes[40]]).toEqual([true, 9, 0]);
        expect(runCommand(startCard(dump), { op: 'read', unit: 40 }).ok).toBe(false);

        expect(unpackDump(JSON.parse(JSON.stringify(packDump(dump))))).toMatchObject({ family: 'memory', card: { id: 'test-odd' } });
        for (const format of FORMATS.filter((entry) => entry.supports(dump))) expect([...parseDump('a', serializeDump(dump, format.id)).bytes]).toEqual([...dump.bytes]);
        const template = parseTemplate(serializeTemplate(createTemplate('Museum', dump, program)));
        expect(matchesTemplate(dump, template)).toBe(true);
        expect(template.fields[0].start).toBe(16);

        const file = { ...dump, file: oddBytes() };
        stepsOf(chaptersOf(file), file).forEach((_, index) => resolveStep({ chapters: chaptersOf(file), index }, file));
    });
});

it('creates tags only from cards that can be tags', () => {
    expect(TAGS[0].id).toBe('ntag213');
    expect(TAGS.map(({ id }) => id).sort()).toEqual(CARDS.filter(({ ndef }) => ndef).map(({ id }) => id).sort());
    for (const { id } of TAGS) expect(decodeNdef(createTag(id, [{ kind: 'text', text: 'x', language: 'en' }])).records).toHaveLength(1);
});

it('gives every family what the program asks for', () => {
    const wanted = Object.keys(FAMILIES.get('memory'));
    for (const [id, family] of FAMILIES) expect(wanted.filter((key) => !(key in family)), id).toEqual([]);
});
