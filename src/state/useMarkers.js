import { useState } from 'react';
import { readJson, writeJson } from './storage';

/**
 * Named byte ranges, saved per card so they reappear with other dumps of it.
 * @param {string} cardKey See getCardKey
 */
export function useMarkers(cardKey) {
    const storageKey = `markers:${cardKey}`;
    const [markers, setMarkers] = useState(() => {
        const saved = readJson(storageKey, []);
        return Array.isArray(saved) ? saved : [];
    });
    const save = (next) => {
        writeJson(storageKey, next);
        setMarkers(next);
    };
    return {
        markers,
        addMarker: (marker) => save([...markers, { ...marker, id: crypto.randomUUID() }].sort((a, b) => a.start - b.start)),
        removeMarker: (id) => save(markers.filter((marker) => marker.id !== id)),
    };
}
