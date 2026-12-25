import { useMemo } from 'react';
import { hexRange } from '@mifarelab/core/bytes';
import { unitSize } from '@mifarelab/core/dump';
import { search } from '@mifarelab/core/search';
import { useApp } from '../../state/useApp';
import { useStage } from '../../state/useStage';

const KINDS = ['hex', 'text', 'number', 'regex'];
const PLACEHOLDERS = { hex: 'E2 ?? 00', text: 'TRANSIT', number: '1250', regex: '\\d{4}-\\d\\d' };
const MAX_SHOWN = 300;

/** Finds bytes in this file, and in the other open ones and the project. */
export default function SearchTool({ dump, onSelect }) {
    const { t, dumps, project, openDumps } = useApp();
    const [kind, setKind] = useStage('searchKind', 'hex');
    const [query, setQuery] = useStage('query', '');
    const [everywhere, setEverywhere] = useStage('everywhere', false);
    const places = useMemo(() => {
        const stored = project.entries.map((entry) => entry.dump).filter((other) => !dumps.some(({ bytes, name }) => name === other.name && bytes.length === other.bytes.length && bytes.every((byte, i) => byte === other.bytes[i])));
        return everywhere ? [dump, ...dumps.filter((other) => other !== dump), ...stored] : [dump];
    }, [everywhere, dump, dumps, project.entries]);
    const found = useMemo(() => search(places, kind, query), [places, kind, query]);
    const size = unitSize(dump);
    return (
        <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
                <select className="rounded-md border border-line bg-surface px-2 py-0.5" aria-label={t('search.kind')} value={kind} onChange={(event) => setKind(event.target.value)}>{KINDS.map((id) => <option key={id} value={id}>{t(`search.${id}`)}</option>)}</select>
                <input className="w-72 rounded-md border border-line bg-surface px-2 py-0.5" aria-label={t('search.query')} placeholder={PLACEHOLDERS[kind]} value={query} onChange={(event) => setQuery(event.target.value)} />
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={everywhere} onChange={(event) => setEverywhere(event.target.checked)} />{t('search.everywhere')}</label>
                <span className={found ? 'text-muted' : 'text-danger'} role="status">{!found ? t('search.invalid') : query.trim() ? t('search.count', { count: found.length }) : t(`search.hint.${kind}`)}</span>
            </div>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-x-3">
                {found?.slice(0, MAX_SHOWN).map(({ dump: owner, start, end, type }) => (
                    <li key={`${owner.key ?? owner.name}${start}-${end}${type ?? ''}`} className="min-w-0">
                        <button className="reading" onClick={() => (owner === dump ? onSelect({ start, end }) : openDumps([owner]))}>
                            <span className="shrink-0 text-muted">{Math.floor(start / unitSize(owner))}+{start % size}</span>
                            <span className="truncate">{hexRange(owner, start, Math.min(end, start + 10))}{type && ` (${t(`finder.type.${type}`)})`}</span>
                            {owner !== dump && <span className="ml-auto max-w-28 truncate text-muted" title={owner.name}>{owner.name}</span>}
                        </button>
                    </li>
                ))}
            </ul>
        </div>
    );
}
