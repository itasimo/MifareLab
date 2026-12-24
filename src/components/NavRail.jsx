import { useApp } from '../state/useApp';
import Icon from './Icon';

const PAGES = [['view', 'grid'], ['analyze', 'search'], ['content', 'file'], ['diff', 'compare'], ['access', 'lock']];
const MORE = [['demos', 'card'], ['tutorial', 'lesson'], ['guide', 'book'], ['settings', 'settings']];

/** Page switcher on the left side. */
export default function NavRail({ page, onNavigate }) {
    const { t } = useApp();
    const button = ([id, icon]) => (
        <button key={id} className={`button flex w-full flex-col items-center gap-0.5 px-1! py-1.5! text-sm leading-tight ${page === id ? 'active' : ''}`} aria-current={page === id ? 'page' : undefined} onClick={() => onNavigate(id)}>
            <Icon name={icon} className="h-6 w-6" />
            {t(`nav.${id}`)}
        </button>
    );
    return (
        <nav className="flex w-26 shrink-0 flex-col justify-between gap-4 overflow-auto bg-surface p-1 select-none">
            <div className="flex flex-col gap-1">{PAGES.map(button)}</div>
            <div className="flex flex-col gap-1">{MORE.map(button)}</div>
        </nav>
    );
}
