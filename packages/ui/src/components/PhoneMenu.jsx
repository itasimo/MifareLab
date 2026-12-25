import { useState } from 'react';
import { platform } from '../platform';
import { pageGroups } from '../state/pages';
import { useApp } from '../state/useApp';
import { useBack } from '../state/useBack';
import Icon from './Icon';
import { Entry } from './Menu';

const BAR = ['view', 'analyze', 'structure'];
const LOOK = 'flex min-w-0 max-phone:flex-1 flex-col items-center gap-0.5 px-0! py-1.5! text-[min(0.75rem,3vmax)] max-phone:text-[min(0.75rem,3vw)]';

/** The menu on a phone: the main pages under the thumb, below or, with the phone on its side, on the left; all the others are one tap away. */
export default function PhoneMenu({ page, onNavigate }) {
    const { t } = useApp();
    const [open, setOpen] = useState(false);
    const go = (id) => { setOpen(false); onNavigate(id); };
    const bar = platform.cardReader ? ['reader', ...BAR] : [...BAR, 'diff'];
    const others = [...Object.values(pageGroups()).flat().filter((id) => !bar.includes(id)), 'learn', 'settings'];
    useBack(open ? () => setOpen(false) : null);
    return (
        <>
            {open && (
                <div className="fixed inset-0 z-35 flex flex-col justify-end bg-black/50" onClick={(event) => event.target === event.currentTarget && setOpen(false)}>
                    <div id="more" className="grid max-h-[85%] grid-cols-4 gap-2 overflow-auto rounded-t-2xl border-t border-line bg-surface p-3 low:grid-cols-5">
                        {others.map((id) => <Entry key={id} id={id} page={page} onNavigate={go} className={`flex flex-col items-center justify-center gap-1.5 bg-base px-1! py-3! text-center text-xs leading-tight ${['learn', 'settings'].includes(id) ? 'max-phone:col-span-2' : ''}`}>{t(`nav.${id}`)}</Entry>)}
                    </div>
                </div>
            )}
            <nav className="z-10 flex w-20 shrink-0 flex-col justify-around gap-0.5 overflow-y-auto border-r border-line bg-surface p-1 select-none max-phone:order-last max-phone:w-auto max-phone:flex-row max-phone:border-t max-phone:border-r-0">
                {bar.map((id) => <Entry key={id} id={id} page={page} onNavigate={go} className={LOOK}><span className="max-w-full truncate">{t(`nav.${id}`)}</span></Entry>)}
                <button className={`button ${LOOK} ${open || !bar.includes(page) ? 'active' : ''}`} aria-expanded={open} aria-controls="more" onClick={() => setOpen(!open)}><Icon name="tools" />{t('nav.others')}</button>
            </nav>
        </>
    );
}
