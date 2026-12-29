import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { explainCall } from '@mifarelab/core/functions';
import { useApp } from '../../state/useApp';
import Icon from '../Icon';

const MARGIN = 6;
const STEP_MS = 700;
const HOLD_MS = 1800;
const C_WORDS = /\b(?:for|return|const|int|void|uint8_t|uint16_t|date)\b/;
const C_TOKENS = /(\/\/.*$|\b0x[0-9A-F]+\b|\b\d+\b|\b(?:for|return|const|int|void|uint8_t|uint16_t|date)\b|\b[a-z_0-9]+(?=\())/gi;

/** A line of C, colored like the code view. */
function SourceLine({ text }) {
    const parts = text.split(C_TOKENS).filter((part) => part !== undefined && part !== '');
    return (
        <div className="whitespace-pre">
            {parts.map((part, i) => {
                const kind = part.startsWith('//') ? 'comment' : /^(0x[0-9A-F]+|\d+)$/i.test(part) ? 'number' : C_WORDS.test(part) && /^\w+$/.test(part) ? 'type' : /^[a-z_0-9]+$/i.test(part) && text.includes(`${part}(`) ? 'call' : undefined;
                return <span key={i} data-token={kind}>{part}</span>;
            })}
        </div>
    );
}

/**
 * What a function of the code view does, with its code and the arguments of this call; below it, the call run on the
 * bytes of the card one step at a time.
 * @param {{top: number, bottom: number, left: number, right: number}} props.anchor Where the name of the function is
 */
export default function FunctionCard({ dump, call, anchor, onClose, onEnter, onLeave, onPin }) {
    const { t } = useApp();
    const info = useMemo(() => explainCall(dump, call), [dump, call]);
    const [view, setView] = useState('code');
    const root = useRef(null);

    // Placed once, below the name, above it or beside it, never over it; then it grows away from the name, so it
    // stays under the pointer when it changes size.
    const place = useRef(null);
    useLayoutEffect(() => {
        const { offsetWidth: width, offsetHeight: height, style } = root.current;
        if (!place.current) {
            const [below, above] = [anchor.bottom + MARGIN, anchor.top - MARGIN - height];
            if (below + height <= window.innerHeight) place.current = { top: below, left: anchor.left };
            else if (above >= 0) place.current = { bottom: window.innerHeight - anchor.top + MARGIN, left: anchor.left };
            else place.current = { top: Math.max(0, anchor.top - height / 2), left: anchor.left - MARGIN - width >= 0 ? anchor.left - MARGIN - width : anchor.right + MARGIN };
        }
        const { top, bottom, left } = place.current;
        style.left = `${Math.max(0, Math.min(left, window.innerWidth - width))}px`;
        if (bottom === undefined) {
            style.top = `${Math.max(0, Math.min(top, window.innerHeight - height))}px`;
            style.bottom = '';
        } else {
            style.bottom = `${Math.max(0, Math.min(bottom, window.innerHeight - height))}px`;
            style.top = 'auto';
        }
    });
    useEffect(() => {
        const keys = (event) => {
            if (event.key === 'Escape') onClose();
            else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') setView(event.key === 'ArrowDown' ? 'steps' : 'code');
            else return;
            event.preventDefault();
            event.stopPropagation();
        };
        window.addEventListener('keydown', keys, true);
        return () => window.removeEventListener('keydown', keys, true);
    }, [onClose]);

    if (!info) return null;
    const turn = view === 'code' ? 'steps' : 'code';
    return (
        <div ref={root} role="dialog" aria-label={info.id} className="fixed top-0 left-0 z-20 w-max max-w-[min(34rem,calc(100vw-0.5rem))] rounded-lg border border-line bg-surface shadow-lg" onPointerEnter={onEnter} onPointerLeave={onLeave} onPointerDown={onPin}>
            <header className="flex items-center gap-2 border-b border-line px-3 py-1.5">
                <span className="code font-bold"><span data-token="call">{info.id}</span></span>
                <span className="min-w-0 flex-1 truncate text-muted">{t(`fn.title.${info.family}`)}</span>
                <button type="button" className="button p-1!" aria-label={t('fn.close')} onClick={onClose}><Icon name="close" className="h-4 w-4" /></button>
            </header>
            {view === 'code' ? <Explanation info={info} /> : <Steps info={info} />}
            <footer className="flex items-center gap-2 border-t border-line px-3 py-1.5">
                <Verdict info={info} />
                <button type="button" className="button ml-auto flex items-center gap-1.5" aria-keyshortcuts={turn === 'steps' ? 'ArrowDown' : 'ArrowUp'} onClick={() => setView(turn)}>
                    {t(turn === 'steps' ? 'fn.toSteps' : 'fn.toCode')}<Icon name="down" className={`h-4 w-4 ${turn === 'code' ? 'rotate-180' : ''}`} />
                </button>
            </footer>
        </div>
    );
}

function Explanation({ info }) {
    const { t } = useApp();
    return (
        <div className="flex max-h-[50vh] flex-col gap-2 overflow-auto px-3 py-2">
            <div className="code overflow-auto rounded-md bg-base px-2 py-1 text-sm">{info.source.map((line, i) => <SourceLine key={i} text={line} />)}</div>
            <p className="max-w-[32rem]">{t(`fn.what.${info.family}`)}{info.variant && ` ${t(`fn.variant.${info.variant}`)}`}</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                {info.args.map(({ name, value }) => (
                    <div key={name} className="contents">
                        <dt className="code"><span data-token="name">{name}</span></dt>
                        <dd className="min-w-0"><span className="code font-bold">{value}</span> <span className="text-muted">{t(`fn.arg.${name}`)}</span></dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}

function Verdict({ info }) {
    const { t } = useApp();
    return (
        <span className="code text-sm">
            <span className="text-muted">{t('fn.result')}</span> <b>{info.result}</b>
            {info.stored !== null && <> <span className="text-muted">· {t('fn.stored')}</span> <b>{info.stored}</b> <span className={info.matches ? 'text-accent' : 'text-danger'}>{info.matches ? '✓' : '✗'}</span></>}
        </span>
    );
}

/** The call run one step at a time, again and again. Without motion it waits for the slider. */
function Steps({ info }) {
    const { t } = useApp();
    const still = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);
    const last = info.steps.length - 1;
    const [step, setStep] = useState(still ? last : 0);
    const [playing, setPlaying] = useState(!still);
    useEffect(() => {
        if (!playing) return undefined;
        const timer = setTimeout(() => setStep((old) => (old >= last ? 0 : old + 1)), step >= last ? HOLD_MS : STEP_MS);
        return () => clearTimeout(timer);
    }, [playing, step, last]);
    const current = info.steps[step];
    const done = info.steps.slice(0, step + 1).map(({ index }) => index).filter((index) => index !== null);
    return (
        <div className="flex w-[min(30rem,calc(100vw-2rem))] flex-col gap-2 px-3 py-2">
            {info.bytes.length > 0 && (
                <div className="code flex flex-wrap gap-1" aria-hidden="true">
                    {info.bytes.map((byte, i) => (
                        <span key={i} className={`fn-byte rounded px-1 ${current.index === i ? 'fn-now' : done.includes(i) ? 'fn-done' : ''}`}>{byte.toString(16).toUpperCase().padStart(2, '0')}</span>
                    ))}
                </div>
            )}
            <div className="code flex items-baseline gap-3" aria-live="polite">
                <span className="min-w-0 flex-1 truncate text-muted">{current.text}</span>
                <span key={step} className="fn-value text-xl font-bold">{info.family === 'days' ? t('fn.days', { count: current.value }) : current.value}</span>
            </div>
            <span className="flex items-center gap-2">
                <button type="button" className="button p-1!" aria-label={t(playing ? 'fn.pause' : 'fn.play')} onClick={() => setPlaying(!playing)}><Icon name={playing ? 'pause' : 'play'} className="h-4 w-4" /></button>
                <input type="range" className="min-w-0 flex-1" min={0} max={last} value={step} aria-label={t('fn.step')} onChange={(event) => { setPlaying(false); setStep(Number(event.target.value)); }} />
                <span className="code w-12 text-right text-sm text-muted">{step}/{last}</span>
            </span>
        </div>
    );
}
