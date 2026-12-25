import { useEffect, useRef } from 'react';
import { platform } from '../platform';

/** Whoever has something to go back from, latest last. */
const waiting = [];
let isPushed = false;

/** While somebody waits, one entry of the history stands for them, so Android sends the button here instead of closing the app. */
function update() {
    if (waiting.length && !isPushed) window.history.pushState({ back: true }, '');
    else if (!waiting.length && isPushed) window.history.back();
    isPushed = waiting.length > 0;
}
let timer;
/** After everything that changes together has changed. */
const updateSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(update);
};

if (typeof window !== 'undefined') {
    window.addEventListener('popstate', () => {
        if (!isPushed) return;
        isPushed = false;
        waiting.at(-1)?.current();
        updateSoon();
    });
}

/**
 * The back button of the phone.
 * @param {(() => void)|null} goBack Null when there is nothing to go back from
 */
export function useBack(goBack) {
    const handler = useRef(goBack);
    useEffect(() => { handler.current = goBack; });
    const isWaiting = Boolean(goBack) && platform.kind === 'android';
    useEffect(() => {
        if (!isWaiting) return undefined;
        waiting.push(handler);
        updateSoon();
        return () => {
            waiting.splice(waiting.indexOf(handler), 1);
            updateSoon();
        };
    }, [isWaiting]);
}
