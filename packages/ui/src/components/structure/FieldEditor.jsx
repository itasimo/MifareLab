import { useMemo, useState } from 'react';
import { hexRange } from '@mifarelab/core/bytes';
import { TYPES, fits, interpret, readField } from '@mifarelab/core/decoders';
import { DumpError } from '@mifarelab/core/bytes';
import { unitNumber, unitSize } from '@mifarelab/core/dump';
import { overlap, referrersOf, toIdentifier } from '@mifarelab/core/structure';
import { editableText, encodeField, writeField } from '@mifarelab/core/write';
import { useApp } from '../../state/useApp';
import SimilarPlaces from './SimilarPlaces';

const GROUPS = ['number', 'date', 'text', 'raw'];
const INPUT = 'min-w-0 rounded-md border border-line bg-surface px-2 py-0.5';

/** Names and types the selection, and shows everything it could mean. */
export default function FieldEditor({ dump, selection, current, analysis, onShow, onSelect }) {
    const { t, attempt, editDump, showInfo, settings } = useApp();
    const { program: { fields }, user, setField, defineFields, resetFields } = analysis;
    const [draft, setDraft] = useState(() => ({
        name: current?.name ?? '', type: current?.type ?? 'hex', bits: current?.bits ?? null, lsb: Boolean(current?.lsb),
        scale: current?.scale ?? '', unit: current?.unit ?? '', comment: current?.comment ?? '',
    }));
    const [typed, setTyped] = useState(null); // New value, while it is being written
    const readings = useMemo(() => (selection ? interpret(dump, selection.start, selection.end) : []), [dump, selection]);
    if (!selection) return <p className="max-w-3xl text-muted">{t('structure.hint')}</p>;

    const size = unitSize(dump);
    const { start, end } = selection;
    const change = (part) => setDraft((old) => ({ ...old, ...part }));
    const bits = draft.bits && { bits: draft.bits.map(Number), lsb: draft.lsb };
    // Bit fields take only the bytes their bits are in.
    const range = bits ? { start: start + Math.floor(bits.bits[0] / 8), end: Math.min(end, start + Math.ceil((bits.bits[0] + bits.bits[1]) / 8)) } : { start, end };
    if (bits) bits.bits = [bits.bits[0] % 8, bits.bits[1]];
    const field = { ...range, name: draft.name, type: draft.type, ...bits, ...(Number(draft.scale) > 1 && { scale: Number(draft.scale) }), unit: draft.unit, comment: draft.comment, values: current?.values };
    const isValid = Boolean(toIdentifier(draft.name)) && range.end > range.start && (!bits || (bits.bits[1] >= 1 && bits.bits[1] <= 32 && bits.bits[0] >= 0)) && (bits ? Boolean(TYPES[draft.type].from || TYPES[draft.type].group === 'number') : fits(draft.type, end - start));
    const preview = isValid ? readField(dump, field)?.text : null;
    const isMine = user.some((other) => overlap(other, { start, end }));
    const uses = [
        ...(current?.refs ?? []).map((ref) => ({ kind: ref.kind, target: fields.find((other) => other.start <= ref.start && other.end > ref.start) })),
        ...referrersOf(fields, selection).filter((other) => other !== current).map((other) => ({ kind: `${other.refs.find((ref) => ref.start < end && ref.end > start).kind}By`, target: other })),
    ].filter(({ target }) => target);

    // The value goes into the field as it is now, not into the changes still being made to it.
    const written = current ? editableText(dump, current) : '';
    const value = typed ?? written;
    const canWrite = Boolean(current) && value !== written && encodeField(dump, current, value) !== null;
    const write = () => attempt(() => {
        if (value === written) return;
        if (!canWrite) throw new DumpError('invalidValue', value.slice(0, 40));
        const { dump: next, copies, checksums } = writeField(dump, current, value, analysis.program, { follow: settings.follow });
        editDump(next, { kind: 'value', vars: { name: current.name, value } });
        setTyped(null);
        document.activeElement?.blur(); // So Ctrl+Z takes back the edit, not the typing
        if (copies.length || checksums.length) showInfo('structure.followed', { copies: copies.length, checksums: checksums.map(({ name }) => name).join(', ') || '–' });
    });
    const save = (event) => {
        event.preventDefault();
        if (isValid) attempt(() => { setField(field); onSelect({ start: field.start, end: field.end, field: bits ? `${field.start}.${bits.bits[0]}` : `${field.start}` }); });
    };
    return (
        <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
            <form className="grid w-80 max-phone:w-full grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5" onSubmit={save}>
                <p className="col-span-2 truncate" title={hexRange(dump, start, end)}>
                    <span className="text-muted">{t(`finder.${dump.card.unit}`, { unit: unitNumber(dump, Math.floor(start / size)) })} +{start % size}, {end - start} byte </span>{hexRange(dump, start, Math.min(end, start + 12))}
                </p>
                {current && <label className="contents"><span className="text-muted">{t('structure.value')}</span>
                    <span className="flex min-w-0 gap-1.5"><input data-input="value" className={`${INPUT} flex-1 ${typed !== null && value !== written && !canWrite ? 'border-danger!' : ''}`} title={t('structure.valueHint')} spellCheck={false} value={value} onChange={(event) => setTyped(event.target.value)} onKeyDown={(event) => {
                        if (event.key === 'Enter') { event.preventDefault(); write(); }
                        if (event.key === 'Escape') { event.stopPropagation(); setTyped(null); }
                    }} /><button type="button" className="button active" disabled={!canWrite} onClick={write}>{t('structure.write')}</button></span>
                </label>}
                <label className="contents"><span className="text-muted">{t('structure.name')}</span><input data-input="name" className={INPUT} value={draft.name} maxLength={40} onChange={(event) => change({ name: event.target.value })} /></label>
                <label className="contents"><span className="text-muted">{t('structure.type')}</span>
                    <select data-input="type" className={INPUT} value={draft.type} onChange={(event) => change({ type: event.target.value })}>
                        {GROUPS.map((group) => <optgroup key={group} label={t(`structure.group.${group}`)}>{Object.entries(TYPES).filter(([id, type]) => type.group === group && (draft.bits ? type.from || type.group === 'number' : fits(id, end - start) || id === draft.type)).map(([id]) => <option key={id} value={id}>{t(`structure.types.${id}`)}</option>)}</optgroup>)}
                    </select>
                </label>
                <span className="col-span-2 flex items-center gap-2">
                    <button className="button active" disabled={!isValid}>{t('structure.save')}</button>
                    <button type="button" className="button" disabled={!isMine} title={t('structure.resetHint')} onClick={() => attempt(() => { resetFields(selection); onSelect({ start, end }); })}>{t('structure.reset')}</button>
                    <output className="min-w-0 truncate font-bold" title={preview ?? ''}>{preview}</output>
                </span>
                <span className="text-muted">{t('structure.bits')}</span>
                <span className="flex items-center gap-1.5">
                    <input type="checkbox" aria-label={t('structure.bits')} checked={Boolean(draft.bits)} onChange={(event) => change({ bits: event.target.checked ? [0, Math.min(32, (end - start) * 8)] : null })} />
                    {draft.bits && <>
                        <input type="number" className={`${INPUT} w-14`} min={0} max={(end - start) * 8 - 1} aria-label={t('structure.bitFrom')} title={t('structure.bitFrom')} value={draft.bits[0]} onChange={(event) => change({ bits: [event.target.value, draft.bits[1]] })} />
                        <span>+</span>
                        <input type="number" className={`${INPUT} w-14`} min={1} max={32} aria-label={t('structure.bitCount')} title={t('structure.bitCount')} value={draft.bits[1]} onChange={(event) => change({ bits: [draft.bits[0], event.target.value] })} />
                        <label className="flex items-center gap-1" title={t('structure.lsbHint')}><input type="checkbox" checked={draft.lsb} onChange={(event) => change({ lsb: event.target.checked })} />LSB</label>
                    </>}
                </span>
                {TYPES[draft.type].group === 'number' && <>
                    <span className="text-muted">{t('structure.scale')}</span>
                    <span className="flex gap-1.5"><input type="number" min={1} step="any" className={`${INPUT} w-20`} aria-label={t('structure.scale')} title={t('structure.scaleHint')} placeholder="1" value={draft.scale} onChange={(event) => change({ scale: event.target.value })} /><input className={`${INPUT} w-16`} maxLength={8} placeholder="€" aria-label={t('structure.unit')} title={t('structure.unit')} value={draft.unit} onChange={(event) => change({ unit: event.target.value })} /></span>
                </>}
                <label className="contents"><span className="text-muted">{t('structure.comment')}</span><input className={INPUT} maxLength={200} value={draft.comment} onChange={(event) => change({ comment: event.target.value })} /></label>
            </form>
            <div className="min-w-60 flex-1">
                {current?.source === 'user' && <SimilarPlaces dump={dump} field={current} saved={user.find((other) => other.start === current.start && other.end === current.end)} fields={fields} onApply={defineFields} onSelect={onSelect} />}
                {uses.length > 0 && <p className="mb-1.5 flex flex-wrap gap-1.5">{uses.slice(0, 12).map(({ kind, target }, i) => <button key={`${kind}${target.id}${i}`} className="chip" onClick={() => onShow(target.id)}><span className="text-muted">{t(`structure.ref.${kind}`)}</span> {target.name}</button>)}</p>}
                <ul data-tour="readings" className="grid grid-cols-[repeat(auto-fill,minmax(13.5rem,1fr))] gap-x-3" aria-label={t('structure.readings')}>
                    {readings.map(({ type, start: from, end: to, text }) => (
                        <li key={type} className="min-w-0"><button type="button" className={`reading ${type === draft.type && to === end ? 'active' : ''}`} title={text} onClick={() => { if (to !== end) onSelect({ start: from, end: to }); else change({ type, bits: null }); }}><span className="w-24 shrink-0 truncate text-left text-muted">{t(`structure.types.${type}`)}</span><span className="truncate">{text || '–'}</span></button></li>
                    ))}
                </ul>
            </div>
        </div>
    );
}
