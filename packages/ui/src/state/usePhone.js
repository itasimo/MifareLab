import { useSyncExternalStore } from 'react';

function mediaHook(text) {
    const query = window.matchMedia(text);
    const subscribe = (onChange) => {
        query.addEventListener('change', onChange);
        return () => query.removeEventListener('change', onChange);
    };
    return () => useSyncExternalStore(subscribe, () => query.matches);
}

// The desktop window is never this small.
/** Whether the page has the width of a phone held upright. The same width is `max-phone` in css/index.css. */
export const usePhone = mediaHook('(max-width: 639px)');
/** Whether the page is as low as a phone on its side, `low` in css/index.css. */
export const useLow = mediaHook('(max-height: 479px)');

/** Whether fingers are the main way to point, so there may be no keyboard. */
export const useTouch = mediaHook('(hover: none) and (pointer: coarse)');
