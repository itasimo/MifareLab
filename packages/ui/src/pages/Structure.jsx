import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AsciiBytes, HexBytes, RowNumber } from '../components/Bytes';
import Icon from '../components/Icon';
import { Panel } from '../components/Resizer';
import CardMap from '../components/structure/CardMap';
import ChecksumTool from '../components/structure/ChecksumTool';
import FieldEditor from '../components/structure/FieldEditor';
import FunctionCard from '../components/structure/FunctionCard';
import HypothesisTool from '../components/structure/HypothesisTool';
import SearchTool from '../components/structure/SearchTool';
import TemplateMenu from '../components/structure/TemplateMenu';
import { codeText, decompile } from '@mifarelab/core/decompile';
import { getSections, unitNumber, unitSize } from '@mifarelab/core/dump';
import { actorsOf, canModify } from '@mifarelab/core/rules';
import { mapDump } from '@mifarelab/core/stats';
import { referrersOf } from '@mifarelab/core/structure';
import { useAnalysis } from '../state/useAnalysis';
import { useApp } from '../state/useApp';
import { useLinkedScroll } from '../state/useLinkedScroll';
import { usePhone } from '../state/usePhone';
import { useStage } from '../state/useStage';

const TABS = [['field', 'pencil'], ['search', 'search'], ['hypothesis', 'bulb'], ['checksum', 'hash'], ['map', 'grid']];

/** The whole field a byte belongs to, as a selection. */
const select = (field) => ({ start: field.start, end: field.end, field: field.id });

/**
 * Automatic analysis, laid out like a decompiler: bytes on the left, the structure they form on the right, tools
 * below. Everything points at the same selection, `{start, end, field?}`.
 */
