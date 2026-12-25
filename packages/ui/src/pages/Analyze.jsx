import { memo, useEffect, useMemo, useState } from 'react';
import { AsciiBytes, HexBytes } from '../components/Bytes';
import FieldPopup, { AccessTable, BlockRules, Details } from '../components/FieldPopup';
import { RowInfo } from '../components/InfoButton';
import MarkerPanel from '../components/MarkerPanel';
import Sections from '../components/Sections';
import { describeField, fieldLabel } from '@mifarelab/core/details';
import { arrangeMarkers, markersAt } from '@mifarelab/core/markers';
import { explainPart, locateParts } from '@mifarelab/core/parts';
import { findTexts, textAt } from '@mifarelab/core/text';
import { getAccess, getCardKey, getFields, getSections, unitNumber, unitSize } from '@mifarelab/core/dump';
import { placeOfUnit, topicOfUnit, typeOfUnit, unitOfInfo } from '../guide';
import { useApp } from '../state/useApp';
import { useMarkers } from '../state/useMarkers';
import { usePhone } from '../state/usePhone';
import { useStage } from '../state/useStage';

/** Keys whose permissions are shown while pointing at a trailer field. */
const KEYS_BY_FIELD = { keyA: 'A', keyB: 'B', access: 'AB' };

/** Height of a marker line with the space around it, in pixels. */
const LANE = 4;

/** Colored fields, access permissions, decoded values and markers. */
export default function Analyze({ dump }) {
    const { guide, showGuide } = useApp();
    const { markers: saved, addMarker, updateMarker, removeMarker } = useMarkers(getCardKey(dump));
    const markers = useMemo(() => arrangeMarkers(saved), [saved]);
    const parts = useMemo(() => locateParts(dump), [dump]);
    const texts = useMemo(() => findTexts(dump, parts), [dump, parts]);
    // {anchor, head}, and with a finger also touch: true, and naming: true while the marker gets its name
    const [selection, setSelection] = useStage('marking', null);
    const phone = usePhone();
    const [dragFrom, setDragFrom] = useState(null); // Byte where a drag started

    useEffect(() => {
        const stop = () => setDragFrom(null);
        const escape = (event) => event.key === 'Escape' && setSelection(null);
        window.addEventListener('pointerup', stop);
        window.addEventListener('keydown', escape);
        return () => {
            window.removeEventListener('pointerup', stop);
            window.removeEventListener('keydown', escape);
        };
    }, [setSelection]);

    const byteAt = (event) => {
        const index = event.target.dataset?.byte;
        return index === undefined ? null : Number(index);
    };
    const start = (event) => {
        const index = byteAt(event);
        if (event.button !== 0 || event.pointerType === 'touch') return; // A finger may be about to scroll: see tap
        if (index === null) {
            // An empty place clears the selection, but not a button or the scrollbar.
            const onScrollbar = event.target === event.currentTarget && (event.nativeEvent.offsetX >= event.target.clientWidth || event.nativeEvent.offsetY >= event.target.clientHeight);
            if (!onScrollbar && !event.target.closest('button')) setSelection(null);
            return;
        }
        const anchor = event.shiftKey && selection ? selection.anchor : index;
        const again = !event.shiftKey && selection?.anchor === index && selection.head === index;
        setDragFrom(anchor);
        setSelection(again ? null : { anchor, head: index });
    };
    /** A finger asks about a byte, and a second time puts it away. While a marker gets its name, it moves the end of the selection. */
    const tap = (event) => {
        const unit = unitOfInfo(event);
        if (unit !== null) showGuide({ unit });
        else if (event.nativeEvent.pointerType === 'touch') {
            const index = byteAt(event);
            if (index === null) setSelection(null);
            else if (guide.length) showGuide({ unit: Math.floor(index / unitSize(dump)) });
            else if (selection?.naming) setSelection({ ...selection, head: index });
            else setSelection(selection?.anchor === index && selection.head === index ? null : { anchor: index, head: index, touch: true });
        }
    };
    const extend = (event) => {
        const index = byteAt(event);
        if (dragFrom !== null && index !== null) setSelection({ anchor: dragFrom, head: index });
    };
    const range = selection && {
        start: Math.min(selection.anchor, selection.head),
        end: Math.max(selection.anchor, selection.head) + 1,
    };

    // The panel takes room when it opens: the byte that was touched stays in view.
    const touched = selection?.touch ? selection.head : null;
    useEffect(() => {
        if (touched !== null) document.querySelector(`[data-byte="${touched}"]`)?.scrollIntoView({ block: 'nearest' });
    }, [touched]);
    const text = range && textAt(texts, range.start, range.end);
    const [hovered, setHovered] = useState(null); // Text under the pointer
    const active = hovered ?? text;

    return (
        <div className="flex h-full max-phone:flex-col">
            <div data-tour="fields" className="min-h-0 flex-1 overflow-auto px-4 py-5 select-none max-phone:px-3" onPointerDown={start} onPointerOver={extend} onClick={tap}>
                <Sections dump={dump}>
                    {(section) => <Section dump={dump} {...section} range={range} markers={markers} texts={texts} parts={parts} active={active} onText={setHovered} explained={guide.at(-1)?.unit ?? -1} />}
                </Sections>
            </div>
            {!guide.length && (!phone || range || markers.length > 0) && <MarkerPanel
                dump={dump}
                range={range}
                markers={markers}
                text={text}
                info={selection?.touch && !selection.naming ? <ByteInfo dump={dump} byte={range.start} markers={markers} texts={texts} parts={parts} /> : null}
                onName={() => setSelection({ ...selection, naming: true })}
                onNameText={text && (() => setSelection({ anchor: text.start, head: text.end - 1, touch: true, naming: true }))}
                onClose={selection?.touch ? () => setSelection(null) : null}
                onAdd={(marker) => { addMarker({ ...range, ...marker }); setSelection(null); }}
                onUpdate={updateMarker}
                onRemove={removeMarker}
                onSelect={(marker) => {
                    setSelection({ anchor: marker.start, head: marker.end - 1 });
                    document.querySelector(`[data-byte="${marker.start}"]`)?.scrollIntoView({ block: 'center' });
                }}
            />}
        </div>
    );
}

