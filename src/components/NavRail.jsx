import { useState } from 'react';
import { useApp } from '../state/useApp';
import Icon from './Icon';

const PAGES = [['view', 'grid'], ['analyze', 'search'], ['structure', 'code'], ['content', 'file'], ['create', 'pencil'], ['diff', 'compare'], ['project', 'history'], ['audit', 'shield'], ['access', 'lock'], ['simulate', 'play'], ['scripts', 'script']];
/** Pages for those who know what they are looking for: the simple menu keeps them folded. */
const ADVANCED = ['structure', 'project', 'audit', 'access', 'simulate', 'scripts'];
const MORE = [['demos', 'card'], ['tutorial', 'lesson'], ['guide', 'book'], ['settings', 'settings']];

/** Page switcher on the left side. */
export default function NavRail({ page, onNavigate }) {
    const { t, settings } = useApp();
    const [unfolded, setUnfolded] = useState(false);
    const isShown = ([id]) => !settings.simpleMenu || unfolded || id === page || !ADVANCED.includes(id);
    const button = ([id, icon]) => (
        <button key={id} className={`button flex w-full flex-col items-center px-1! py-[0.1875rem]! text-sm leading-tight ${page === id ? 'active' : ''}`} aria-current={page === id ? 'page' : undefined} onClick={() => onNavigate(id)}>
            <Icon name={icon} className="h-5 w-5" />
            {t(`nav.${id}`)}
        </button>
    );
    return (
        <nav className="flex w-26 shrink-0 flex-col justify-between gap-2 overflow-auto bg-surface p-1 select-none">
            <div className="flex flex-col gap-0.5">{PAGES.filter(isShown).map(button)}
                {settings.simpleMenu && <button className="button py-0.5! text-sm text-muted" aria-expanded={unfolded} onClick={() => setUnfolded(!unfolded)}>{t(unfolded ? 'nav.less' : 'nav.more')}</button>}
            </div>
            <div className="flex flex-col gap-0.5">{MORE.map(button)}</div>
        </nav>
    );
}
