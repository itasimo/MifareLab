import { useEffect, useRef } from 'react';
import { useApp } from '../state/useApp';
import { TOUR, TOUR_STEPS } from '../tour';
import { heightLimit, place } from '../tour/place';
import Icon from './Icon';

const PADDING = 6;
/** Time for the page to draw and scroll before pointing at a byte: scrolling closes the popup. */
const HOVER_DELAY = 150;

/** Smallest rectangle around the elements, cut at the edges of the window. Null when none is visible. */
function around(selectors) {
    const boxes = selectors.map((selector) => document.querySelector(selector)?.getBoundingClientRect()).filter((box) => box?.width);
    if (!boxes.length) return null;
    return {
        left: Math.max(0, Math.min(...boxes.map(({ left }) => left)) - PADDING),
        top: Math.max(0, Math.min(...boxes.map(({ top }) => top)) - PADDING),
        right: Math.min(window.innerWidth, Math.max(...boxes.map(({ right }) => right)) + PADDING),
        bottom: Math.min(window.innerHeight, Math.max(...boxes.map(({ bottom }) => bottom)) + PADDING),
    };
}

/** Guided tour: darkens the window except for what it explains, with a dialog next to it. The page below is inert. */
export default function Tour({ onEnd }) {
    const { t, tour: { index, step }, moveTour } = useApp();
    const light = useRef(null);
    const dialog = useRef(null);
    const last = index === TOUR_STEPS.length - 1;
    const chapter = TOUR.find(({ id }) => id === step.chapter);

    useEffect(() => {
        for (const selector of [...step.target, ...step.reveal]) document.querySelector(selector)?.scrollIntoView({ block: 'center', inline: 'nearest' });
        dialog.current.focus({ preventScroll: true });
        if (step.hover === undefined) return undefined;
        const timer = setTimeout(() => document.querySelector(`main [data-byte="${step.hover}"]`)?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })), HOVER_DELAY);
        return () => {
            clearTimeout(timer);
            window.dispatchEvent(new Event('scroll')); // Closes the popup
        };
    }, [step]);

    // The target can move at any time: fonts, popups, window size. Reading its place at each frame covers them all.
    useEffect(() => {
        let frame;
        const follow = () => {
            const target = around(step.target);
            const view = { width: window.innerWidth, height: window.innerHeight };
            dialog.current.style.maxHeight = `min(32rem, ${heightLimit(target, dialog.current.offsetWidth, view)}px)`;
            const spot = place(target, { width: dialog.current.offsetWidth, height: dialog.current.offsetHeight }, view);
            dialog.current.style.transform = `translate(${Math.round(spot.left)}px, ${Math.round(spot.top)}px)`;
            // Without a target the light closes in the middle, and the whole window is dark.
            const box = target ?? { left: window.innerWidth / 2, right: window.innerWidth / 2, top: window.innerHeight / 2, bottom: window.innerHeight / 2 };
            Object.assign(light.current.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.right - box.left}px`, height: `${box.bottom - box.top}px`, borderWidth: target ? '' : '0' });
            frame = requestAnimationFrame(follow);
        };
        follow();
        return () => cancelAnimationFrame(frame);
    }, [step]);

    useEffect(() => {
        // Before the shortcuts of the page, which must not react.
        const press = (event) => {
            event.stopPropagation();
            if (event.target.closest?.('select') || event.ctrlKey || event.metaKey || event.altKey) return;
            const isButton = Boolean(event.target.closest?.('button'));
            if (event.key === 'ArrowRight' || (event.key === 'Enter' && !isButton)) {
                event.preventDefault();
                if (!last) moveTour(index + 1);
                else if (event.key === 'Enter') onEnd();
            } else if (event.key === 'ArrowLeft' && index) {
                event.preventDefault();
                moveTour(index - 1);
            }
        };
        window.addEventListener('keydown', press, true);
        return () => window.removeEventListener('keydown', press, true);
    }, [index, last, moveTour, onEnd]);

    return (
        <div className="contents">
            <div ref={light} className="tour-light" aria-hidden="true" />
            <div ref={dialog} role="dialog" aria-labelledby="tour-title" aria-describedby="tour-text" tabIndex={-1} className="tour-dialog">
                <div className="flex items-center gap-2 border-b border-line py-2 pr-2 pl-4">
                    <Icon name="lesson" className="h-5 w-5 text-accent" />
                    <select className="min-w-0 rounded-md bg-surface py-0.5 font-bold" aria-label={t('tour.chapters')} value={step.chapter} onChange={(event) => moveTour(TOUR_STEPS.findIndex((other) => other.chapter === event.target.value))}>
                        {TOUR.map(({ id }, i) => <option key={id} value={id}>{i + 1}. {t(`tour.chapter.${id}`)}</option>)}
                    </select>
                    <span className="ml-auto shrink-0 text-sm text-muted">{chapter.steps.findIndex(({ id }) => id === step.id) + 1}/{chapter.steps.length}</span>
                    <button className="button text-sm text-muted" onClick={onEnd}>{t('tour.exit')}</button>
                </div>
                <div className="h-1 shrink-0 bg-raised"><div className="h-full bg-accent transition-[width]" style={{ width: `${((index + 1) / TOUR_STEPS.length) * 100}%` }} /></div>
                <div key={index} className="tour-text flex min-h-0 flex-col gap-2 overflow-auto px-4 py-3 select-text">
                    <h2 id="tour-title" className="text-xl font-bold">{t(`tour.step.${step.id}.title`)}</h2>
                    <div id="tour-text" className="flex flex-col gap-2">{t(`tour.step.${step.id}.text`).split('\n').map((text) => <p key={text}><Rich text={text} /></p>)}</div>
                </div>
                <div className="flex items-center gap-2 border-t border-line p-2">
                    <button className="button flex items-center gap-1" disabled={!index} onClick={() => moveTour(index - 1)}><Icon name="back" className="h-4 w-4" />{t('tutorial.back')}</button>
                    <button className="button active ml-auto flex items-center gap-1 px-4!" onClick={() => (last ? onEnd() : moveTour(index + 1))}>{t(last ? 'tour.finish' : 'tutorial.forward')}{!last && <Icon name="next" className="h-4 w-4" />}</button>
                </div>
            </div>
        </div>
    );
}

/** Text with `code` between backticks. */
const Rich = ({ text }) => text.split('`').map((piece, i) => (i % 2 ? <code key={i} className="rounded bg-raised px-1">{piece}</code> : piece));
