import { useState } from 'react';
import { MARKER_COLORS, isColor } from '@mifarelab/core/markers';
import { readJson, writeJson } from './storage';
import { useApp } from './useApp';

/**
 * Named byte ranges, saved per card so they reappear with other dumps of it.
 * @param {string} cardKey See getCardKey
 */
export function useMarkers(cardKey) {
    const { stage } = useApp();
    const storageKey = `markers:${cardKey}`;
    const [markers, setMarkers] = useState(() => {
        const saved = readJson(storageKey, []);
        // Markers saved by older versions have no color.
        return Array.isArray(saved) ? saved.map((marker) => ({ ...marker, color: isColor(marker.color) ? marker.color : MARKER_COLORS[0] })) : [];
    });
    const save = (next) => {
        writeJson(storageKey, next);
        setMarkers(next);
    };
    return {
        markers: stage ? stage.markers : markers,
        addMarker: (marker) => save([...markers, { ...marker, id: crypto.randomUUID() }].sort((a, b) => a.start - b.start)),
        updateMarker: (id, change) => save(markers.map((marker) => (marker.id === id ? { ...marker, ...change } : marker))),
        removeMarker: (id) => save(markers.filter((marker) => marker.id !== id)),
    };
}
