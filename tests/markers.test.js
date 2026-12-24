import { expect, it } from 'vitest';
import { MARKER_COLORS, arrangeMarkers, markersAt, nextColor } from '../src/core/markers';

const marker = (id, start, end) => ({ id, start, end });
const byId = (markers) => Object.fromEntries(arrangeMarkers(markers).map((entry) => [entry.id, entry]));

it('nests markers at any depth, whatever the order they were added in', () => {
    const markers = [marker('d', 5, 6), marker('b', 2, 12), marker('a', 0, 16), marker('c', 4, 8), marker('e', 5, 6)];
    const arranged = byId(markers);
    expect(['a', 'b', 'c', 'd', 'e'].map((id) => arranged[id].lane)).toEqual([0, 1, 2, 3, 4]);
    expect(arranged.d.parents.map(({ id }) => id)).toEqual(['a', 'b', 'c']);
    expect(arranged.e.parents.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd']);
    expect(arrangeMarkers(markers).map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(markersAt(arrangeMarkers(markers), 5).map(({ id }) => id)).toEqual(['e', 'd', 'c', 'b', 'a']);
    expect(markersAt(arrangeMarkers(markers), 3).map(({ id }) => id)).toEqual(['b', 'a']);
});

it('keeps partly overlapping markers on different lines without nesting them', () => {
    const { a, b, c } = byId([marker('a', 0, 8), marker('b', 6, 12), marker('c', 12, 14)]);
    expect([a.lane, b.lane, c.lane]).toEqual([0, 1, 0]);
    expect(b.parents).toEqual([]);
});

it('never draws two markers of a byte on the same line', () => {
    let seed = 7;
    const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 200; round++) {
        const arranged = arrangeMarkers(Array.from({ length: 12 }, (_, id) => {
            const start = random(40);
            return marker(id, start, start + 1 + random(20));
        }));
        for (let i = 0; i < 60; i++) {
            const lanes = markersAt(arranged, i).map(({ lane }) => lane);
            expect(new Set(lanes).size).toBe(lanes.length);
        }
    }
});

it('suggests the least used color', () => {
    expect(nextColor([])).toBe(MARKER_COLORS[0]);
    expect(nextColor([{ color: MARKER_COLORS[0] }, { color: '#123456' }])).toBe(MARKER_COLORS[1]);
});
