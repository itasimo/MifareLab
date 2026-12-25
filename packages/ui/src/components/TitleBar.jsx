import { useCallback, useEffect, useRef } from 'react';
import { FORMATS } from '@mifarelab/core/formats';
import { NFC_FORMAT, bestFormat } from '@mifarelab/core/reading';
import { TOPIC_BY_PAGE } from '../guide';
import { platform } from '../platform';
import { useApp } from '../state/useApp';
import { useStage } from '../state/useStage';
import { chaptersOf } from '../tutorial';
import Icon from './Icon';
import Logo from './Logo';

/** Replaces the system title bar: file actions, if there is something to do with them, and window buttons. Empty areas drag the window. */
export default function TitleBar({ page, onOpenFile }) {
    const { t, dumps: [main], tutorial, startTutorial, tour } = useApp();
    return (
        <header data-tauri-drag-region className="@container flex shrink-0 items-center gap-1 bg-surface p-1 select-none">
            <span className="pointer-events-none flex w-26 items-center gap-1.5 px-1.5 font-bold max-phone:w-auto"><Logo className="h-6 w-6 shrink-0" /><span className="max-phone:hidden">MifareLab</span></span>
            {onOpenFile && <div className="flex items-center gap-1" data-tour="file-actions" inert={Boolean(tour)}>
            <button className="button flex items-center gap-1.5" onClick={onOpenFile}><Icon name="folder" />{t('menu.import')}</button>
            {main && <ExportMenu dump={main} />}
            {main && <button className="button flex items-center gap-1.5" aria-label={t('tutorial.explain')} disabled={Boolean(tutorial)} onClick={() => startTutorial(chaptersOf(main))}><Icon name="lesson" /><span className="max-phone:hidden">{t('tutorial.explain')}</span></button>}
            </div>}
            {onOpenFile && <HelpButton page={page} />}
            {platform.windowControls && (
                <div className={`flex ${onOpenFile ? '' : 'ml-auto'}`}>
                    {Object.entries(platform.windowControls).map(([name, run]) => (
                        <button key={name} className="button px-3" aria-label={t(`window.${name}`)} title={t(`window.${name}`)} onClick={run}>
                            <Icon name={name} className="h-4 w-4" />
                        </button>
                    ))}
                </div>
            )}
        </header>
    );
}

/** The only sign of help on the screen: it explains the page, then whatever is clicked, until it is closed. */
function HelpButton({ page }) {
    const { t, dumps: [main], guide, showGuide, closeGuide, tour } = useApp();
    const open = guide.length > 0 && page !== 'guide';
    const toggle = useCallback(() => {
        if (open) closeGuide();
        else if (page !== 'guide') showGuide({ topic: (page === 'access' && main?.card.accessTopic) || (TOPIC_BY_PAGE[page] ?? main?.card.topic ?? 'dump') });
    }, [open, page, main, showGuide, closeGuide]);
    useEffect(() => {
        const press = (event) => {
            if (event.key !== 'F1') return;
            event.preventDefault();
            if (!tour) toggle();
        };
        window.addEventListener('keydown', press);
        return () => window.removeEventListener('keydown', press);
    }, [toggle, tour]);
    return <button data-tour="help" className={`button ml-auto flex items-center gap-1.5 ${open ? 'active' : ''}`} aria-pressed={open} aria-label={t('nav.help')} title={`${t('nav.help')} (F1)`} disabled={page === 'guide'} inert={Boolean(tour)} onClick={toggle}><Icon name="info" /><span className="@max-[24rem]:hidden">{t('nav.help')}</span></button>;
}

function ExportMenu({ dump }) {
    const { t, exportDump, settings } = useApp();
    const preferred = settings.exportFormat === 'same' ? (dump.format === NFC_FORMAT ? bestFormat(dump).id : dump.format) : settings.exportFormat;
    const [open, setOpen] = useStage('exporting', false);
    const root = useRef(null);

    useEffect(() => {
        if (!open) return undefined;
        const close = (event) => {
            if (event.key === 'Escape' || (event.type === 'pointerdown' && !root.current.contains(event.target))) setOpen(false);
        };
        window.addEventListener('pointerdown', close);
        window.addEventListener('keydown', close);
        return () => {
            window.removeEventListener('pointerdown', close);
            window.removeEventListener('keydown', close);
        };
    }, [open, setOpen]);

    return (
        <div ref={root} className="relative">
            <button className="button flex items-center gap-1.5" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="download" />{t('menu.export')}</button>
            {open && (
                <div data-tour="export" className="absolute top-full left-0 z-20 mt-1 flex w-max flex-col max-phone:fixed max-phone:inset-x-2 max-phone:top-12 max-phone:w-auto rounded-lg border border-line bg-surface p-1 shadow-lg">
                    {FORMATS.filter((format) => format.supports(dump)).map((format) => (
                        <button key={format.id} className="button flex items-center gap-2 text-left" onClick={() => { setOpen(false); exportDump(dump, format.id); }}>
                            {format.name}{format.id === preferred && <kbd className="rounded bg-raised px-1 text-sm max-phone:hidden low:hidden">Ctrl+S</kbd>} <span className="ml-auto pl-4 text-muted">.{format.extensions[0]}</span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