function Section({ dump, sector, first, count, range, markers, texts, parts, active, onText, explained }) {
    const { t } = useApp();
    const [pointed, setPointed] = useState(null); // {byte, anchor}
    const access = sector === null ? null : getAccess(dump, sector);
    // The popup belongs to the place where the field was: scrolling moves the field away from it.
    const isPointing = pointed !== null;
    useEffect(() => {
        if (!isPointing) return undefined;
        const hide = () => setPointed(null);
        window.addEventListener('scroll', hide, true);
        return () => window.removeEventListener('scroll', hide, true);
    }, [isPointing]);
    const size = unitSize(dump);
    const point = ({ target, pointerType }) => {
        // For a finger the same information is in the panel, where it covers nothing.
        const field = pointerType !== 'touch' && target.closest('.field');
        onText(field && target.dataset.byte ? textAt(texts, Number(target.dataset.byte)) : null);
        setPointed(field && target.dataset.byte ? { byte: Number(target.dataset.byte), anchor: field.getBoundingClientRect() } : null);
    };
    return (
        <div className="flex flex-col gap-1" onPointerLeave={() => { setPointed(null); onText(null); }} onPointerOver={point}>
            {Array.from({ length: count }, (_, i) => {
                const unit = first + i;
                const from = unit * size;
                const overlaps = ({ start, end }) => start < from + size && end > from;
                return (
                    <Row
                        key={unit}
                        dump={dump}
                        unit={unit}
                        selectedFrom={range && overlaps(range) ? range.start : -1}
                        selectedTo={range && overlaps(range) ? range.end : -1}
                        markers={markers}
                        text={textAt(texts, from, from + size)}
                        texts={texts}
                        parts={parts}
                        active={active && textAt([active], from, from + size)}
                        explained={unit === explained}
                        infoLabel={t('guide.open')}
                    />
                );
            })}
            {access && !access.valid && <p className="text-danger">{t('access.invalid')}</p>}
            {pointed && <FieldPopup anchor={pointed.anchor}><ByteInfo dump={dump} byte={pointed.byte} markers={markers} texts={texts} parts={parts} /></FieldPopup>}
        </div>
    );
}