export default function Structure({ dump, at }) {
    const { t, showInfo, stage, guide } = useApp();
    const analysis = useAnalysis(dump);
    const { program } = analysis;
    const { fields } = program;
    const lines = useMemo(() => decompile(dump, program), [dump, program]);
    const map = useMemo(() => mapDump(dump), [dump]);
    const byId = useMemo(() => new Map(fields.map((field) => [field.id, field])), [fields]);
    const fieldAt = useCallback((index) => fields.find(({ start, end }) => index >= start && index < end), [fields]);
    const [chosen, setSelection] = useState(() => {
        const field = at === undefined || at === null ? null : fieldAt(at);
        return field ? select(field) : null;
    });
    const selection = useMemo(() => (stage ? stage.byte !== undefined && select(fieldAt(stage.byte)) || null : chosen), [stage, chosen, fieldAt]);
    const [tab, setTab] = useStage('tab', 'field');
    const [actor, setActor] = useStage('actor', ''); // Whose rights to show: a key, 'any' or 'password'
    const [anchor, setAnchor] = useState(null); // Byte where a drag started
    const phone = usePhone();
    const [side, setSide] = useStage('side', 'bytes'); // The one shown on a phone
    const listing = useRef(null);
    const code = useRef(null);
    // The function under the pointer in the code, or the one touched, with what it does
    const [fn, setFn] = useState(null);
    const fnTimer = useRef(0);
    const openFn = (element, pinned = false) => {
        const [line, at] = element.dataset.call.split(':').map(Number);
        const call = lines[line]?.tokens[at]?.call;
        if (!call) return;
        const { top, bottom, left, right } = element.getBoundingClientRect();
        clearTimeout(fnTimer.current);
        setFn({ key: element.dataset.call, call, anchor: { top, bottom, left, right }, pinned });
    };
    const keepFn = () => clearTimeout(fnTimer.current);
    // Opened by a touch or used once, it stays until it is closed
    const pinFn = () => setFn((old) => old && { ...old, pinned: true });
    const leaveFn = () => {
        clearTimeout(fnTimer.current);
        fnTimer.current = setTimeout(() => setFn((old) => (old?.pinned ? old : null)), 300);
    };
    useEffect(() => {
        if (!fn?.pinned) return undefined;
        const outside = (event) => { if (!event.target.closest?.('[role=dialog], [data-call]')) setFn(null); };
        window.addEventListener('pointerdown', outside);
        return () => window.removeEventListener('pointerdown', outside);
    }, [fn?.pinned]);
    const hoverFn = (event) => {
        const element = event.pointerType === 'mouse' && event.target.closest?.('[data-call]');
        if (!element || element.dataset.call === fn?.key) return;
        clearTimeout(fnTimer.current);
        fnTimer.current = setTimeout(() => openFn(element), 250);
    };
    const settle = useLinkedScroll(listing, code, useCallback(() => {
        const rows = listing.current.querySelectorAll('.row');
        return Array.from(code.current.querySelectorAll('[data-fields]'), (line) => [rows[Math.floor(byId.get(line.dataset.fields.split(' ')[0])?.start / unitSize(dump))], line]).filter(([row]) => row);
    }, [byId, dump]));
    const current = selection?.field ? byId.get(selection.field) : null;

    const linked = useMemo(() => {
        if (!selection) return new Set();
        const targets = current?.refs.flatMap((ref) => fields.filter(({ start, end }) => start < ref.end && end > ref.start)) ?? [];
        return new Set([...targets, ...referrersOf(fields, selection)].filter((field) => field !== current).map(({ id }) => id));
    }, [fields, selection, current]);

    const locked = useMemo(() => new Set(actor ? fields.filter((field) => !canModify(dump, field, actor)).map(({ id }) => id) : []), [dump, fields, actor]);

    /** Selects something and brings it into view on both sides, except in the pane that was clicked. */
    const show = useCallback((next, from) => {
        setSelection(next);
        if (!next) return;
        requestAnimationFrame(() => {
            if (from !== 'listing') listing.current?.querySelector(`[data-byte="${next.start}"]`)?.scrollIntoView({ block: 'nearest' });
            const id = next.field ?? fieldAt(next.start)?.id;
            if (from !== 'code' && id) code.current?.querySelector(`[data-fields~="${id}"]`)?.scrollIntoView({ block: 'nearest' });
            settle();
        });
    }, [fieldAt, settle]);
    /** On a phone only one side fits: the other opens at the same place. */
    const turn = (next) => {
        setSide(next);
        if (selection) show(selection, next === 'code' ? 'listing' : 'code');
    };
    const showField = useCallback((id, from) => {
        const field = byId.get(id);
        if (field) show(select(field), from);
    }, [byId, show]);

    // Whatever the page was opened for is centered once.
    useEffect(() => {
        if (at === undefined || at === null) return;
        listing.current?.querySelector(`[data-byte="${at}"]`)?.scrollIntoView({ block: 'center' });
        const id = fieldAt(at)?.id;
        if (id) code.current?.querySelector(`[data-fields~="${id}"]`)?.scrollIntoView({ block: 'center' });
        settle();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [at]);

    useEffect(() => {
        const stop = () => setAnchor(null);
        const press = (event) => {
            if (event.target.closest('input, select, textarea')) return;
            if (event.key === 'Escape') setSelection(null);
            // The keys Ghidra uses to rename and to change type
            const input = event.key.toLowerCase() === 'l' ? 'name' : event.key.toLowerCase() === 't' ? 'type' : event.key.toLowerCase() === 'v' ? 'value' : null;
            if (!input || event.ctrlKey || event.metaKey || event.altKey) return;
            event.preventDefault();
            setTab('field');
            requestAnimationFrame(() => document.querySelector(`[data-input="${input}"]`)?.focus());
        };
        window.addEventListener('pointerup', stop);
        window.addEventListener('keydown', press);
        return () => {
            window.removeEventListener('pointerup', stop);
            window.removeEventListener('keydown', press);
        };
    }, [setTab]);

    const byteOf = (event) => (event.target.dataset?.byte === undefined ? null : Number(event.target.dataset.byte));
    const press = (event) => {
        const index = byteOf(event);
        if (event.button !== 0 || index === null || (event.type === 'pointerdown' && event.pointerType === 'touch')) return;
        if (event.shiftKey && selection) {
            show({ start: Math.min(selection.start, index), end: Math.max(selection.end, index + 1) }, 'listing');
            return;
        }
        setAnchor(index);
        const field = fieldAt(index);
        // First the field, then the single byte, then nothing.
        const isWhole = field && selection?.field === field.id;
        const isByte = selection?.start === index && selection.end === index + 1;
        const range = selection && !selection.field && selection;
        if (isByte) show(null);
        // A finger cannot drag without scrolling: after a single byte, another one ends the range.
        else if (event.type === 'click' && range && range.end - range.start === 1) show({ start: Math.min(range.start, index), end: Math.max(range.end, index + 1) }, 'listing');
        else if (field && !isWhole) show(select(field), 'listing');
        else show({ start: index, end: index + 1 }, 'listing');
    };
    const drag = (event) => {
        const index = byteOf(event);
        if (anchor === null || index === null || (index === anchor && selection?.field)) return;
        const next = { start: Math.min(anchor, index), end: Math.max(anchor, index) + 1 };
        if (next.start !== selection?.start || next.end !== selection?.end) show(next, 'listing');
    };

    const { kinds, chip } = program.profile;
    return (
        <div className="@container flex h-full flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4 whitespace-nowrap max-phone:h-auto max-phone:flex-wrap max-phone:gap-1 max-phone:px-2 max-phone:py-1">
                <ul data-tour="kinds" className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto max-phone:basis-full [&::-webkit-scrollbar]:hidden" aria-label={t('structure.kinds')} hidden={phone && !kinds.length && !chip}>
                    {kinds.map(({ id, cluster, at: place }) => (
                        <li key={`${id}${cluster ?? ''}`} className="shrink-0">
                            <button className="chip" disabled={place === null} title={t(`structure.kindHint.${id}`)} onClick={() => { const field = fieldAt(place); if (field) show(select(field)); }}>{cluster ? t(`mad.cluster.${cluster}`) : t(`structure.kind.${id}`)}</button>
                        </li>
                    ))}
                    {chip && <li className="shrink-0"><span className="chip" title={t('structure.chipHint')}>{chip}</span></li>}
                </ul>
                {phone && (
                    <div className="flex gap-0.5 rounded-lg bg-surface p-0.5" role="tablist">
                        {[['bytes', 'grid'], ['code', 'code']].map(([id, icon]) => <button key={id} role="tab" aria-selected={side === id} className={`button flex items-center gap-1.5 ${side === id ? 'active' : ''}`} onClick={() => turn(id)}><Icon name={icon} className="h-4 w-4" />{t(`structure.side.${id}`)}</button>)}
                    </div>
                )}
                {analysis.plugins.errors.map(({ name, error }) => <span key={name} className="max-w-60 truncate text-sm text-danger" title={error}>{t('plugin.failed', { name })}</span>)}
                {analysis.siblings.length > 1 && <span data-tour="siblings" className="hidden text-sm text-muted @4xl:inline" title={t('structure.siblingsHint')}>{t('structure.siblings', { count: analysis.siblings.length })}</span>}
                <select data-tour="actor" className="min-w-0 rounded-md max-phone:flex-1 max-phone:basis-16 border border-line bg-surface px-2 py-0.5" aria-label={t('structure.actor.label')} title={t('structure.actor.hint')} value={actor} onChange={(event) => setActor(event.target.value)}>
                    <option value="">{t('structure.actor.all')}</option>
                    {actorsOf(dump).map((id) => <option key={id} value={id}>{t(`structure.actor.${id}`)}</option>)}
                </select>
                <TemplateMenu dump={dump} analysis={analysis} />
                <button data-tour="copy" className="button flex items-center gap-1.5" title={t('structure.copy')} aria-label={t('structure.copy')} onClick={() => navigator.clipboard.writeText(codeText(lines)).then(() => showInfo('structure.copied'))}><Icon name="copy" className="h-4 w-4" /></button>
            </div>
            <div className="flex min-h-0 flex-1">
                <Panel id="structure-bytes" edge="right" min={200} reserve={240} data-tour="listing" className={`min-h-0 max-w-[66%] min-w-0 shrink-0 max-phone:w-full max-phone:max-w-none ${phone && side !== 'bytes' ? 'hidden!' : ''}`}>
                    <Strip kinds={map.kinds} dump={dump} onShow={(start) => { const field = fieldAt(start); if (field) show(select(field)); }} />
                    <div ref={listing} className="min-w-0 flex-1 overflow-auto px-3 py-2 select-none max-phone:px-2 max-phone:[--around:2.25rem]" role="group" aria-label={t('structure.bytes')} onPointerDown={press} onPointerOver={drag} onClick={(event) => event.nativeEvent.pointerType === 'touch' && press(event)}>
                        <Listing dump={dump} fields={fields} selection={selection} linked={linked} locked={locked} />
                    </div>
                </Panel>
                <div ref={code} data-tour="code" className={`code min-h-0 min-w-0 flex-1 overflow-auto border-l border-line py-2 max-phone:border-0 ${phone && side !== 'code' ? 'hidden!' : ''}`} role="group" aria-label={t('structure.code')} onPointerOver={hoverFn} onPointerOut={(event) => event.pointerType === 'mouse' && event.target.closest?.('[data-call]') && leaveFn()} onScroll={() => fn && setFn(null)} onClick={(event) => { const called = event.target.closest?.('[data-call]'); if (called) { if (fn?.key === called.dataset.call && fn.pinned) setFn(null); else if (fn?.key === called.dataset.call) pinFn(); else openFn(called, true); return; } const id = event.target.dataset?.field ?? event.target.closest('[data-fields]')?.dataset.fields.split(' ')[0]; if (id) showField(id, 'code'); }} onDoubleClick={() => { setTab('field'); requestAnimationFrame(() => document.querySelector('[data-input="value"]')?.select()); }}>
                    <Code lines={lines} current={current?.id} linked={linked} locked={locked} fields={byId} />
                    {fn && <FunctionCard key={fn.key} dump={dump} call={fn.call} anchor={fn.anchor} onClose={() => setFn(null)} onEnter={keepFn} onLeave={leaveFn} onPin={pinFn} />}
                </div>
            </div>
            <Panel id="structure-tools" edge="top" min={80} reserve={120} data-tour="tools" inner="flex-col" className={`max-h-[45%] low:max-h-[35%] shrink-0 ${phone && tab === 'field' && !selection ? '' : 'h-60'} border-t border-line ${phone && guide.length ? 'hidden!' : ''}`}>
                <div className="flex shrink-0 items-center gap-1 border-b border-line px-3 py-1 max-phone:px-1 [&::-webkit-scrollbar]:hidden" role="tablist">
                    {TABS.map(([id, icon]) => <button key={id} role="tab" aria-selected={tab === id} className={`button flex shrink-0 items-center gap-1.5 py-0.5! max-phone:min-w-0 max-phone:flex-1 max-phone:flex-col max-phone:gap-0 max-phone:px-0! max-phone:text-xs ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}><Icon name={icon} className="h-4 w-4" />{t(`structure.tab.${id}`)}</button>)}
                </div>
                <div className="min-h-0 flex-1 overflow-auto px-4 py-2">
                    {tab === 'field' && <FieldEditor key={selection ? `${selection.start}-${selection.end}-${selection.field}-${current?.source}` : 'none'} dump={dump} selection={selection} current={current} analysis={analysis} onShow={showField} onSelect={show} />}
                    {tab === 'search' && <SearchTool dump={dump} onSelect={show} />}
                    {tab === 'hypothesis' && <HypothesisTool dump={dump} analysis={analysis} onSelect={show} />}
                    {tab === 'checksum' && <ChecksumTool dump={dump} selection={selection} analysis={analysis} fieldAt={fieldAt} onSelect={show} />}
                    {tab === 'map' && <CardMap dump={dump} map={map} onSelect={show} />}
                </div>
            </Panel>
        </div>
    );
}

/** The whole card at a glance, one line per block. */
const Strip = memo(function Strip({ kinds, dump, onShow }) {
    const { t } = useApp();
    const size = unitSize(dump);
    return (
        <div data-tour="strip" className="flex w-4 shrink-0 flex-col border-r border-line p-0.5" onClick={(event) => event.target.dataset.unit && onShow(Number(event.target.dataset.unit) * size)}>
            {kinds.map((kind, unit) => <span key={unit} className="map-cell min-h-0 flex-1" data-unit={unit} data-map={kind} title={`${unitNumber(dump, unit)}: ${t(`structure.map.${kind}`)}`} />)}
        </div>
    );
});

function Listing({ dump, fields, selection, linked, locked }) {
    const { t } = useApp();
    const size = unitSize(dump);
    // For each row, its fields, cut at the edges of the row. Bit fields share bytes: the first one stands for all.
    const rows = useMemo(() => {
        const out = Array.from({ length: dump.bytes.length / size }, () => []);
        let end = 0;
        for (const field of fields) {
            for (let at = Math.max(field.start, end); at < field.end;) {
                const unit = Math.floor(at / size);
                const to = Math.min(field.end, (unit + 1) * size);
                out[unit].push({ field, start: at, end: to });
                at = to;
            }
            end = Math.max(end, field.end);
        }
        // Bytes that were not read belong to no field.
        out.forEach((parts, unit) => {
            for (let at = unit * size, i = 0; at < (unit + 1) * size; i++) {
                const next = parts[i];
                const stop = next?.start ?? (unit + 1) * size;
                if (stop > at) parts.splice(i, 0, { field: null, start: at, end: stop });
                at = parts[i].end;
            }
        });
        return out;
    }, [dump, fields, size]);
    return getSections(dump).map(({ sector, first, count }) => (
        <section key={first} className="mb-2">
            <h2 className="text-sm text-muted">{sector === null ? t(`${dump.card.unit}s`) : `${t('sector')} ${sector}`}</h2>
            {rows.slice(first, first + count).map((parts, i) => {
                const [from, to] = [(first + i) * size, (first + i + 1) * size];
                const isTouched = selection && selection.start < to && selection.end > from;
                return <Row key={first + i} dump={dump} unit={first + i} parts={parts} from={isTouched ? selection.start : -1} to={isTouched ? selection.end : -1} linked={parts.filter(({ field }) => field && linked.has(field.id)).map(({ field }) => field.id).join(' ')} locked={parts.filter(({ field }) => field && locked.has(field.id)).map(({ field }) => field.id).join(' ')} />;
            })}
        </section>
    ));
}

/** Memoized with plain props, so a new selection only redraws the rows it touches. */
const Row = memo(function Row({ dump, unit, parts, from, to, linked, locked }) {
    const size = unitSize(dump);
    const links = linked.split(' ');
    const locks = locked.split(' ');
    return (
        <div className={`row gap-3! ${size === 16 ? 'row-16' : ''}`}>
            <RowNumber value={unit} number={unitNumber(dump, unit)} size={size} />
            <span className="flex">
                {parts.map(({ field, start, end }) => (
                    <span key={start} className={`field ${field && links.includes(field.id) ? 'linked' : ''} ${field && locks.includes(field.id) ? 'dimmed' : ''}`} data-kind={field ? field.role ?? 'user' : undefined} data-trust={field?.trust} data-source={field?.source} title={field?.name}>
                        <HexBytes dump={dump} start={start} end={end} byteProps={(index) => (index >= from && index < to ? { className: 'selected' } : undefined)} />
                    </span>
                ))}
            </span>
            <span className="hidden @5xl:inline"><AsciiBytes dump={dump} start={unit * size} end={(unit + 1) * size} /></span>
        </div>
    );
});

function Code({ lines, current, linked, locked, fields }) {
    return lines.map(({ indent, tokens, fields: ids }, i) => (
        <CodeLine key={i} line={i} number={i + 1} indent={indent} tokens={tokens} ids={ids} current={ids.includes(current) || tokens.some(({ field }) => field === current && field) ? current : null} linked={ids.filter((id) => linked.has(id)).join(' ')} dimmed={ids.length > 0 && ids.every((id) => locked.has(id))} fields={fields} />
    ));
}

const CodeLine = memo(function CodeLine({ line, number, indent, tokens, ids, current, linked, dimmed, fields }) {
    const links = linked.split(' ');
    return (
        <div className={`flex whitespace-pre ${current && ids.includes(current) ? 'code-current' : ''} ${dimmed ? 'dimmed' : ''}`} data-fields={ids.length ? ids.join(' ') : undefined}>
            <span className="mr-3 w-9 shrink-0 text-right text-muted opacity-60 select-none">{number}</span>
            <span>{'    '.repeat(indent)}{tokens.map(({ text, kind, field, call }, i) => {
                const guess = field && kind === 'name' && fields.get(field)?.trust === 'guess';
                return <span key={i} data-token={kind} data-field={field} data-call={call ? `${line}:${i}` : undefined} className={field && field === current ? 'token-current' : field && links.includes(field) ? 'token-linked' : guess ? 'token-guess' : undefined}>{text}</span>;
            })}</span>
        </div>
    );
});
