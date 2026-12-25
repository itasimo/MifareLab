import { memo, useEffect, useMemo, useState } from 'react';
import { AsciiBytes, HexBytes } from '../components/Bytes';
import FieldPopup, { AccessTable, BlockRules, Details } from '../components/FieldPopup';
import { RowInfo } from '../components/InfoButton';
import MarkerPanel from '../components/MarkerPanel';
import Sections from '../components/Sections';
import { describeField, fieldLabel } from '@mifarelab/core/details';
import { arrangeMarkers, markersAt } from '@mifarelab/core/markers';
import { getAccess, getCardKey, getFields, unitNumber, unitSize } from '@mifarelab/core/dump';
import { topicOfUnit, typeOfUnit, unitOfInfo } from '../guide';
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
    const [selection, setSelection] = useStage('marking', null); // {anchor, head}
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
    /** With a finger, the first byte starts the selection, another one ends it, and one inside clears it. */
    const tap = (event) => {
        const unit = unitOfInfo(event);
        if (unit !== null) showGuide({ unit });
        else if (event.nativeEvent.pointerType === 'touch') {
            const index = byteAt(event);
            const isSingle = selection && selection.anchor === selection.head;
            if (index === null || (range && index >= range.start && index < range.end)) setSelection(null);
            else setSelection({ anchor: isSingle ? selection.anchor : index, head: index });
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

    return (
        <div className="flex h-full max-phone:flex-col">
            <div data-tour="fields" className="min-h-0 flex-1 overflow-auto px-4 py-5 select-none max-phone:px-3" onPointerDown={start} onPointerOver={extend} onClick={tap}>
                <Sections dump={dump}>
                    {(section) => <Section dump={dump} {...section} range={range} markers={markers} explained={guide.at(-1)?.unit ?? -1} />}
                </Sections>
            </div>
            {!guide.length && (!phone || range || markers.length > 0) && <MarkerPanel
                dump={dump}
                range={range}
                markers={markers}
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

function Section({ dump, sector, first, count, range, markers, explained }) {
    const { t } = useApp();
    const [pointed, setPointed] = useState(null); // {kind, unit, byte, anchor}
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
    const point = ({ target }) => {
        const field = target.closest('.field');
        const byte = Number(target.dataset.byte);
        setPointed(field && target.dataset.byte ? { kind: field.dataset.kind, unit: Math.floor(byte / size), byte, anchor: field.getBoundingClientRect() } : null);
    };
    const marked = pointed ? markersAt(markers, pointed.byte) : [];
    const keys = pointed && KEYS_BY_FIELD[pointed.kind];
    const lines = pointed ? describeField(dump, pointed.unit, pointed.kind) : [];
    const showTable = keys && access?.valid;
    const topic = pointed && topicOfUnit(dump, pointed.unit);
    const isData = topic === 'dataBlock' || topic === 'valueBlock' || topic === 'userPage';
    const type = isData && typeOfUnit(dump, pointed.unit);
    return (
        <div className="flex flex-col gap-1" onPointerLeave={(event) => event.pointerType !== 'touch' && setPointed(null)} onPointerOver={point}>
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
                        explained={unit === explained}
                        infoLabel={t('guide.open')}
                    />
                );
            })}
            {access && !access.valid && <p className="text-danger">{t('access.invalid')}</p>}
            {pointed && (
                <FieldPopup anchor={pointed.anchor}>
                    {isData && <p className="font-bold">{t(`topic.${topic}.title`)}{topic !== 'valueBlock' && type.key !== 'type.data' && `: ${t(type.key)}`}</p>}
                    {pointed.kind !== 'data' && <p className="text-muted">{t(`field.${fieldLabel(dump, pointed.kind)}`)}</p>}
                    {pointed.kind === 'data' && <p className="max-w-96">{t(`${type.key}Hint`)}</p>}
                    <Details lines={lines} />
                    {showTable && <div className="mt-2"><AccessTable groups={access.groups} first={first} count={count} keys={keys} /></div>}
                    {isData && access?.valid && <BlockRules groups={access.groups} group={Math.floor((pointed.unit - first) / ((count - 1) / 3))} />}
                    {marked.length > 0 && <MarkerList markers={marked} />}
                </FieldPopup>
            )}
        </div>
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
const Row = memo(function Row({ dump, unit, selectedFrom, selectedTo, markers, explained, infoLabel }) {
    const size = unitSize(dump);
    const base = unit * size;
    const inRow = markers.filter(({ start, end }) => start < base + size && end > base);
    const lanes = Math.max(0, ...inRow.map(({ lane }) => lane + 1));
    const byteProps = (index) => {
        const marked = markersAt(inRow, index);
        const selected = index >= selectedFrom && index < selectedTo;
        return { className: `${selected ? 'selected' : ''} ${marked.length ? 'marked' : ''}`, ...(marked.length && { style: markerLines(marked, index) }) };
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
            <RowType dump={dump} unit={unit} />
        </div>
    );
});

/** What the block holds. */
function RowType({ dump, unit }) {
    const { t } = useApp();
    const { key, vars } = typeOfUnit(dump, unit);
    return <span className={`whitespace-nowrap max-phone:-mt-2 max-phone:w-full max-phone:pl-8 max-phone:text-sm ${['type.empty', 'type.unread'].includes(key) ? 'text-muted' : 'text-accent'}`} data-type={key}>{t(key, vars)}</span>;
}