/** What is known about a byte: its field, its block, the text it belongs to, who may change it and its markers. */
function ByteInfo({ dump, byte, markers, texts, parts }) {
    const { t } = useApp();
    const phone = usePhone();
    const unit = Math.floor(byte / unitSize(dump));
    const { sector, first, count } = getSections(dump).find((section) => unit >= section.first && unit < section.first + section.count);
    const { kind } = getFields(dump, unit).find(({ start, end }) => byte >= start && byte < end);
    const access = sector === null ? null : getAccess(dump, sector);
    const marked = markersAt(markers, byte);
    const text = textAt(texts, byte);
    const topic = topicOfUnit(dump, unit);
    const type = typeOfUnit(dump, unit, text, parts);
    const part = textAt(parts, byte);
    const end = parts.find(({ role }) => role === 'terminator')?.ranges[0][0] ?? Infinity;
    const meaning = part && explainPart(dump, part, byte);
    const names = Object.entries(meaning?.names ?? {}).map(([id, key]) => [id, t(key) === key ? t('mad.cluster.creserved') : t(key)]);
    const isData = ['dataBlock', 'valueBlock', 'userPage', 'stBlock'].includes(topic);
    return (
        <>
            {isData && <p className="font-bold">{t(`topic.${topic}.title`)}{topic !== 'valueBlock' && type.key !== 'type.data' && `: ${t(type.key)}`}</p>}
            {kind !== 'data' && <p className="text-muted">{t(`field.${fieldLabel(dump, kind)}`)}</p>}
            {text && <p className="max-w-96 font-bold wrap-anywhere text-accent" data-text>{text.text}</p>}
            {part && <p className="max-w-96">{t(meaning.key, { ...meaning.vars, ...Object.fromEntries(names) })}</p>}
            {!part && byte > end && kind === 'data' && placeOfUnit(dump, unit)?.kind === 'ndef' && <p className="max-w-96">{t('ndef.part.after')}</p>}
            {kind === 'data' && !part && type.key !== 'type.ndef' && !(text && type.key === 'type.text') && <p className="max-w-96">{t(`${type.key}Hint`)}</p>}
            <Details lines={describeField(dump, unit, kind)} />
            {KEYS_BY_FIELD[kind] && access?.valid && <div className="mt-2 overflow-x-auto"><AccessTable groups={access.groups} first={first} count={count} keys={KEYS_BY_FIELD[kind]} compact={phone} /></div>}
            {isData && access?.valid && <BlockRules groups={access.groups} group={Math.floor((unit - first) / ((count - 1) / 3))} />}
            {marked.length > 0 && <MarkerList markers={marked} />}
        </>
    );
}

/** Markers on the pointed byte, from the smallest to the one that contains the others. */
function MarkerList({ markers }) {
    const { t } = useApp();
    return (
        <div className="mt-2 border-t border-line pt-2">
            <p className="text-sm text-muted">{t(markers.length > 1 ? 'marker.nested' : 'marker.here')}</p>
            <ul>{markers.map(({ id, label, color }) => <li key={id} className="flex max-w-96 items-center gap-2"><span className="h-3 w-3 shrink-0 rounded-full" style={{ background: color }} /><span className="truncate">{label}</span></li>)}</ul>
        </div>
    );
}

