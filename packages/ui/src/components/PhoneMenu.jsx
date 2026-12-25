import { useState } from 'react';
import { platform } from '../platform';
import { pageGroups } from '../state/pages';
import { useApp } from '../state/useApp';
import { useBack } from '../state/useBack';
import Icon from './Icon';
import { Entry } from './Menu';

const BAR = ['view', 'analyze', 'structure'];
const LOOK = 'flex min-w-0 flex-1 flex-col items-center gap-0.5 px-0! py-1.5! text-xs';

/** The menu on a phone: the main pages under the thumb, and all the others one tap away. */
export default function PhoneMenu({ page, onNavigate }) {
    const { t } = useApp();
    const [open, setOpen] = useState(false);
    const go = (id) => { setOpen(false); onNavigate(id); };
    const bar = platform.cardReader ? ['reader', ...BAR] : [...BAR, 'diff'];
    useBack(open ? () => setOpen(false) : null);
    return (
        <>
            {open && (
                <div className="fixed inset-0 z-20 flex flex-col justify-end bg-black/50" onClick={(event) => event.target === event.currentTarget && setOpen(false)}>
                    <div id="more" className="flex max-h-[85%] flex-col gap-3 overflow-auto rounded-t-2xl border-t border-line bg-surface p-3">
                        {Object.entries(pageGroups()).map(([group, ids]) => {
                            const others = ids.filter((id) => !bar.includes(id));
                            return others.length > 0 && (
                                <div key={group}>
                                    <p className="px-2 text-sm text-muted">{t(`nav.group.${group}`)}</p>
                                    <div className="grid grid-cols-2 gap-1">{others.map((id) => <Entry key={id} id={id} page={page} onNavigate={go} className="flex items-center gap-2.5 py-2.5! text-left">{t(`nav.${id}`)}</Entry>)}</div>
                                </div>
                            );
                        })}
                        <div className="grid grid-cols-2 gap-1 border-t border-line pt-2">{['learn', 'settings'].map((id) => <Entry key={id} id={id} page={page} onNavigate={go} className="flex items-center gap-2.5 py-2.5! text-left">{t(`nav.${id}`)}</Entry>)}</div>
                    </div>
                </div>
            )}
            <nav className="z-10 order-last flex shrink-0 gap-0.5 border-t border-line bg-surface p-1 select-none">
                {bar.map((id) => <Entry key={id} id={id} page={page} onNavigate={go} className={LOOK}><span className="max-w-full truncate">{t(`nav.${id}`)}</span></Entry>)}
                <button className={`button ${LOOK} ${open || !bar.includes(page) ? 'active' : ''}`} aria-expanded={open} aria-controls="more" onClick={() => setOpen(!open)}><Icon name="tools" />{t('nav.others')}</button>
            </nav>
        </>
    );
}
