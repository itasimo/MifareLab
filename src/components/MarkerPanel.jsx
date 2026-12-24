import { useState } from 'react';
import { hexRange } from '../core/bytes';
import { useApp } from '../state/useApp';
import Icon from './Icon';

const offset = (value) => `0x${value.toString(16).toUpperCase().padStart(3, '0')}`;

/** Lists the markers of the card and names the current selection. */
export default function MarkerPanel({ dump, range, markers, onAdd, onRemove, onSelect }) {
    const { t } = useApp();
    const [label, setLabel] = useState('');
    const describe = ({ start, end }) => t('marker.offset', { start: offset(start), end: offset(end - 1) });
    const submit = (event) => {
        event.preventDefault();
        if (!label.trim()) return;
        onAdd(label.trim());
        setLabel('');
    };
    return (
        <aside className="flex w-64 shrink-0 flex-col gap-3 overflow-auto border-l border-line p-4">
            <h2 className="flex items-center gap-2 text-xl font-bold"><Icon name="bookmark" className="h-5 w-5 text-accent" />{t('marker.title')}</h2>
            {range ? (
                <form className="flex flex-col gap-2" onSubmit={submit}>
                    <span className="text-muted">{describe(range)}</span>
                    <span className="max-h-24 overflow-auto break-words">{hexRange(dump, range.start, range.end)}</span>
                    <input className="rounded-md border border-line bg-surface px-2 py-1" value={label} maxLength={60} placeholder={t('marker.name')} aria-label={t('marker.name')} onChange={(event) => setLabel(event.target.value)} />
                    <button className="button active flex items-center justify-center gap-2" disabled={!label.trim()}><Icon name="save" className="h-4 w-4" />{t('marker.save')}</button>
                </form>
            ) : <p className="text-muted">{t('marker.hint')}</p>}
            <ul className="flex flex-col gap-1">
                {markers.map((marker) => (
                    <li key={marker.id} className="flex items-center">
                        <button className="button min-w-0 flex-1 text-left" onClick={() => onSelect(marker)}>
                            <span className="block truncate">{marker.label}</span>
                            <span className="block text-sm text-muted">{describe(marker)}</span>
                        </button>
                        <button className="button" aria-label={`${t('marker.remove')}: ${marker.label}`} onClick={() => onRemove(marker.id)}><Icon name="trash" className="h-4 w-4" /></button>
                    </li>
                ))}
            </ul>
        </aside>
    );
}
