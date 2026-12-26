import { useSyncExternalStore } from 'react';
import { readJson, writeJson } from './storage';

/** Sizes in pixels the user gave to panels, by panel. Panels of the same kind share one, so it is kept between them. */
let sizes = (() => {
    const saved = readJson('sizes', {});
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? Object.fromEntries(Object.entries(saved).filter(([, size]) => Number.isFinite(size) && size > 0)) : {};
})();
const listeners = new Set();
const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

/** `null` gives the panel back its own size. */
export function setSize(id, size) {
    const { [id]: _, ...rest } = sizes;
    sizes = size === null ? rest : { ...sizes, [id]: Math.round(size) };
    writeJson('sizes', sizes);
    for (const listener of listeners) listener();
}

/** @returns {number|null} The size the user gave to this panel, or null when it has its own */
export const useSize = (id) => useSyncExternalStore(subscribe, () => sizes[id] ?? null);
