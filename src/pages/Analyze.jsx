import { memo, useCallback, useEffect, useState } from 'react';
import { AsciiBytes, HexBytes, RowNumber } from '../components/Bytes';
import FieldPopup, { AccessTable, Details } from '../components/FieldPopup';
import { RowInfo } from '../components/InfoButton';
import MarkerPanel from '../components/MarkerPanel';
import Sections from '../components/Sections';
import { describeField, fieldLabel } from '../core/details';
import { getAccess, getCardKey, getFields, unitSize } from '../core/dump';
import { unitOfInfo } from '../guide';
import { useApp } from '../state/useApp';
import { useMarkers } from '../state/useMarkers';

/** Keys whose permissions are shown while pointing at a trailer field. */
const KEYS_BY_FIELD = { keyA: 'A', keyB: 'B', access: 'AB' };

/** Colored fields, access permissions, decoded values and markers. */
export default function Analyze({ dump }) {
    const { guide, showGuide } = useApp();
    const { markers, addMarker, removeMarker } = useMarkers(getCardKey(dump));
    const [selection, setSelection] = useState(null); // {anchor, head}
    const [dragging, setDragging] = useState(false);

    useEffect(() => {
        const stop = () => setDragging(false);
        window.addEventListener('pointerup', stop);
        return () => window.removeEventListener('pointerup', stop);
    }, []);

    const byteAt = (event) => {
        const index = event.target.dataset?.byte;
        return index === undefined ? null : Number(index);
    };
    const start = (event) => {
        const index = byteAt(event);
        if (index === null || event.button !== 0) return;
        setDragging(true);
        setSelection((current) => ({ anchor: event.shiftKey && current ? current.anchor : index, head: index }));
    };
    const extend = (event) => {
        const index = byteAt(event);
        if (dragging && index !== null) setSelection((current) => ({ ...current, head: index }));
    };
    const range = selection && {
        start: Math.min(selection.anchor, selection.head),
        end: Math.max(selection.anchor, selection.head) + 1,
    };

    return (
        <div className="flex h-full">
            <div className="flex-1 overflow-auto p-5 select-none" onPointerDown={start} onPointerOver={extend} onClick={(event) => { const unit = unitOfInfo(event); if (unit !== null) showGuide({ unit }); }}>
                <Sections dump={dump}>
                    {(section) => <Section dump={dump} {...section} range={range} markers={markers} explained={guide.at(-1)?.unit ?? -1} />}
                </Sections>
            </div>
            {!guide.length && <MarkerPanel
                dump={dump}
                range={range}
                markers={markers}
                onAdd={(label) => { addMarker({ ...range, label }); setSelection(null); }}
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
    const [pointed, setPointed] = useState(null); // {kind, unit, anchor}
    const access = sector === null ? null : getAccess(dump, sector);
    const point = useCallback((kind, unit, element) => setPointed({ kind, unit, anchor: element.getBoundingClientRect() }), []);
    const size = unitSize(dump);
    const keys = pointed && KEYS_BY_FIELD[pointed.kind];
    const lines = pointed ? describeField(dump, pointed.unit, pointed.kind) : [];
    const showTable = keys && access?.valid;
    return (
        <div className="flex flex-col gap-1" onPointerLeave={() => setPointed(null)} onPointerOver={(event) => unitOfInfo(event) !== null && setPointed(null)}>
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
                        onPoint={point}
                        explained={unit === explained}
                        infoLabel={t('guide.open')}
                    />
                );
            })}
            {access && !access.valid && <p className="text-danger">{t('access.invalid')}</p>}
            {pointed && pointed.kind !== 'data' && (
                <FieldPopup anchor={pointed.anchor}>
                    <p className="text-muted">{t(`field.${fieldLabel(dump, pointed.kind)}`)}</p>
                    <Details lines={lines} />
                    {showTable && <div className="mt-2"><AccessTable groups={access.groups} first={first} count={count} keys={keys} /></div>}
                </FieldPopup>
            )}
        </div>
    );
}

/** Memoized with plain props, so selecting bytes only redraws the affected rows. */
const Row = memo(function Row({ dump, unit, selectedFrom, selectedTo, markers, onPoint, explained, infoLabel }) {
    const size = unitSize(dump);
    const byteProps = (index) => {
        const marker = markers.find(({ start, end }) => index >= start && index < end);
        const selected = index >= selectedFrom && index < selectedTo;
        return { className: `${selected ? 'selected' : ''} ${marker ? 'marked' : ''}`, ...(marker && { title: marker.label }) };
    };
    return (
        <div className={`row ${explained ? 'explained' : ''}`}>
            <RowNumber value={unit} />
            {/* Sized for the row with the most gaps, so the ASCII column lines up. */}
            <span className="flex gap-1" style={{ minWidth: `calc(${size * 3}ch + ${size === 16 ? 24 : 8}px)` }}>
                {getFields(dump, unit).map(({ kind, start, end }) => (
                    <span
                        key={start}
                        className="field"
                        data-kind={kind}
                        onPointerEnter={(event) => onPoint(kind, unit, event.currentTarget)}
                    >
                        <HexBytes dump={dump} start={start} end={end} byteProps={byteProps} />
                    </span>
                ))}
            </span>
            <AsciiBytes dump={dump} start={unit * size} end={(unit + 1) * size} />
            <RowInfo unit={unit} label={infoLabel} />
        </div>
    );
});
