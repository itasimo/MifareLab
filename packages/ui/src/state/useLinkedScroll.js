import { useCallback, useEffect, useRef } from 'react';

const topOf = (element, pane) => element.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop;

/**
 * Scrolls two panes together, matching what they show rather than how long they are.
 * @param {() => [Element, Element][]} pairs Elements of the first and of the second pane that show the same thing, in order
 * @returns {() => void} To call after moving one pane alone, so that the other stays where it is
 */
export function useLinkedScroll(first, second, pairs) {
    const known = useRef([0, 0]);
    const settle = useCallback(() => { known.current = [first.current?.scrollTop ?? 0, second.current?.scrollTop ?? 0]; }, [first, second]);
    useEffect(() => {
        const panes = [first.current, second.current];
        const follow = (from) => () => {
            const [source, target] = [panes[from], panes[1 - from]];
            if (Math.abs(source.scrollTop - known.current[from]) < 1) return; // Moved from here, not by the user
            const stops = [[0, 0]];
            for (const pair of pairs()) {
                const place = pair.map((element, i) => topOf(element, panes[i]));
                if (place.every((top, i) => top > stops.at(-1)[i])) stops.push(place);
            }
            stops.push(panes.map((pane) => pane.scrollHeight));
            // The line that is matched goes from the top of the pane to its bottom, so both panes start and end together.
            const line = source.scrollTop / (source.scrollHeight - source.clientHeight) * source.scrollHeight;
            const next = Math.max(1, stops.findIndex((stop) => stop[from] >= line));
            const [a, b] = [stops[next - 1], stops[next]];
            const place = a[1 - from] + (b[1 - from] - a[1 - from]) * (line - a[from]) / (b[from] - a[from]);
            target.scrollTop = place / target.scrollHeight * (target.scrollHeight - target.clientHeight);
            settle();
        };
        const listeners = panes.map((pane, i) => [pane, follow(i)]);
        for (const [pane, listener] of listeners) pane.addEventListener('scroll', listener, { passive: true });
        return () => { for (const [pane, listener] of listeners) pane.removeEventListener('scroll', listener); };
    }, [first, second, pairs, settle]);
    return settle;
}
