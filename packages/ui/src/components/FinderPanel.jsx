import { useMemo, useState } from 'react';
import { unitNumber, unitSize } from '@mifarelab/core/dump';
import { findChanges, findNumbers } from '@mifarelab/core/finder';
import { useApp } from '../state/useApp';
import { Panel } from './Resizer';

const MAX_RESULTS = 40;

/** Reads "12,50" or "12.50" as 1250. @returns {number|null} */
const parseNumber = (text) => {
    const digits = text.replace(/[\s.,']/g, '');
    return /^-?\d{1,10}$/.test(digits) ? Number(digits) : null;
};

/** Explains the differences between the dumps, and finds numbers the user knows. */
export default function FinderPanel({ dumps }) {
    const { t, stage } = useApp();
    const [own, setTyped] = useState({}); // Text by dump key
    const typed = stage?.numbers ? Object.fromEntries(dumps.map(({ key }, i) => [key, stage.numbers[i]])) : own;
    const changes = useMemo(() => findChanges(dumps), [dumps]);
    const numbers = dumps.map(({ key }) => parseNumber(typed[key] ?? ''));
    const complete = !numbers.includes(null);
    const wanted = numbers.join();
    const found = useMemo(() => (complete ? findNumbers(dumps, wanted.split(',').map(Number)) : null), [complete, dumps, wanted]);
    return (
        <Panel as="aside" id="side" edge="left" min={240} reserve={320} className="side-panel shrink-0 border-l border-line w-80" inner="flex-col gap-3 overflow-auto p-4">
            <p className="text-muted">{t('finder.known')}</p>
            {dumps.map(({ key, name }) => (
                <label key={key} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate" title={name}>{name}</span>
                    <input className="w-28 rounded-md border border-line bg-surface px-2 py-1" inputMode="decimal" value={typed[key] ?? ''} onChange={(event) => setTyped({ ...typed, [key]: event.target.value })} />
                </label>
            ))}
            {found && (found.length ? <Results results={found} dump={dumps[0]} /> : <p>{t('finder.notFound')}</p>)}
            <hr className="border-line" />
            <p className="text-muted">{t(dumps.length > 1 ? 'finder.text' : 'finder.noChanges')}</p>
            {dumps.length > 1 && (changes.length ? <Results results={changes} dump={dumps[0]} /> : <p>{t('finder.nothing')}</p>)}
        </Panel>
    );
}

/**
 * Total change of a number, such as " (−150)". For a counter it is right even when only its low byte
 * changed and the bytes next to it belong to the same number.
 */
function change({ type, values }) {
    if (type !== 'value' && type !== 'counter') return '';
    const difference = values.at(-1) - values[0];
    return ` (${difference < 0 ? '−' : '+'}${Math.abs(difference)})`;
}

function Results({ results, dump }) {
    const { t } = useApp();
    const size = unitSize(dump);
    const place = ({ start, end }) => {
        const unit = Math.floor(start / size);
        const vars = { place: t(`finder.${dump.card.unit}`, { unit: unitNumber(dump, unit) }), start: start % size, end: (start % size) + end - start - 1 };
        return t(end - start === 1 ? 'finder.atOne' : 'finder.at', vars);
    };
    return (
        <ul className="flex flex-col">
            {results.slice(0, MAX_RESULTS).map((result) => (
                <li key={`${result.type}${result.start}-${result.end}`}>
                    <button className="button w-full text-left" onClick={() => document.querySelector(`[data-byte="${result.start}"]`)?.scrollIntoView({ block: 'center' })}>
                        <span className="block">{t(`finder.type.${result.type}`)}{result.name && ` (${result.name})`}</span>
                        {result.values && <span className="block font-bold break-words">{result.values.join(' → ')}{change(result)}</span>}
                        <span className="block text-sm text-muted">{place(result)}</span>
                    </button>
                </li>
            ))}
            {results.length > MAX_RESULTS && <li className="px-2 text-muted">{t('finder.more', { count: results.length - MAX_RESULTS })}</li>}
        </ul>
    );
}
