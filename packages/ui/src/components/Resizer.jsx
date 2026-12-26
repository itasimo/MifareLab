import { createElement, useRef } from 'react';
import { useApp } from '../state/useApp';
import { usePhone } from '../state/usePhone';
import { setSize, useSize } from '../state/useSize';

const PLACE = {
    left: 'inset-y-0 -left-1 w-2 cursor-col-resize',
    right: 'inset-y-0 -right-1 w-2 cursor-col-resize',
    top: 'inset-x-0 -top-1 h-2 cursor-row-resize',
};
const STEP = 16;

/**
 * A line on the edge of a panel to drag, so that the panel takes more or less room. The panel needs `relative` and
 * the size from `useSize(id)`. Double click, or Home, gives the panel back its own size; arrows move it too.
 * @param {{id: string, edge: 'left'|'right'|'top', min?: number, reserve?: number}} props `edge` is the side of the
 *   panel it is on; `reserve` is the room always left to the rest of the panel's container
 */
export default function Resizer({ id, edge, min = 160, reserve = 240 }) {
    const { t } = useApp();
    const size = useSize(id);
    const handle = useRef(null);
    const isRow = edge === 'top';
    const limits = () => {
        const panel = handle.current.parentElement;
        const room = isRow ? panel.parentElement.clientHeight : panel.parentElement.clientWidth;
        return { panel, max: Math.max(min, room - reserve) };
    };
    const clamp = (value, max) => Math.min(max, Math.max(min, value));
    const press = (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        const { panel, max } = limits();
        const from = isRow ? event.clientY : event.clientX;
        const start = isRow ? panel.offsetHeight : panel.offsetWidth;
        // A panel on the right, or below, grows when the line moves away from it.
        const sign = edge === 'right' ? 1 : -1;
        handle.current.setPointerCapture(event.pointerId);
        document.body.classList.add(isRow ? 'resizing-row' : 'resizing');
        const move = (next) => setSize(id, clamp(start + sign * ((isRow ? next.clientY : next.clientX) - from), max));
        const stop = () => {
            handle.current?.removeEventListener('pointermove', move);
            document.body.classList.remove('resizing', 'resizing-row');
        };
        handle.current.addEventListener('pointermove', move);
        handle.current.addEventListener('pointerup', stop, { once: true });
        handle.current.addEventListener('pointercancel', stop, { once: true });
    };
    const key = (event) => {
        const grow = { ArrowLeft: edge === 'left', ArrowRight: edge === 'right', ArrowUp: isRow, ArrowDown: false }[event.key];
        const shrink = { ArrowLeft: edge === 'right', ArrowRight: edge === 'left', ArrowDown: isRow, ArrowUp: false }[event.key];
        if (event.key === 'Home') setSize(id, null);
        else if (grow || shrink) {
            const { panel, max } = limits();
            setSize(id, clamp((isRow ? panel.offsetHeight : panel.offsetWidth) + (grow ? STEP : -STEP), max));
        } else return;
        event.preventDefault();
    };
    return (
        <div ref={handle} role="separator" tabIndex={0} aria-orientation={isRow ? 'horizontal' : 'vertical'} aria-label={t('resize')} title={t('resizeHint')} aria-valuenow={size ?? undefined}
            className={`resizer absolute z-10 touch-none max-phone:hidden ${PLACE[edge]}`} onPointerDown={press} onDoubleClick={() => setSize(id, null)} onKeyDown={key} />
    );
}

/**
 * A panel whose size the user can change by dragging its edge. Its content goes in an inner box, so a panel that
 * scrolls does not take the line with it. On a phone panels keep their own size.
 * @param {{id: string, edge: 'left'|'right'|'top', as?: string, className?: string, inner?: string}} props `className` is
 *   for the panel, with its own size; `inner` for the box of the content
 */
export function Panel({ id, edge, min, reserve = 240, as = 'div', className = '', inner = '', children, ...props }) {
    const size = useSize(id);
    const phone = usePhone();
    // When the room shrinks, as when another panel opens, the rest keeps what it needs.
    const most = `calc(100% - ${reserve}px)`;
    const style = phone || size === null ? undefined : edge === 'top' ? { height: size, maxHeight: most } : { width: size, maxWidth: most };
    return createElement(as, { ...props, className: `relative flex ${className}`, style }, (
        <>
            <Resizer id={id} edge={edge} min={min} reserve={reserve} />
            <div className={`flex min-h-0 min-w-0 flex-1 ${inner}`}>{children}</div>
        </>
    ));
}
