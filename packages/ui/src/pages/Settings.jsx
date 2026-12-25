import { useState } from 'react';
import Icon from '../components/Icon';
import SettingInput from '../components/SettingInput';
import WatchPanel from '../components/WatchPanel';
import { FORMATS } from '@mifarelab/core/formats';
import { platform } from '../platform';
import { SECTIONS, isOffered } from '../state/settings';
import { useApp } from '../state/useApp';
import { useLow, usePhone } from '../state/usePhone';

/** Settings apply immediately and are saved automatically. */
export default function Settings() {
    const { t, startTour, saveSettings, pickFiles, resetSettings, updateSettings, stage } = useApp();
    // A phone has a menu of its own.
    const [phone, low] = [usePhone(), useLow()];
    const [query, setQuery] = useState('');
    const [resetting, setResetting] = useState(false);
    const words = stage ? '' : query.trim().toLowerCase();
    const matches = (section, { id }) => !words || [t(`settings.section.${section}`), t(`settings.${id}.name`), t(`settings.${id}.hint`)].some((text) => text.toLowerCase().includes(words));
    const sections = SECTIONS.map(({ id, icon, items }) => ({ id, icon, items: items.filter((item) => isOffered(item) && (!(phone || low) || item.id !== 'layout') && matches(id, item)) })).filter(({ items }) => items.length);
    const go = (id) => document.getElementById(`settings-${id}`)?.scrollIntoView({ block: 'start' });
    return (
        <div className="@container flex h-full flex-col">
            <div className="flex h-12 shrink-0 items-center gap-3 border-b border-line px-5">
                <h1 className="text-xl font-bold">{t('nav.settings')}</h1>
                <input type="search" className="ml-auto w-60 min-w-0 rounded-md border border-line bg-surface px-2 py-0.5" placeholder={t('settings.search')} aria-label={t('settings.search')} value={query} onChange={(event) => setQuery(event.target.value)} />
            </div>
            <div className="flex min-h-0 flex-1">
                <nav data-tour="sections" className="hidden w-48 shrink-0 flex-col gap-0.5 overflow-auto border-r border-line p-2 @3xl:flex" aria-label={t('settings.sections')}>
                    {sections.map(({ id, icon }) => <button key={id} className="button flex items-center gap-2 text-left" onClick={() => go(id)}><Icon name={icon} className="h-4 w-4" />{t(`settings.section.${id}`)}</button>)}
                    {!words && <button className="button flex items-center gap-2 text-left" onClick={() => go('data')}><Icon name="save" className="h-4 w-4 shrink-0" />{t('settings.section.data')}</button>}
                </nav>
                <div data-tour="settings-list" className="min-w-0 flex-1 overflow-auto px-5 pb-10">
                    <div className="mx-auto flex max-w-3xl flex-col">
                        {!sections.length && <p className="py-5 text-muted">{t('settings.nothing')}</p>}
                        {sections.map(({ id, icon, items }) => (
                            <section key={id} id={`settings-${id}`} className="pt-5">
                                <h2 className="mb-1 flex items-center gap-2 text-lg font-bold"><Icon name={icon} className="h-5 w-5 text-accent" />{t(`settings.section.${id}`)}</h2>
                                {items.map((item) => (
                                    <Line key={item.id} name={t(`settings.${item.id}.name`)} hint={t(`settings.${item.id}.hint`)} id={item.id}>
                                        <SettingInput item={item} labels={item.id === 'exportFormat' ? Object.fromEntries(FORMATS.map((format) => [format.id, format.name])) : undefined} />
                                    </Line>
                                ))}
                                {id === 'files' && (platform.kind !== 'android') && <Line name={t('watch.title')} hint={t('watch.hint')} id="watch"><WatchPanel /></Line>}
                            </section>
                        ))}
                        {!words && (
                            <section id="settings-data" className="pt-5">
                                <h2 className="mb-1 flex items-center gap-2 text-lg font-bold"><Icon name="save" className="h-5 w-5 text-accent" />{t('settings.section.data')}</h2>
                                <Line name={t('settings.tour')} hint={t('settings.tourHint')} tour="replay"><button className="button active flex shrink-0 items-center gap-1.5" onClick={startTour}><Icon name="lesson" className="h-4 w-4" />{t('settings.replay')}</button></Line>
                                <Line name={t('settings.setup')} hint={t('settings.setupHint')}><button className="button shrink-0" onClick={() => updateSettings({ welcomed: false })}>{t('settings.setupAgain')}</button></Line>
                                <Line name={t('settings.move')} hint={t('settings.moveHint')} tour="settings-file">
                                    <span className="flex shrink-0 gap-1"><button className="button flex items-center gap-1.5" onClick={saveSettings}><Icon name="download" className="h-4 w-4" />{t('settings.save')}</button><button className="button flex items-center gap-1.5" onClick={() => pickFiles()}><Icon name="folder" className="h-4 w-4" />{t('settings.load')}</button></span>
                                </Line>
                                <Line name={t('settings.reset')} hint={t('settings.resetHint')}><button className="button shrink-0" onBlur={() => setResetting(false)} onClick={() => { if (resetting) resetSettings(); setResetting(!resetting); }}>{t(resetting ? 'settings.resetSure' : 'settings.resetNow')}</button></Line>
                            </section>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

const Line = ({ name, hint, tour, id, children }) => (
    <div data-tour={tour} data-setting={id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line py-2.5">
        <span className="min-w-52 flex-1">{name}<span className="block text-sm text-muted">{hint}</span></span>
        {children}
    </div>
);
