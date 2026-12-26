import { useMemo, useState } from 'react';
import GroupStudy from '../components/GroupStudy';
import Icon from '../components/Icon';
import WatchPanel from '../components/WatchPanel';
import { hexRange } from '@mifarelab/core/bytes';
import { getSections, getUid, unitSize } from '@mifarelab/core/dump';
import { PROJECT_EXTENSION } from '@mifarelab/core/project';
import { compareCards, timeline } from '@mifarelab/core/history';
import { findTemplate } from '@mifarelab/core/templates';
import { readJson } from '../state/storage';
import { platform } from '../platform';
import { useApp } from '../state/useApp';
import { LIBRARY } from '@mifarelab/core/library';

const hex = (bytes) => (bytes ? Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0').toUpperCase()).join(' ') : '--');
/** Local time as the date input wants it. */
const toInput = (time) => new Date(time - new Date(time).getTimezoneOffset() * 60000).toISOString().slice(0, 16);

/** Many dumps with date and note: how each card changes over time, and how cards differ from each other. */
export default function Project({ onNavigate }) {
    const { t, dumps, project, attempt, showInfo, saveText, pickFiles, openDumps } = useApp();
    const { entries, addDumps, updateEntry, removeEntries, projectText } = project;
    const [clearing, setClearing] = useState(false);
    const cards = useMemo(() => {
        const groups = new Map();
        for (const entry of entries) groups.set(entry.card, [...(groups.get(entry.card) ?? []), entry]);
        return [...groups.values()];
    }, [entries]);
    const open = (list, at) => { openDumps(list.map(({ dump }) => dump)); onNavigate(list.length > 1 ? 'diff' : 'structure', at); };
    return (
        <div className="flex h-full flex-col">
            <div data-tour="project-bar" className="bar @container flex h-12 shrink-0 items-center gap-2 border-b border-line px-5 whitespace-nowrap">
                <span className="min-w-0 flex-1 truncate max-phone:hidden">{t('project.count', { count: entries.length, cards: cards.length })}</span>
                <button className="button flex items-center gap-1.5" disabled={!dumps.length} onClick={() => attempt(() => { const count = addDumps(dumps); showInfo(count ? 'project.added' : 'project.already', { count }); })}><Icon name="plus" className="h-4 w-4" />{t('project.add')}</button>
                {platform.cardReader && <button className="button flex items-center gap-1.5" aria-label={t('project.scan')} title={t('project.scan')} onClick={() => onNavigate('reader', 'project')}><Icon name="waves" className="h-4 w-4" /><span className="hidden @3xl:inline">{t('project.scan')}</span></button>}
                <button className="button flex items-center gap-1.5" onClick={() => pickFiles()}><Icon name="folder" className="h-4 w-4" /><span className="hidden @3xl:inline">{t('project.open')}</span></button>
                <button className="button flex items-center gap-1.5" disabled={!entries.length} onClick={() => saveText(`mifarelab.${PROJECT_EXTENSION}`, new TextEncoder().encode(projectText()))}><Icon name="save" className="h-4 w-4" /><span className="hidden @3xl:inline">{t('project.save')}</span></button>
                <button className="button flex items-center gap-1.5" disabled={!entries.length} onBlur={() => setClearing(false)} onClick={() => { if (clearing) removeEntries(entries.map(({ id }) => id)); setClearing(!clearing); }}><Icon name="trash" className="h-4 w-4" />{clearing ? t('project.clearSure') : <span className="hidden @3xl:inline">{t('project.clear')}</span>}</button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-5">
                {platform.kind !== 'android' && <div data-tour="watch" className="mb-5 flex flex-wrap items-center gap-3 rounded-lg border border-line px-3 py-2"><Icon name="folder" className="h-5 w-5 text-accent" /><span className="min-w-60 flex-1">{t('watch.title')}<span className="block text-sm text-muted">{t('watch.hint')}</span></span><WatchPanel /></div>}
                {!entries.length && <p className="max-w-3xl text-muted">{t('project.empty')}</p>}
                {cards.map((group) => (
                    <section key={group[0].card} className="mb-8">
                        <h2 className="mb-2 flex flex-wrap items-center gap-x-3 text-xl font-bold">{group[0].dump.card.name}<span className="font-normal text-muted">{hex(getUid(group[0].dump))}</span>
                            {group.length > 1 && <button className="button ml-auto text-base font-normal" onClick={() => open(group.slice(-4))}>{t('project.compareLast', { count: Math.min(4, group.length) })}</button>}
                        </h2>
                        <ul data-tour="entries" className="flex flex-col gap-1">
                            {group.map((entry) => (
                                <li key={entry.id} className="flex items-center gap-2 max-phone:flex-wrap max-phone:border-b max-phone:border-line max-phone:pb-2">
                                    <input type="datetime-local" className="rounded-md border border-line bg-surface px-2 py-0.5" aria-label={`${t('project.date')}: ${entry.dump.name}`} value={toInput(entry.time)} onChange={(event) => { const time = new Date(event.target.value).getTime(); if (Number.isFinite(time)) updateEntry(entry.id, { time }); }} />
                                    <button className="button w-56 truncate text-left max-phone:-order-1 max-phone:w-full" title={entry.dump.name} onClick={() => open([entry])}>{entry.dump.name}</button>
                                    <input className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-0.5" aria-label={`${t('project.note')}: ${entry.dump.name}`} placeholder={t('project.note')} maxLength={200} value={entry.note} onChange={(event) => updateEntry(entry.id, { note: event.target.value })} />
                                    <button className="button" aria-label={`${t('project.remove')}: ${entry.dump.name}`} title={t('project.remove')} onClick={() => removeEntries([entry.id])}><Icon name="trash" className="h-4 w-4" /></button>
                                </li>
                            ))}
                        </ul>
                        {group.length > 1 && <Timeline entries={group} />}
                    </section>
                ))}
                {cards.length > 1 && <GroupStudy entries={entries} onOpen={open} />}
                {cards.length > 1 && <Cards entries={entries} />}
            </div>
        </div>
    );
}

function Timeline({ entries }) {
    const { t, templates, stage, settings } = useApp();
    const { rows, changes } = useMemo(() => {
        const dumps = entries.map(({ dump }) => dump);
        const user = stage ? [] : readJson(`fields:${entries[0].card}`, []);
        return timeline(dumps, { user: Array.isArray(user) ? user : [], template: findTemplate(dumps.at(-1), templates) ?? (settings.library ? findTemplate(dumps.at(-1), LIBRARY) : null), minTrust: settings.minTrust });
    }, [entries, templates, stage, settings.library, settings.minTrust]);
    return (
        <div className="mt-3 overflow-x-auto">
            <table className="timeline">
                <thead><tr><th>{t('project.field')}</th>{entries.map(({ id, time }) => <th key={id}>{new Date(time).toLocaleDateString(document.documentElement.lang, { dateStyle: 'short' })}</th>)}<th>{t('project.trend')}</th></tr></thead>
                <tbody>
                    <tr className="text-muted"><td>{t('project.changed')}</td>{changes.map((count, i) => <td key={entries[i].id}>{count ?? '–'}</td>)}<td /></tr>
                    {rows.map(({ field, values, numbers }) => (
                        <tr key={field.id}>
                            <td className="font-bold">{field.name}</td>
                            {values.map((value, i) => {
                                const step = i && numbers[i] !== null && numbers[i - 1] !== null ? numbers[i] - numbers[i - 1] : 0;
                                return <td key={entries[i].id} className={i && value !== values[i - 1] ? 'text-accent' : 'text-muted'}>{value ?? '--'}{step !== 0 && field.role !== 'checksum' && <span className="ml-1 text-sm text-muted">({step > 0 ? '+' : '−'}{Math.abs(step)})</span>}</td>;
                            })}
                            <td>{field.role !== 'checksum' && !numbers.includes(null) && <Trend numbers={numbers} />}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

/** A line as wide as the column, from the first dump to the last. */
function Trend({ numbers }) {
    const [min, max] = [Math.min(...numbers), Math.max(...numbers)];
    const points = numbers.map((number, i) => `${2 + (i / (numbers.length - 1)) * 76},${18 - ((number - min) / (max - min || 1)) * 14}`);
    return <svg viewBox="0 0 80 20" className="h-5 w-20 text-accent" aria-hidden="true"><polyline points={points.join(' ')} fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>;
}

const BYTE_KINDS = ['fixed', 'uid', 'card', 'varying', 'unknown'];

/** Byte map of the most common card type of the project. */
function Cards({ entries }) {
    const { t } = useApp();
    const [all, setAll] = useState(false);
    const group = useMemo(() => {
        const sizes = new Map();
        for (const { dump } of entries) sizes.set(`${dump.family}${dump.bytes.length}`, [...(sizes.get(`${dump.family}${dump.bytes.length}`) ?? []), dump]);
        return [...sizes.values()].sort((a, b) => new Set(b.map((dump) => hex(getUid(dump)))).size - new Set(a.map((dump) => hex(getUid(dump)))).size)[0];
    }, [entries]);
    const { kinds, counts, cards } = useMemo(() => compareCards(group), [group]);
    const [first] = group;
    const size = unitSize(first);
    if (cards < 2) return null;
    const units = getSections(first).flatMap(({ first: start, count }) => Array.from({ length: count }, (_, i) => start + i)).filter((unit) => all || kinds.slice(unit * size, (unit + 1) * size).some((kind) => kind !== 'fixed'));
    return (
        <section data-tour="cards">
            <h2 className="mb-1 text-xl font-bold">{t('project.cards', { count: cards, card: first.card.name })}</h2>
            <p className="mb-2 max-w-3xl text-muted">{t(cards > 2 ? 'project.cardsHint' : 'project.cardsFew')}</p>
            <ul className="mb-2 flex flex-wrap items-center gap-x-5">{BYTE_KINDS.filter((kind) => counts[kind]).map((kind) => <li key={kind} className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" data-bytes={kind} />{t(`project.bytes.${kind}`)}: {counts[kind]}</li>)}
                <li><label className="flex items-center gap-1.5"><input type="checkbox" checked={all} onChange={(event) => setAll(event.target.checked)} />{t('project.showFixed')}</label></li></ul>
            {units.map((unit) => <div key={unit} className="flex"><span className="mr-3 w-8 text-right text-muted">{unit}</span>{kinds.slice(unit * size, (unit + 1) * size).map((kind, i) => <span key={i} data-bytes={kind} className="px-[0.5ch]">{hexRange(first, unit * size + i, unit * size + i + 1)}</span>)}</div>)}
        </section>
    );
}
