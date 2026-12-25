import { useState } from 'react';
import { unitSize } from '@mifarelab/core/dump';
import { MIN_CARDS, studyGroup } from '@mifarelab/core/group';
import { useApp } from '../state/useApp';
import { useStage } from '../state/useStage';
import Icon from './Icon';

const MAX_SHOWN = 6;

/** Looks for what the cards of a system share, and for the cards that do not fit. */
export default function GroupStudy({ entries, onOpen }) {
    const { t, addTemplate, showInfo } = useApp();
    const [name, setName] = useState('');
    const [result, setResult] = useState(null);
    const [isStudied] = useStage('studied', false);
    const count = new Set(entries.map(({ card }) => card)).size;
    // The study belongs to the entries it was made from.
    const study = isStudied ? studyGroup(entries.map(({ dump }) => dump)) : result?.entries === entries ? result.study : null;
    const run = () => setResult({ entries, study: studyGroup(entries.map(({ dump }) => dump)) });
    const odd = study?.cards.filter(({ findings }) => findings.length) ?? [];
    const save = (event) => {
        event.preventDefault();
        addTemplate({ ...study.template, name: name.trim() });
        showInfo('template.read', { name: name.trim() });
        setName('');
    };
    return (
        <section data-tour="group" className="mb-8">
            <h2 className="mb-1 flex items-center gap-3 text-xl font-bold">{t('group.title')}<button className="button active ml-auto flex items-center gap-1.5 text-base font-normal" disabled={count < MIN_CARDS} onClick={run}><Icon name="search" className="h-4 w-4" />{t('group.run', { count })}</button></h2>
            <p className="mb-2 max-w-3xl text-muted">{t(count < MIN_CARDS ? 'group.few' : 'group.hint')}</p>
            {study && <>
                <p className="mb-2">{t('group.summary', { cards: study.cards.length, fields: study.fields.length, odd: odd.length })} {study.skipped > 0 && <span className="text-muted">{t('group.skipped', { count: study.skipped })}</span>}</p>
                <ul data-tour="group-odd" className="mb-4 flex max-w-5xl flex-col gap-2">
                    {odd.map(({ key, dump, findings }) => (
                        <li key={key} className="rounded-lg border border-line p-3">
                            <button className="font-bold hover:text-accent" onClick={() => onOpen(entries.filter(({ card }) => card === key).slice(-1), findings.find(({ start }) => start !== undefined)?.start)}>{dump.name}</button>
                            <ul>{findings.slice(0, MAX_SHOWN).map(({ id, vars }, i) => <li key={i} className="flex gap-2"><Icon name="warning" className="mt-0.5 h-4 w-4 text-danger" /><span className="min-w-0">{t(`group.odd.${id}`, { ...vars, place: vars.unit === undefined ? '' : t(`finder.${dump.card.unit}`, vars) })}</span></li>)}</ul>
                            {findings.length > MAX_SHOWN && <p className="text-muted">{t('finder.more', { count: findings.length - MAX_SHOWN })}</p>}
                        </li>
                    ))}
                </ul>
                {study.template && <>
                    <h3 className="font-bold">{t('group.common')}</h3>
                    <ul className="mb-2 flex flex-wrap gap-1.5">{study.fields.map((field) => <li key={field.start} className="chip" title={t('group.share', { percent: Math.round(field.share * 100) })}><span className="text-muted">{Math.floor(field.start / unitSize(study.cards[0].dump))}+{field.start % unitSize(study.cards[0].dump)}</span> {field.name}</li>)}</ul>
                    <form className="flex max-w-md gap-2" onSubmit={save}><input className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1" value={name} maxLength={80} placeholder={t('template.name')} aria-label={t('template.name')} onChange={(event) => setName(event.target.value)} /><button className="button active" disabled={!name.trim()}>{t('group.save')}</button></form>
                </>}
            </>}
        </section>
    );
}
