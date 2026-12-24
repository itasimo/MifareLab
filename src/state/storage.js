import { LANGUAGES } from '../lang';

/** Reads JSON from localStorage, ignoring missing or damaged data. */
export function readJson(key, fallback) {
    try {
        return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
        return fallback;
    }
}

export const writeJson = (key, value) => localStorage.setItem(key, JSON.stringify(value));

export function readSettings() {
    const saved = readJson('settings', {});
    return {
        lang: Object.hasOwn(LANGUAGES, saved.lang) ? saved.lang : 'it',
        theme: saved.theme === 'light' ? 'light' : 'dark',
        tutorial: saved.tutorial !== false,
        // Tutorial chapters already offered, as 'done' or 'skipped'
        lessons: saved.lessons && typeof saved.lessons === 'object' ? saved.lessons : {},
        devTools: saved.devTools === true,
    };
}
