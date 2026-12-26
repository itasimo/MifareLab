import { useMemo } from 'react';
import { hexRange } from '@mifarelab/core/bytes';
import { placeOfByte } from '@mifarelab/core/dump';
import { versionsOf } from '@mifarelab/core/versions';
import { useApp } from '../state/useApp';
import { Panel } from './Resizer';
import Icon from './Icon';

const MAX_RANGES = 3;

/** Every version of the open dump, newest first: click one to go there, write a note to remember why. */
export default function HistoryPanel({ dump, onClose, onShow }) {
    const { t, showVersion, noteVersion } = useApp();
    const versions = useMemo(() => versionsOf(dump), [dump]);
    const place = ([start]) => placeOfByte(dump, start);
    return (
        <Panel as="aside" id="side" edge="left" min={240} reserve={320} data-tour="history" className="side-panel shrink-0 border-l border-line w-80" inner="flex-col" aria-label={t('history.title')}>
            <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4">
                <Icon name="history" className="h-5 w-5 text-accent" /><h2 className="font-bold">{t('history.title')}</h2>
                <button className="button ml-auto" aria-label={t('dismiss')} onClick={onClose}><Icon name="close" className="h-4 w-4" /></button>
            </div>
            <ol className="flex min-h-0 flex-1 flex-col gap-1 overflow-auto p-2">
                {versions.toReversed().map(({ index, current, undone, change, note, saved, ranges }) => (
                    <li key={index} className={`rounded-lg border p-2 ${current ? 'border-accent' : 'border-line'} ${undone ? 'opacity-60' : ''}`} aria-current={current || undefined}>
                        <button className="flex w-full items-baseline gap-2 text-left" onClick={() => { showVersion(dump, index); if (ranges.length) onShow(ranges[0][0]); }}>
                            <span className="w-5 shrink-0 text-right text-muted">{index}</span>
                            <span className="min-w-0 flex-1 truncate font-bold">{index ? t(`history.${change?.kind ?? 'bytes'}`, change?.vars) : t('history.original')}</span>
                            {change && <span className="text-sm text-muted">{new Date(change.time).toLocaleTimeString(document.documentElement.lang, { timeStyle: 'short' })}</span>}
                            {saved && <Icon name="save" className="h-4 w-4 self-center text-accent" />}
                        </button>
                        {ranges.length > 0 && <p className="ml-7 truncate text-sm text-muted" title={ranges.map(place).join(', ')}>{ranges.slice(0, MAX_RANGES).map((range) => `${place(range)}${current ? `: ${hexRange(dump, range[0], Math.min(range[1], range[0] + 4))}` : ''}`).join(' · ')}{ranges.length > MAX_RANGES && ' …'}</p>}
                        <input key={note} className="mt-1 ml-7 w-[calc(100%-1.75rem)] rounded border border-transparent bg-transparent px-1 text-sm hover:border-line focus:border-line" placeholder={t('history.note')} aria-label={`${t('history.note')} ${index}`} maxLength={200} defaultValue={note ?? ''} onBlur={(event) => { if (event.target.value !== (note ?? '')) noteVersion(dump, index, event.target.value); }} onKeyDown={(event) => event.key === 'Enter' && event.target.blur()} />
                    </li>
                ))}
            </ol>
            <p className="border-t border-line p-3 text-sm text-muted">{t('history.hint')}</p>
        </Panel>
    );
}
