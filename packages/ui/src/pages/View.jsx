import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AsciiBytes, HexBytes } from '../components/Bytes';
import HexPad from '../components/HexPad';
import HistoryPanel from '../components/HistoryPanel';
import Icon from '../components/Icon';
import { RowInfo } from '../components/InfoButton';
import Sections from '../components/Sections';
import { parseHex } from '@mifarelab/core/bytes';
import { unitNumber, unitSize } from '@mifarelab/core/dump';
import { countEdits, setByte, setBytes } from '@mifarelab/core/edit';
import { unitOfInfo } from '../guide';
import { useApp } from '../state/useApp';
import { useBack } from '../state/useBack';
import { usePhone, useTouch } from '../state/usePhone';
import { useStage } from '../state/useStage';

const nothing = () => {};
import { resolveStep } from '../tutorial';

/** Hex editor: click a byte and type. */
export default function View({ dump }) {
    const { t, settings, editDump, undoEdit, redoEdit, guide, showGuide, tutorial } = useApp();
    const [cursor, setCursor] = useStage('cursor', null);
    const [digit, setDigit] = useState(''); // First digit of the byte being typed
    const [fix, setFix] = useState(settings.fix);
    const [isHistory, setIsHistory] = useStage('history', false);
    const grid = useRef(null);
    const [phone, touch] = [usePhone(), useTouch()];
    const hasPad = phone || touch;
    const size = unitSize(dump);
    const edits = useMemo(() => countEdits(dump), [dump]);
    const original = useMemo(() => {
        let first = dump;
        while (first.previous) first = first.previous;
        return first;
    }, [dump]);

    // Bytes the current lesson talks about
    const lit = useMemo(() => (tutorial ? resolveStep(tutorial, dump).ranges : []), [tutorial, dump]);
    const litStart = lit[0]?.[0];
    useEffect(() => {
        if (litStart !== undefined) grid.current.querySelector(`[data-byte="${litStart}"]`)?.scrollIntoView({ block: 'center' });
    }, [litStart, tutorial?.index]);

    const move = (to) => {
        setCursor(Math.max(0, Math.min(dump.bytes.length - 1, to)));
        setDigit('');
    };
    useEffect(() => {
        if (cursor !== null) grid.current.querySelector(`[data-byte="${cursor}"]`)?.scrollIntoView({ block: 'nearest' });
    }, [cursor]);

    useBack(hasPad && cursor !== null ? () => { setCursor(null); setDigit(''); } : null);

    const onKeyDown = (event) => {
        if (event.ctrlKey || event.metaKey) {
            if ('zy'.includes(event.key.toLowerCase())) setDigit(''); // App.jsx does the rest, on every page
            return;
        }
        if (cursor === null || event.altKey) return;
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -size, ArrowDown: size }[event.key];
        if (step) {
            move(cursor + step);
        } else if (event.key === 'Escape') {
            if (digit) setDigit('');
            else setCursor(null);
        } else if (event.key === 'Backspace') {
            if (digit) setDigit('');
            else move(cursor - 1);
        } else if (/^[0-9a-f]$/i.test(event.key)) {
            if (!digit) {
                setDigit(event.key.toUpperCase());
            } else {
                editDump(setByte(dump, cursor, parseInt(digit + event.key, 16), fix));
                move(cursor + 1);
            }
        } else return;
        event.preventDefault();
    };
    const onPaste = (event) => {
        if (cursor === null) return;
        event.preventDefault();
        let bytes;
        try {
            ({ bytes } = parseHex(event.clipboardData.getData('text')));
        } catch {
            return; // Not hexadecimal: there is nothing to paste
        }
        if (!bytes.length) return;
        editDump(setBytes(dump, cursor, [...bytes], fix), { kind: 'pasted', vars: { count: bytes.length } });
        move(cursor + bytes.length);
    };

    return (
        <div className="flex h-full flex-col">
            <div data-tour="edit-bar" className="bar @container flex h-12 shrink-0 items-center gap-x-4 border-b border-line px-5">
                <span className="min-w-0 flex-1 truncate text-muted max-phone:hidden low:invisible">{edits ? t('edit.count', { count: edits }) : t('edit.hint')}</span>
                <label className="flex shrink-0 items-center gap-2 whitespace-nowrap max-phone:mr-auto max-phone:min-w-0 max-phone:shrink! max-phone:leading-tight max-phone:whitespace-normal" title={t('edit.fixHint')}>
                    <input type="checkbox" className="shrink-0" checked={fix} onChange={(event) => setFix(event.target.checked)} /><span>{t('edit.fix')}</span>
                </label>
                <button className="button flex items-center gap-1.5" aria-label={t('edit.undo')} title={t('edit.undo')} disabled={!dump.previous} onClick={() => { setDigit(''); undoEdit(dump); }}><Icon name="undo" className="h-4 w-4" /><span className="hidden @3xl:inline">{t('edit.undo')}</span></button>
                <button className="button" aria-label={t('edit.redo')} title={t('edit.redo')} disabled={!dump.future} onClick={() => { setDigit(''); redoEdit(dump); }}><Icon name="redo" className="h-4 w-4" /></button>
                <button className={`button flex items-center gap-1.5 ${isHistory ? 'active' : ''}`} aria-pressed={isHistory} title={t('history.title')} aria-label={t('history.title')} onClick={() => setIsHistory(!isHistory)}><Icon name="history" className="h-4 w-4" /><span className="hidden @3xl:inline">{t('history.title')}</span></button>
            </div>
            <div className="flex min-h-0 flex-1 max-phone:flex-col">
            <div
                ref={grid}
                data-tour="hex"
                tabIndex={0}
                role="group"
                aria-label={t('nav.view')}
                className={`min-h-0 min-w-0 flex-1 overflow-auto p-5 outline-none max-phone:px-3 ${lit.length ? 'spotlight' : ''}`}
                onKeyDown={onKeyDown}
                onPaste={onPaste}
                onClick={(event) => {
                    const info = unitOfInfo(event);
                    if (info !== null) showGuide({ unit: info });
                    else if (event.target.dataset.byte && Number(event.target.dataset.byte) !== cursor) move(Number(event.target.dataset.byte));
                    else if (!event.target.closest('button')) {
                        // The same byte again, or an empty place
                        setCursor(null);
                        setDigit('');
                    }
                }}
            >
                <Sections dump={dump}>
                    {({ first, count }) => Array.from({ length: count }, (_, i) => {
                        const unit = first + i;
                        const here = cursor !== null && Math.floor(cursor / size) === unit;
                        return <Row key={unit} dump={dump} original={original} unit={unit} size={size} cursor={here ? cursor : -1} digit={here ? digit : ''} lit={litIn(lit, unit * size, size)} explained={guide.at(-1)?.unit === unit} infoLabel={t('guide.open')} />;
                    })}
                </Sections>
            </div>
            {hasPad && cursor !== null && !guide.length && !tutorial && !isHistory && <HexPad onKey={(key) => onKeyDown({ key, preventDefault: nothing })} />}
            {isHistory && !guide.length && !tutorial && <HistoryPanel dump={dump} onClose={() => setIsHistory(false)} onShow={move} />}
            </div>
        </div>
    );
}

