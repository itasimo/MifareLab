/** Colors offered for new markers, readable on both themes. Any other can be picked. */
export const MARKER_COLORS = ['#e5484d', '#f59e0b', '#22a55b', '#0ea5b7', '#8b5cf6', '#e0529c'];

export const isColor = (text) => /^#[0-9a-f]{6}$/i.test(text ?? '');

/** First suggested color that is used least, so neighbors usually differ. */
export function nextColor(markers) {
    const uses = MARKER_COLORS.map((color) => markers.filter((marker) => marker.color === color).length);
    return MARKER_COLORS[uses.indexOf(Math.min(...uses))];
}

const contains = (outer, inner) => outer.start <= inner.start && outer.end >= inner.end;

/**
 * Works out how markers overlap. The larger ones come first, so a marker inside others follows them.
 * - `lane`: line to draw it on. Markers that share a byte are never on the same line; 0 is the farthest from the bytes
 * - `parents`: markers that contain it, largest first. Of two equal ranges, the older contains the newer
 * @param {{id: string, start: number, end: number}[]} markers
 * @returns {Object[]} Markers by position, each right after the ones that contain it
 */
export function arrangeMarkers(markers) {
    const placed = [];
    for (const marker of [...markers].sort((a, b) => (b.end - b.start) - (a.end - a.start))) {
        const overlapping = placed.filter(({ start, end }) => start < marker.end && end > marker.start);
        let lane = 0;
        while (overlapping.some((other) => other.lane === lane)) lane++;
        placed.push({ ...marker, lane, parents: overlapping.filter((other) => contains(other, marker)) });
    }
    // Sorting is stable: equal ranges keep the order above.
    return placed.sort((a, b) => a.start - b.start || b.end - a.end);
}

/** Arranged markers on a byte, from the smallest to the largest. */
export const markersAt = (arranged, index) => arranged.filter(({ start, end }) => index >= start && index < end).sort((a, b) => b.lane - a.lane);
