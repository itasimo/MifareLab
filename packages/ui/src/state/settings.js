import { FORMATS } from '@mifarelab/core/formats';
import { LANGUAGES } from '../lang';
import { platform } from '../platform';

/**
 * Every setting, described once: the settings page, the first start, the check of saved values and the file for
 * another computer all follow from here. Names are under `settings.<id>` in the language files, options under
 * `settings.option.<id>.<option>`.
 *
 * `type` is 'choice' (with `options`), 'switch' or 'color'. `desktop` marks what only the desktop app can do, and
 * `android: false` what makes no sense there.
 */
const choice = (id, options, fallback, extra) => ({ id, type: 'choice', options, fallback, ...extra });
const toggle = (id, fallback, extra) => ({ id, type: 'switch', fallback, ...extra });

export const SECTIONS = [
    { id: 'look', icon: 'sun', items: [
        choice('theme', ['system', 'light', 'dark'], 'dark'),
        { id: 'accent', type: 'color', fallback: 'blue' },
        choice('scale', ['90', '100', '115', '130', '150'], '100'),
        choice('layout', ['list', 'icons', 'short', 'tabs'], 'list'),
        choice('density', ['compact', 'normal', 'roomy'], 'normal'),
        choice('font', ['inconsolata', 'system'], 'inconsolata'),
        choice('motion', ['system', 'on', 'off'], 'system'),
        choice('lang', Object.keys(LANGUAGES), 'en'),
    ] },
    { id: 'bytes', icon: 'grid', items: [
        choice('hexCase', ['upper', 'lower'], 'upper'),
        choice('grouping', ['1', '2', '4', '8'], '1'),
        choice('rows', ['number', 'hex', 'address'], 'number'),
        toggle('ascii', true),
    ] },
    { id: 'values', icon: 'hash', items: [
        choice('dates', ['iso', 'dmy', 'mdy'], 'iso'),
        choice('zone', ['utc', 'local'], 'utc'),
        choice('decimal', ['point', 'comma'], 'point'),
    ] },
    { id: 'start', icon: 'waves', items: [
        choice('startPage', ['view', 'analyze', 'structure', 'content'], 'view'),
        toggle('tutorial', true),
        toggle('reopen', false, { android: false }),
        toggle('confirmClose', true, { android: false }),
    ] },
    { id: 'analysis', icon: 'code', items: [
        choice('minTrust', ['guess', 'likely', 'certain'], 'guess'),
        toggle('siblings', true),
        toggle('library', true),
        toggle('plugins', true),
    ] },
    { id: 'files', icon: 'pencil', items: [
        toggle('fix', true),
        toggle('follow', true),
        choice('exportFormat', ['same', ...FORMATS.map(({ id }) => id)], 'same'),
        toggle('autoProject', false),
    ] },
    { id: 'advanced', icon: 'settings', items: [toggle('devTools', false, { desktop: true })] },
];
const ITEMS = SECTIONS.flatMap(({ items }) => items);
/** Whether a setting means something where the app is running. */
export const isOffered = ({ desktop, android }) => (platform.kind === 'desktop' || !desktop) && (platform.kind !== 'android' || android !== false);
export const settingOf = (id) => ITEMS.find((item) => item.id === id);

/** Accent colors for dark and light surfaces. Any other color is adapted by `readable`. */
export const ACCENTS = {
    blue: ['#6cb8ff', '#0b5cad'], teal: ['#4fd1c5', '#00695f'], green: ['#7bd88f', '#1b6e33'], orange: ['#ffb066', '#9a4a00'],
    pink: ['#ff9ecb', '#a11b62'], violet: ['#c4a5ff', '#6a35c9'], gray: ['#c9ced6', '#454b54'],
};

const isColor = (value) => typeof value === 'string' && (Object.hasOwn(ACCENTS, value) || /^#[0-9a-f]{6}$/i.test(value));
const isValid = ({ type, options }, value) => (type === 'choice' ? options.includes(value) : type === 'switch' ? typeof value === 'boolean' : isColor(value));

/** Keeps the values that are valid and fills in the others. */
export function cleanSettings(saved) {
    const source = saved && typeof saved === 'object' ? { ...saved } : {};
    if (source.simpleMenu === true) source.layout ??= 'short'; // Its name before there were layouts
    return {
        ...Object.fromEntries(ITEMS.map((item) => [item.id, isValid(item, source[item.id]) ? source[item.id] : item.fallback])),
        welcomed: source.welcomed === true, // The first choices were made
        // Tutorial chapters already offered, as 'done' or 'skipped'
        lessons: source.lessons && typeof source.lessons === 'object' && !Array.isArray(source.lessons) ? source.lessons : {},
    };
}

export const defaultSettings = () => Object.fromEntries(ITEMS.map(({ id, fallback }) => [id, fallback]));

/** What each kind of user usually wants. Every one of these can be changed later by itself. */
export const LEVELS = {
    beginner: { tutorial: true, minTrust: 'likely' },
    expert: { tutorial: false, minTrust: 'guess' },
    both: { tutorial: true, minTrust: 'guess' },
};
export const levelOf = (settings) => Object.keys(LEVELS).find((level) => Object.entries(LEVELS[level]).every(([id, value]) => settings[id] === value)) ?? null;

const KIND = 'mifarelab-settings';
export const SETTINGS_EXTENSION = 'mlsettings';
export const serializeSettings = (settings) => `${JSON.stringify({ kind: KIND, version: 1, settings: Object.fromEntries(ITEMS.map(({ id }) => [id, settings[id]])) }, null, 2)}\n`;
/** @returns {Object|null} Settings from a file; those it does not have, or has wrong, are left out */
export function parseSettings(text) {
    try {
        const raw = JSON.parse(text);
        if (raw?.kind !== KIND || !raw.settings || typeof raw.settings !== 'object') return null;
        return Object.fromEntries(ITEMS.filter((item) => isValid(item, raw.settings[item.id])).map(({ id }) => [id, raw.settings[id]]));
    } catch {
        return null;
    }
}

const channels = (color) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
const luminance = (color) => channels(color).map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)).reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
export function contrast(a, b) {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (light + 0.05) / (dark + 0.05);
}
const SURFACES = { dark: '#202020', light: '#e9ecef' };

/** Moves a color towards white or black until text in it can be read on the surfaces of the theme. */
export function readable(color, theme) {
    const goal = theme === 'dark' ? 255 : 0;
    let current = color;
    for (let step = 0; step < 20 && contrast(current, SURFACES[theme]) < 4.5; step++) {
        current = `#${channels(current).map((value) => Math.round(value + (goal - value) * 0.12).toString(16).padStart(2, '0')).join('')}`;
    }
    return current;
}
export const accentFor = (accent, theme) => ACCENTS[accent]?.[theme === 'dark' ? 0 : 1] ?? readable(accent, theme);

/** Applies what is only looks: classes, variables and attributes on <html>, read by the style sheet. */
export function applyLook(settings, theme) {
    const root = document.documentElement;
    root.className = theme;
    root.lang = settings.lang;
    root.style.setProperty('--accent', accentFor(settings.accent, theme));
    root.style.fontSize = settings.scale === '100' ? '' : `${settings.scale}%`;
    for (const id of ['density', 'font', 'motion', 'hexCase', 'grouping', 'ascii']) root.dataset[id] = String(settings[id]);
}
