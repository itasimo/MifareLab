import { useMemo, useRef, useState } from 'react';
import { complete, tokenize } from '@mifarelab/core/complete';
import { useLow, usePhone, useTouch } from '../state/usePhone';
import { useApp } from '../state/useApp';
import Icon from './Icon';

/** Hard to reach on the keyboard of a phone. */
const SYMBOLS = ['{', '}', '(', ')', '[', ']', "'", ':', ',', ';', '=>', '=', '.', '<', '>', '+', '&&', '||', '!'];
const PADDING = 12;
const NONE = { from: 0, items: [] };

/**
 * A text box with colors behind it and suggestions. On a computer they open next to the cursor; with a finger they are
 * in a bar above the keyboard, which holds the symbols of the language when there is nothing to suggest.
 */
export default function CodeEditor({ value, onChange, onRun, ...props }) {
    const { t } = useApp();
    const isTouch = useTouch();
    const isPhone = usePhone();
    const isLow = useLow();
    const hasBar = isTouch || isPhone || isLow;
    const area = useRef(null);
    const [open, setOpen] = useState(NONE);
    const [chosen, setChosen] = useState(0);
    const [focused, setFocused] = useState(false);
    const [scroll, setScroll] = useState([0, 0]);
    const tokens = useMemo(() => tokenize(value), [value]);

    const suggest = (forced = false) => {
        const { value: text, selectionStart, selectionEnd } = area.current;
        setOpen(selectionStart === selectionEnd ? complete(text, selectionStart, forced) : NONE);
        setChosen(0);
    };
    /** Writes as if typed, so that undo works. */
    const type = (text, from = area.current.selectionStart, caret = text.length) => {
        const box = area.current;
        box.focus();
        box.setSelectionRange(from, box.selectionEnd);
        if (!document.execCommand('insertText', false, text)) {
            box.setRangeText(text, from, box.selectionEnd, 'end');
            onChange(box.value);
        }
        box.setSelectionRange(from + caret, from + caret);
    };
    const indentAt = (at) => /^[ \t]*/.exec(area.current.value.slice(area.current.value.lastIndexOf('\n', at - 1) + 1, at))[0];
    const pick = ({ insert }) => {
        const text = insert.replaceAll('\n', `\n${indentAt(open.from)}`);
        const caret = text.indexOf('|');
        type(text.replace('|', ''), open.from, caret < 0 ? text.length : caret);
        // What was just completed often asks for the next word, such as a type between quotes.
        suggest();
    };
    const onKeyDown = (event) => {
        const { items } = open;
        const { selectionStart: at, value: text } = event.target;
        if (event.nativeEvent.isComposing) return;
        const stop = () => event.preventDefault();
        if (event.ctrlKey && event.key === ' ') { stop(); suggest(true); }
        else if (event.ctrlKey && event.key === 'Enter') { stop(); onRun?.(); }
        else if (event.ctrlKey || event.altKey || event.metaKey) return;
        else if (items.length && event.key === 'Escape') { stop(); event.stopPropagation(); setOpen(NONE); }
        else if (items.length && !hasBar && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) { stop(); setChosen((chosen + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length); }
        else if (items.length && !event.shiftKey && (event.key === 'Tab' || (event.key === 'Enter' && !hasBar))) { stop(); pick(items[chosen]); }
        else if (event.key === 'Tab' && !event.shiftKey) { stop(); type('    '); }
        else if (event.key === 'Enter') {
            stop();
            const indent = indentAt(at);
            const opens = /[([{]\s*$/.test(text.slice(text.lastIndexOf('\n', at - 1) + 1, at));
            const closes = opens && /^\s*[)\]}]/.test(text.slice(event.target.selectionEnd));
            const inner = `\n${indent}${opens ? '    ' : ''}`;
            type(closes ? `${inner}\n${indent}` : inner, at, inner.length);
            setOpen(NONE);
        }
    };

    const before = value.slice(0, open.from);
    const line = before.split('\n').length - 1;
    const column = before.length - before.lastIndexOf('\n') - 1;
    const list = open.items.map((entry, i) => (
        <button key={entry.label} id={`suggestion-${i}`} type="button" role="option" aria-selected={!hasBar && i === chosen} tabIndex={-1} title={entry.detail} className={hasBar ? 'suggestion' : `reading ${i === chosen ? 'active' : ''}`} ref={i === chosen && !hasBar ? (node) => node?.scrollIntoView({ block: 'nearest' }) : undefined} onPointerDown={(event) => event.preventDefault()} onClick={() => pick(entry)}>
            <span>{entry.label}</span>{!hasBar && <span className="ml-auto truncate pl-4 text-muted">{entry.detail}</span>}
        </button>
    ));
    return (
        <div className="flex min-h-0 flex-1 flex-col" {...props}>
            <div className="code script relative min-h-0 flex-1 overflow-hidden bg-base">
                <pre aria-hidden="true" className="pointer-events-none absolute top-0 left-0" style={{ padding: PADDING, transform: `translate(${-scroll[0]}px, ${-scroll[1]}px)` }}>{tokens.map(({ text, start, kind }) => (kind && kind !== 'word' ? <span key={start} data-token={kind}>{text}</span> : text))}{'\n'}</pre>
                <textarea
                    ref={area} className="absolute inset-0 h-full w-full resize-none bg-transparent whitespace-pre text-transparent caret-ink outline-none select-text" style={{ padding: PADDING }}
                    aria-label={t('plugin.code')} aria-autocomplete="list" aria-activedescendant={open.items.length && !hasBar ? `suggestion-${chosen}` : undefined}
                    spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off" wrap="off" defaultValue={value}
                    onChange={(event) => { onChange(event.target.value); suggest(); }} onKeyDown={onKeyDown} onClick={() => setOpen(NONE)}
                    onScroll={({ target }) => setScroll([target.scrollLeft, target.scrollTop])} onFocus={() => setFocused(true)} onBlur={() => { setFocused(false); setOpen(NONE); }}
                />
                {!hasBar && open.items.length > 0 && (
                    <div role="listbox" aria-label={t('plugin.suggestions')} className="script-list absolute z-10 w-80 max-w-full overflow-auto rounded-md border border-line bg-surface p-1 shadow-lg" style={{ '--line-at': line, '--column-at': column, '--pad': `${PADDING}px`, '--x': `${scroll[0]}px`, '--y': `${scroll[1]}px` }}>{list}</div>
                )}
            </div>
            {hasBar && focused && (
                <div className="flex h-11 shrink-0 items-center gap-1 border-t border-line bg-surface px-1">
                    <div role={list.length ? 'listbox' : 'toolbar'} aria-label={t(list.length ? 'plugin.suggestions' : 'plugin.symbols')} className="script-bar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
                        {list.length ? list : SYMBOLS.map((symbol) => <button key={symbol} type="button" tabIndex={-1} className="suggestion" onPointerDown={(event) => event.preventDefault()} onClick={() => { type(symbol); suggest(); }}>{symbol}</button>)}
                    </div>
                    {onRun && <button type="button" className="button active h-9 shrink-0" aria-label={t('plugin.test')} onPointerDown={(event) => event.preventDefault()} onClick={onRun}><Icon name="play" className="h-5 w-5" /></button>}
                </div>
            )}
        </div>
    );
}
