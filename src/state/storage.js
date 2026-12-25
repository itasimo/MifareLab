import { cleanSettings } from './settings';

/** Reads JSON from localStorage, ignoring missing or damaged data. */
export function readJson(key, fallback) {
    try {
        return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
        return fallback;
    }
}

export const writeJson = (key, value) => localStorage.setItem(key, JSON.stringify(value));

export const readSettings = () => cleanSettings(readJson('settings', {}));
