import { useMemo, useState } from 'react';
import { findSimilar } from '@mifarelab/core/similar';
import { useApp } from '../../state/useApp';

/**
 * After the user defines a field: the places that are probably the same thing, found by the layout of the card and
 * not by their values. None is defined until the user picks it.
 */
export default function SimilarPlaces({ dump, field, saved, fields, onApply, onSelect }) {
    const { t, attempt, showInfo } = useApp();
    const places = useMemo(() => findSimilar(dump, fields, field), [dump, fields, field]);
    const [chosen, setChosen] = useState(() => new Set());
    if (!places.length) return null;
    const toggle = (start) => setChosen((old) => {
        const next = new Set(old);
        if (!next.delete(start)) next.add(start);
        return next;
    });
    const isAll = chosen.size === places.length;
    const apply = () => attempt(() => {
        const picked = places.filter(({ start }) => chosen.has(start));
        onApply(picked.map(({ start, end, name }) => ({ ...saved, start, end, name })));
        setChosen(new Set());
        showInfo('similar.done', { count: picked.length });
    });
    return (
        <section className="mb-3 rounded-lg border border-line p-2" aria-label={t('similar.title', { count: places.length })}>
            <p className="font-bold">{t('similar.title', { count: places.length })}</p>
            <p className="mb-1.5 text-sm text-muted">{t('similar.hint')}</p>
            <ul className="mb-1.5 max-h-36 overflow-auto">
                {places.map(({ start, end, number, reason, text }) => (
                    <li key={start} className="flex items-center gap-2">
                        <input type="checkbox" aria-label={t(`finder.${dump.card.unit}`, { unit: number })} checked={chosen.has(start)} onChange={() => toggle(start)} />
                        <button type="button" className="button min-w-0 py-0! text-left" onClick={() => onSelect({ start, end })}>{t(`finder.${dump.card.unit}`, { unit: number })}</button>
                        <span className="min-w-0 flex-1 truncate font-bold" title={text ?? ''}>{text ?? '--'}</span>
                        <span className="text-sm text-muted">{t(`similar.${reason}`)}</span>
                    </li>
                ))}
            </ul>
            <span className="flex flex-wrap gap-2">
                <button type="button" className="button" onClick={() => setChosen(isAll ? new Set() : new Set(places.map(({ start }) => start)))}>{t(isAll ? 'similar.none' : 'similar.all')}</button>
                <button type="button" className="button active" disabled={!chosen.size} onClick={apply}>{t('similar.apply', { count: chosen.size })}</button>
            </span>
        </section>
    );
}
