import { useMemo, useRef, useState } from 'react';
import { MAX_DIFF, isComparable } from '@mifarelab/core/diff';
import { getCardKey } from '@mifarelab/core/dump';
import { packDump } from '@mifarelab/core/project';
import { useApp } from '../state/useApp';
import { useDismiss } from '../state/useDismiss';
import Icon from './Icon';

/** Adds dumps of the project to the comparison. It stays open, to add more than one. */
export default function ProjectMenu() {
    const { t, dumps, project: { entries }, compareDump } = useApp();
    const [isOpen, setOpen] = useState(false);
    const root = useRef(null);
    const isFull = dumps.length >= MAX_DIFF;
    const open = isOpen && !isFull;
    useDismiss(root, open, setOpen);
    /** Those that can be compared and are not there yet: other readings of the same card first, then the newest. */
    const choices = useMemo(() => {
        if (!open) return [];
        const card = getCardKey(dumps[0]);
        const shown = new Set(dumps.map((dump) => `${getCardKey(dump)} ${packDump(dump).data}`));
        return entries
            .filter((entry) => isComparable(dumps[0], entry.dump) && !shown.has(`${entry.card} ${entry.stored.data}`))
            .sort((a, b) => (b.card === card) - (a.card === card) || b.time - a.time);
    }, [open, dumps, entries]);
    const date = (time) => new Date(time).toLocaleString(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short' });
    return (
        <div ref={root} className="relative">
            <button className={`button flex items-center gap-1 ${open ? 'active' : ''}`} aria-expanded={open} aria-label={t('diff.project')} title={t('diff.project')} disabled={isFull} onClick={() => setOpen(!open)}><Icon name="history" className="h-4 w-4" /><span className="hidden @3xl:inline">{t('diff.project')}</span></button>
            {open && (
                <div className="absolute top-full right-0 z-20 mt-1 w-88 max-w-[calc(100vw-2.5rem)] rounded-lg border border-line bg-surface p-1 whitespace-normal shadow-lg">
                    {!choices.length && <p className="p-2 text-sm text-muted">{t(entries.length ? 'diff.projectNone' : 'diff.projectEmpty')}</p>}
                    <ul className="flex max-h-80 flex-col overflow-auto">
                        {choices.map(({ id, dump, time, note }) => (
                            <li key={id}><button className="button w-full text-left" title={dump.name} onClick={() => compareDump(dump)}><span className="block truncate">{dump.name}</span><span className="block truncate text-sm text-muted">{[date(time), dump.card.name, note].filter(Boolean).join(' · ')}</span></button></li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
}