/** Lines under a byte, one per marker. The ends are trimmed, so markers side by side stay apart. */
function markerLines(markers, index) {
    const lines = markers.map(({ start, end, lane, color }) => {
        const [left, right] = [index === start ? 2 : 0, index === end - 1 ? 2 : 0];
        return { image: `linear-gradient(${color}, ${color})`, size: `calc(100% - ${left + right}px) 3px`, position: `left ${left}px bottom ${lane * LANE}px` };
    });
    const join = (key) => lines.map((line) => line[key]).join(', ');
    return { backgroundImage: join('image'), backgroundSize: join('size'), backgroundPosition: join('position'), backgroundRepeat: 'no-repeat' };
}

/** Memoized with plain props, so selecting bytes only redraws the affected rows. */
const Row = memo(function Row({ dump, unit, selectedFrom, selectedTo, markers, text, texts, parts, active, explained, infoLabel }) {
    const size = unitSize(dump);
    const base = unit * size;
    const inRow = markers.filter(({ start, end }) => start < base + size && end > base);
    const lanes = Math.max(0, ...inRow.map(({ lane }) => lane + 1));
    const byteProps = (index) => {
        const marked = markersAt(inRow, index);
        const selected = index >= selectedFrom && index < selectedTo;
        const inText = textAt(texts, index);
        const textClass = inText ? `text-byte ${inText === active ? 'active' : ''} ${index === inText.start ? 'first' : ''} ${index === inText.end - 1 ? 'last' : ''}` : '';
        const part = !inText && textAt(parts, index);
        const range = part && part.ranges.find(([start, end]) => index >= start && index < end);
        const partClass = range ? `part-byte ${index === range[0] ? 'first' : ''} ${index === range[1] - 1 ? 'last' : ''}` : '';
        return { className: `${selected ? 'selected' : ''} ${textClass} ${partClass} ${marked.length ? 'marked' : ''}`, 'data-part': part?.kind, ...(marked.length && { style: markerLines(marked, index) }) };
    };
    return (
        <div className={`row ${size === 16 ? 'row-16' : ''} max-phone:flex-wrap ${explained ? 'explained' : ''} ${lanes ? 'has-lanes' : ''}`} style={lanes ? { '--lanes': `${lanes * LANE}px` } : undefined}>
            <RowInfo unit={unit} number={unitNumber(dump, unit)} size={size} label={infoLabel} />
            <span className="flex">
                {getFields(dump, unit).map(({ kind, start, end }) => (
                    <span key={start} className="field" data-kind={kind}>
                        <HexBytes dump={dump} start={start} end={end} byteProps={byteProps} />
                    </span>
                ))}
            </span>
            <AsciiBytes dump={dump} start={unit * size} end={(unit + 1) * size} />
            <RowType dump={dump} unit={unit} text={text} parts={parts} />
        </div>
    );
});

/** What the block holds. A text is written in full where it starts, however many rows it takes. */
function RowType({ dump, unit, text, parts }) {
    const { t } = useApp();
    const { key, vars } = typeOfUnit(dump, unit, text, parts);
    const size = unitSize(dump);
    const note = parts.filter(({ ranges: [[start]] }) => Math.floor(start / size) === unit).map(({ kind, role }) => (role === 'terminator' ? 'ndef.part.endShort' : kind === 'uidCopy' ? 'part.uidShort' : null)).find(Boolean);
    if (text && Math.floor(text.start / size) === unit) return <span className="max-w-md truncate text-accent max-phone:-mt-2 max-phone:w-full max-phone:max-w-none max-phone:pl-8 max-phone:text-sm max-phone:wrap-anywhere max-phone:whitespace-normal" data-type={key} title={text.text}>{t(key)}: <b>{text.text}</b>{note && ` · ${t(note)}`}</span>;
    return <span className={`whitespace-nowrap max-phone:-mt-2 max-phone:w-full max-phone:pl-8 max-phone:text-sm ${['type.empty', 'type.unread'].includes(key) ? 'text-muted' : 'text-accent'}`} data-type={key}>{t(key, vars)}{note && ` · ${t(note)}`}</span>;
}
