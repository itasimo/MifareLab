import { describe, expect, it } from 'vitest';
import { parseDump } from '@mifarelab/core/formats';
import { DEMOS, demoFiles } from '../src/demo';
import { TOPICS } from '../src/guide';
import { LANGUAGES, createTranslator } from '../src/lang';
import { CHAPTERS, chaptersOf, resolveStep, stepsOf } from '../src/tutorial';

const open = (demo) => {
    const [{ name, bytes }] = demoFiles(demo);
    return { ...parseDump(name, bytes), file: bytes };
};
const resolveAll = (chapters, dump) => stepsOf(chapters, dump).map((_, index) => resolveStep({ chapters, index }, dump));

describe.each(DEMOS.map((demo) => [demo.id, demo]))('lessons for %s', (_, demo) => {
    const dump = open(demo);
    it('point at bytes of the file and have complete texts', () => {
        const chapters = chaptersOf(dump);
        expect(chapters).toContain(demo.format);
        for (const step of resolveAll(chapters, dump)) {
            for (const [start, end] of step.ranges) expect(start >= 0 && end > start && end <= dump.bytes.length, step.id).toBe(true);
            if (step.topic) expect(TOPICS).toContain(step.topic);
            for (const lang of Object.keys(LANGUAGES)) {
                const text = createTranslator(lang)(`lesson.${step.id}.text`, step.vars);
                expect(text, step.id).not.toMatch(/^lesson\.|undefined|NaN|\{/);
            }
        }
    });
    it('shows real lines of the file wherever a format step promises them', () => {
        const format = CHAPTERS.find(({ id }) => id === demo.format);
        for (const step of resolveAll([format.id], dump)) if (step.id === 'flipperExtra' || format.steps.find(({ id }) => id === step.id)?.lines) expect(step.lines.length || step.missing, step.id).toBeTruthy();
    });
});

it('has an example for each chapter that shows all of it', () => {
    // An example may lack a step only where the text says the feature is optional.
    const allowed = { transit: ['mad'], loyalty: ['keyC'] };
    for (const chapter of CHAPTERS) {
        const dump = open(DEMOS.find(({ id }) => id === chapter.demo));
        expect(chaptersOf(dump)).toContain(chapter.id);
        for (const step of resolveAll([chapter.id], dump)) if (step.missing) expect(allowed[chapter.demo] ?? [], `${chapter.id} ${step.id}`).toContain(step.id);
    }
});

it('finds the bytes it explains', () => {
    const step = (demo, chapter, id) => resolveAll([chapter], open(DEMOS.find((entry) => entry.id === demo))).find((entry) => entry.id === id);
    expect(step('transit', 'basics', 'bytes').vars).toEqual({ hex: 'DE', high: 13, low: 14, value: 222 });
    expect(step('transit', 'classic', 'value').unit).toBe(5);
    expect(step('transit', 'classic', 'trailer').ranges).toEqual([[112, 118], [118, 121], [121, 122], [122, 128]]);
    expect(step('transit', 'classic', 'access').sector).toBe(1);
    expect(step('badge', 'mct', 'mctUnknown').ranges).toEqual([[112, 128]]);
    expect(step('rides', 'ultralightEv1', 'threeCounters').note[1].values).toBe('12, 3, 0');
    // The message of the tag, from its 03 to its FE
    const poster = open(DEMOS.find(({ id }) => id === 'poster'));
    const [[start, end]] = step('poster', 'ntag', 'ndef').ranges;
    expect([poster.bytes[start], poster.bytes[end - 1], start]).toEqual([0x03, 0xfe, 16]);
});

it('has the same texts in every language', () => {
    const keys = (node, path = '') => (typeof node === 'string' ? [path] : Object.entries(node).flatMap(([key, value]) => keys(value, `${path}.${key}`)));
    const [first, ...others] = Object.values(LANGUAGES).map(({ strings }) => keys({ lesson: strings.lesson, chapter: strings.chapter, tutorial: strings.tutorial }).sort());
    for (const other of others) expect(other).toEqual(first);
});
