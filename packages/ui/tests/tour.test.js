import { describe, expect, it } from 'vitest';
import { getSummary, getUid, getValue } from '@mifarelab/core/dump';
import { LANGUAGES, createTranslator } from '../src/lang';
import { TOUR, TOUR_STEPS, createSamples } from '../src/tour';
import { heightLimit, place } from '../src/tour/place';

describe('tour', () => {
    it('has different steps with complete texts, and no texts left over', () => {
        const ids = TOUR_STEPS.map(({ id }) => id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const [lang, { strings }] of Object.entries(LANGUAGES)) {
            const t = createTranslator(lang);
            expect(Object.keys(strings.tour.step).sort(), lang).toEqual([...ids].sort());
            expect(Object.keys(strings.tour.chapter), lang).toEqual(TOUR.map(({ id }) => id));
            for (const id of ids) {
                for (const part of ['title', 'text']) expect(t(`tour.step.${id}.${part}`), `${lang} ${id}`).not.toMatch(/^tour\.|\{\w+\}/);
                expect(t(`tour.step.${id}.text`).split('`').length % 2, `${lang} ${id}: backticks`).toBe(1);
            }
            for (const { label } of TOUR_STEPS.flatMap(({ stage }) => stage.markers ?? [])) expect(t(label)).not.toBe(label);
        }
    });
    it('builds a project with two states of a card and a valid second card', () => {
        const { examples, entries } = createSamples();
        for (const { demo } of TOUR_STEPS) expect(examples[demo].length).toBeGreaterThan(0);
        expect(entries).toHaveLength(6);
        expect(entries.map(({ time }) => time)).toEqual(entries.map(({ time }) => time).toSorted());
        const [before, other, after] = entries;
        expect(after.card).toBe(before.card);
        expect(other.card).not.toBe(before.card);
        expect([...getUid(other.dump)]).not.toEqual([...getUid(before.dump)]);
        expect(getSummary(other.dump).bccValid).toBe(true);
        expect([getValue(other.dump, 5).value, getValue(other.dump, 6).value]).toEqual([300, 300]);
        expect(getValue(before.dump, 5).value).toBe(1250);
    });
});

describe('place', () => {
    const view = { width: 1200, height: 800 };
    const size = { width: 400, height: 300 };
    const box = (left, top, right, bottom) => ({ left, top, right, bottom });
    it('centers without a target', () => expect(place(null, size, view)).toEqual({ left: 400, top: 250 }));
    it.each([box(0, 0, 100, 800), box(700, 0, 1200, 800), box(0, 0, 1200, 60), box(0, 500, 1200, 800), box(500, 380, 520, 400)])('never covers a target that leaves room', (target) => {
        const { left, top } = place(target, size, view);
        expect(left >= target.right || left + size.width <= target.left || top >= target.bottom || top + size.height <= target.top).toBe(true);
    });
    it('shrinks in a low window to leave a line visible', () => {
        const low = { width: 720, height: 480 };
        const target = box(98, 247, 714, 283);
        const height = heightLimit(target, 672, low);
        expect(height).toBe(215);
        expect(place(target, { width: 672, height }, low).top + height).toBeLessThanOrEqual(target.top);
        expect(heightLimit(null, 672, low)).toBe(448);
    });
    it('stays inside the window even when nothing fits', () => {
        for (const target of [box(0, 0, 1200, 800), box(100, 20, 700, 460)]) {
            for (const window of [view, { width: 720, height: 480 }]) {
                const { left, top } = place(target, size, window);
                expect(left >= 16 && top >= 16 && left + size.width <= window.width - 16 && top + size.height <= window.height - 16).toBe(true);
            }
        }
    });
});
