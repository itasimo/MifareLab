import { useEffect, useRef, useState } from 'react';
import { LIBRARY } from '@mifarelab/core/library';
import { createTemplate } from '@mifarelab/core/templates';
import { useApp } from '../../state/useApp';
import { useStage } from '../../state/useStage';
import Icon from '../Icon';

/** Saves the structure as a template, and chooses which one describes this card. */
export default function TemplateMenu({ dump, analysis }) {
    const { t, templates, addTemplate, removeTemplate, saveTemplate, pickFiles, attempt, settings } = useApp();
    const { template, chooseTemplate, program, siblings } = analysis;
    const [open, setOpen] = useStage('templating', false);
    const [name, setName] = useState('');
    const root = useRef(null);
    useEffect(() => {
        if (!open) return undefined;
        const close = (event) => { if (event.key === 'Escape' || (event.type === 'pointerdown' && !root.current.contains(event.target))) setOpen(false); };
        window.addEventListener('pointerdown', close);
        window.addEventListener('keydown', close);
        return () => {
            window.removeEventListener('pointerdown', close);
            window.removeEventListener('keydown', close);
        };
    }, [open, setOpen]);
    const usable = templates.filter(({ family }) => family === dump.family);
    const known = settings.library ? LIBRARY.filter(({ family }) => family === dump.family) : [];
    const save = (event) => {
        event.preventDefault();
        attempt(() => {
            const next = createTemplate(name.trim(), dump, program, siblings);
            addTemplate(next);
            chooseTemplate(next.name);
            setName('');
        });
    };
    const rule = ({ match }) => (match.length ? t('template.auto') : t('template.manual'));
    return (
        <div ref={root} className="relative">
            <button className={`button flex items-center gap-1.5 ${template ? 'active' : ''}`} aria-expanded={open} aria-label={template?.name ?? t('template.title')} title={t('template.title')} onClick={() => setOpen(!open)}><Icon name="rows" className="h-4 w-4" /><span className="max-w-40 truncate max-phone:hidden">{template?.name ?? t('template.title')}</span></button>
            {open && (
                <div data-tour="template" className="absolute top-full right-0 z-20 mt-1 flex w-88 max-w-[calc(100vw-1rem)] flex-col gap-2 rounded-lg border border-line bg-surface p-3 whitespace-normal shadow-lg">
                    <p className="text-sm text-muted">{t('template.hint')}</p>
                    <ul className="flex max-h-52 flex-col overflow-auto">
                        <li><button className={`button w-full text-left ${template ? '' : 'active'}`} onClick={() => chooseTemplate('')}>{t('template.none')}</button></li>
                        {usable.map((entry) => (
                            <li key={entry.name} className="flex items-center">
                                <button className={`button min-w-0 flex-1 text-left ${entry.name === template?.name ? 'active' : ''}`} onClick={() => chooseTemplate(entry.name)}><span className="block truncate">{entry.name}</span><span className="block text-sm text-muted">{rule(entry)}</span></button>
                                <button className="button" aria-label={`${t('template.export')}: ${entry.name}`} title={t('template.export')} onClick={() => saveTemplate(entry)}><Icon name="download" className="h-4 w-4" /></button>
                                <button className="button" aria-label={`${t('template.remove')}: ${entry.name}`} title={t('template.remove')} onClick={() => removeTemplate(entry.name)}><Icon name="trash" className="h-4 w-4" /></button>
                            </li>
                        ))}
                        {known.length > 0 && <li className="px-2 pt-2 text-sm text-muted">{t('template.library')}</li>}
                        {known.map((entry) => (
                            <li key={entry.name}><button className={`button w-full text-left ${entry === template ? 'active' : ''}`} title={entry.source} onClick={() => chooseTemplate(entry.name)}><span className="block truncate">{entry.name}</span></button></li>
                        ))}
                    </ul>
                    {template?.source && <p className="text-sm break-all text-muted select-text">{t('template.source')} {template.source}</p>}
                    <form className="flex gap-2" onSubmit={save}>
                        <input className="min-w-0 flex-1 rounded-md border border-line bg-base px-2 py-1" value={name} maxLength={80} placeholder={t('template.name')} aria-label={t('template.name')} onChange={(event) => setName(event.target.value)} />
                        <button className="button active" disabled={!name.trim() || !program.fields.some(({ source }) => source !== 'spec')}>{t('template.save')}</button>
                    </form>
                    <button className="button flex items-center gap-1.5 self-start" onClick={() => { setOpen(false); pickFiles(); }}><Icon name="folder" className="h-4 w-4" />{t('template.import')}</button>
                </div>
            )}
        </div>
    );
}
