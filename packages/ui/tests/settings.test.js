import { describe, expect, it } from 'vitest';
import { LANGUAGES, createTranslator } from '../src/lang';
import touch from '../src/lang/touch.json';
import { FORMATS } from '@mifarelab/core/formats';
import { TYPES } from '@mifarelab/core/decoders';
import { ACCENTS, LEVELS, SECTIONS, accentFor, cleanSettings, contrast, defaultSettings, levelOf, parseSettings, readable, serializeSettings } from '../src/state/settings';

const items = SECTIONS.flatMap(({ items }) => items);

describe('settings', () => {
    it('has a name, a hint and a name for each option, in every language', () => {
        for (const lang of Object.keys(LANGUAGES)) {
            const t = createTranslator(lang);
            const keys = [...SECTIONS.map(({ id }) => `settings.section.${id}`), ...items.flatMap(({ id, options }) => [`settings.${id}.name`, `settings.${id}.hint`, ...(options ?? []).filter((option) => id !== 'lang' && !(id === 'exportFormat' && FORMATS.some((format) => format.id === option))).map((option) => `settings.option.${id}.${option}`)]), ...Object.keys(ACCENTS).map((id) => `settings.option.accent.${id}`)];
            for (const key of keys) expect(t(key), `${lang} ${key}`).not.toBe(key);
        }
    });
    it('fills in what is missing or wrong', () => {
        expect(cleanSettings(null)).toMatchObject({ ...defaultSettings(), welcomed: false, lessons: {} });
        expect(cleanSettings({ theme: 'pink', accent: 'constructor', scale: '115', lessons: [], fix: 'yes' })).toMatchObject({ theme: 'dark', accent: 'blue', scale: '115', lessons: {}, fix: true });
        expect(cleanSettings({ accent: '#12ab9F' }).accent).toBe('#12ab9F');
        expect(cleanSettings({ layout: 'spiral' }).layout).toBe('list');
        expect(cleanSettings({ simpleMenu: true }).layout).toBe('short'); // Saved before there were layouts
        expect(cleanSettings({ simpleMenu: true, layout: 'tabs' }).layout).toBe('tabs');
    });
    it('goes to a file and back, without what is not a preference', () => {
        const settings = cleanSettings({ theme: 'light', dates: 'dmy', welcomed: true });
        const read = parseSettings(serializeSettings(settings));
        expect(read).toMatchObject({ theme: 'light', dates: 'dmy' });
        expect(read).not.toHaveProperty('welcomed');
        expect(parseSettings('{"kind":"other"}')).toBeNull();
        expect(parseSettings('nope')).toBeNull();
        expect(parseSettings('{"kind":"mifarelab-settings","settings":{"theme":"pink","scale":"90"}}')).toEqual({ scale: '90' });
    });
    it('recognizes the level it applied', () => {
        for (const [id, values] of Object.entries(LEVELS)) expect(levelOf({ ...defaultSettings(), ...values })).toBe(id);
        expect(levelOf(defaultSettings())).toBe('both');
        expect(levelOf({ ...defaultSettings(), tutorial: false, minTrust: 'certain' })).toBeNull();
    });
    it('keeps every accent readable', () => {
        for (const [theme, surface] of [['dark', '#202020'], ['light', '#e9ecef']]) {
            for (const accent of [...Object.keys(ACCENTS), '#000000', '#ffffff', '#808080', '#ffff00', '#0000ff']) expect(contrast(accentFor(accent, theme), surface), `${theme} ${accent}`).toBeGreaterThanOrEqual(4.5);
        }
        expect(readable('#ffffff', 'dark')).toBe('#ffffff');
    });
});

describe('names', () => {
    it('exist for every type of field, in every language', () => {
        for (const lang of Object.keys(LANGUAGES)) {
            const t = createTranslator(lang, false);
            expect(Object.keys(TYPES).filter((type) => t(`structure.types.${type}`) === `structure.types.${type}`), lang).toEqual([]);
        }
    });
});

describe('texts for touch screens', () => {
    const leaves = (node, prefix = '') => Object.entries(node).flatMap(([key, value]) => (typeof value === 'object' ? leaves(value, `${prefix}${key}.`) : `${prefix}${key}`));
    // Texts that Android never shows
    const ELSEWHERE = ['empty.text'];
    const MOUSE = {
        it: /\bclic|\bmouse\b|\bEsc\b|Ctrl|\bF1\b|\btrascina|`maiusc`/i,
        en: /\bclick|\bmouse\b|\bEsc\b|Ctrl|\bF1\b|\bdrag\b|`shift`|\bpoint at\b/i,
        de: /klick|\bmaus\b|\bEsc\b|Strg|\bF1\b|\bziehen sie\b|umschalt|\bzeigen sie (auf|darauf)/i,
    };
    it('never ask for a mouse or a keyboard', () => {
        for (const [lang, { strings }] of Object.entries(LANGUAGES)) {
            const t = createTranslator(lang, true);
            expect(leaves(strings).filter((key) => !ELSEWHERE.includes(key) && MOUSE[lang].test(t(key))), lang).toEqual([]);
        }
    });
    it('replace texts that exist and keep their placeholders', () => {
        for (const lang of Object.keys(LANGUAGES)) {
            for (const [key, text] of Object.entries(touch[lang])) {
                const usual = createTranslator(lang, false)(key);
                expect(usual, `${lang} ${key}`).not.toBe(key);
                expect(text.match(/\{\w+\}/g), `${lang} ${key}`).toEqual(createTranslator(lang, false)(key, new Proxy({}, { get: (_, name) => `{${String(name)}}` })).match(/\{\w+\}/g));
            }
        }
    });
});