/** Which bytes of a row are lit, one character each, or nothing: a string is quick to compare. */
function litIn(ranges, start, size) {
    if (!ranges.some(([from, to]) => from < start + size && to > start)) return '';
    return Array.from({ length: size }, (_, i) => (ranges.some(([from, to]) => start + i >= from && start + i < to) ? '1' : '0')).join('');
}

/** Redrawn only when its own bytes or the cursor in it change, so typing stays fast on big cards. */
const Row = memo(function Row({ dump, original, unit, size, cursor, digit, lit, explained, infoLabel }) {
    const start = unit * size;
    const byteProps = (index) => {
        const edited = dump.bytes[index] !== original.bytes[index] || dump.known[index] !== original.known[index];
        return {
            className: `${edited ? 'edited' : ''} ${index === cursor ? 'selected' : ''} ${lit[index - start] === '1' ? 'lit' : ''}`,
            ...(index === cursor && digit && { text: `${digit}_` }),
        };
    };
    return (
        <div data-tour={`row-${unit}`} className={`row ${size === 16 ? 'row-16' : ''} ${explained ? 'explained' : ''}`}>
            <RowInfo unit={unit} number={unitNumber(dump, unit)} size={size} label={infoLabel} />
            <span className="flex"><HexBytes dump={dump} start={start} end={start + size} byteProps={byteProps} /></span>
            <AsciiBytes dump={dump} start={start} end={start + size} />
        </div>
    );
}, (before, after) => {
    if (before.cursor !== after.cursor || before.digit !== after.digit || before.original !== after.original || before.explained !== after.explained || before.lit !== after.lit || before.infoLabel !== after.infoLabel) return false;
    if (before.dump === after.dump) return true;
    for (let i = after.unit * after.size; i < (after.unit + 1) * after.size; i++) {
        if (before.dump.bytes[i] !== after.dump.bytes[i] || before.dump.known[i] !== after.dump.known[i]) return false;
    }
    return true;
});
