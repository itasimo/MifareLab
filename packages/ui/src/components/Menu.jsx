import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isLearning } from '../guide';
import { pageGroups } from '../state/pages';
import { useApp } from '../state/useApp';
import { useLow, usePhone } from '../state/usePhone';
import Icon from './Icon';
import PhoneMenu from './PhoneMenu';

/** Pages that teach: one entry in the menu, and tabs on top of the page. */
const LEARN = { tutorial: 'lesson', demos: 'card', guide: 'book' };
const MAIN = { view: 'grid', analyze: 'search', structure: 'code', content: 'file', diff: 'compare' };
const TOOLS = { project: 'history', audit: 'shield', access: 'lock', simulate: 'play', create: 'pencil', scripts: 'script' };
const ICONS = { reader: 'waves', ...MAIN, ...TOOLS };

/** The page switcher, laid out as the settings say. */
export default function Menu({ page, onNavigate }) {
    const { settings: { layout } } = useApp();
    const [lesson, setLesson] = useState('tutorial'); // Learning page opened last
    if (isLearning(page) && lesson !== page) setLesson(page);
    const [phone, low] = [usePhone(), useLow()];
    const Layout = phone ? PhoneMenu : LAYOUTS[low ? 'icons' : layout];
    return <Layout page={page} onNavigate={(id) => onNavigate(id === 'learn' ? lesson : id)} />;
}

export function Entry({ id, page, icon, onNavigate, className = '', children, ...props }) {
    const active = id === 'learn' ? isLearning(page) : id === page;
    return (
        <button className={`button ${className} ${active ? 'active' : ''}`} aria-current={active ? 'page' : undefined} onClick={() => onNavigate(id)} {...props}>
            <Icon name={icon ?? ICONS[id] ?? (id === 'learn' ? 'lesson' : 'settings')} />{children}
        </button>
    );
}

/** Every page with its name, under what it is for. */
function List({ page, onNavigate }) {
    const { t, updateSettings } = useApp();
    const entry = (id) => <Entry key={id} id={id} page={page} onNavigate={onNavigate} className="flex w-full items-center gap-2.5 text-left">{t(`nav.${id}`)}</Entry>;
    return (
        <nav className="flex w-42 shrink-0 flex-col justify-between gap-2 overflow-auto bg-surface p-1 select-none">
            <div className="flex flex-col gap-2">
                {Object.entries(pageGroups()).map(([group, ids], i) => (
                    <div key={group}>
                        <div className="flex items-center justify-between pl-2 text-sm text-muted">{t(`nav.group.${group}`)}
                            {i === 0 && <button className="button p-1!" aria-label={t('nav.narrow')} title={t('nav.narrow')} onClick={() => updateSettings({ layout: 'icons' })}><Icon name="back" className="h-4 w-4" /></button>}
                        </div>
                        {ids.map(entry)}
                    </div>
                ))}
            </div>
            <div>{entry('learn')}{entry('settings')}</div>
        </nav>
    );
}

/** The same pages as icons. Names show at once next to the one under the pointer. */
function Icons({ page, onNavigate }) {
    const { t, updateSettings } = useApp();
    const [tip, setTip] = useState(null); // {text, left, top}
    const point = ({ currentTarget: button }) => {
        const { right, top, height } = button.getBoundingClientRect();
        setTip({ text: button.getAttribute('aria-label'), left: right + 8, top: top + height / 2 });
    };
    const props = { className: 'flex h-8.5 w-10 shrink-0 items-center justify-center p-0!', onPointerEnter: point, onFocus: point, onPointerLeave: () => setTip(null), onBlur: () => setTip(null) };
    const entry = (id) => <Entry key={id} id={id} page={page} onNavigate={onNavigate} aria-label={t(`nav.${id}`)} {...props} />;
    return (
        <nav className="flex w-12 shrink-0 flex-col items-center justify-between gap-1 overflow-x-hidden overflow-y-auto bg-surface p-1 select-none [&::-webkit-scrollbar]:hidden">
            <div className="flex flex-col gap-0.5">
                <Entry id="widen" page={page} icon="next" onNavigate={() => updateSettings({ layout: 'list' })} aria-label={t('nav.widen')} {...props} />
                {Object.entries(pageGroups()).map(([group, ids]) => <div key={group} role="group" aria-label={t(`nav.group.${group}`)} className="flex flex-col gap-0.5 border-t border-line pt-0.5">{ids.map(entry)}</div>)}
            </div>
            <div className="flex flex-col gap-0.5">{entry('learn')}{entry('settings')}</div>
            {tip && <span className="pointer-events-none fixed z-20 -translate-y-1/2 rounded-md border border-line bg-raised px-2 py-1 whitespace-nowrap shadow-lg" style={{ left: tip.left, top: tip.top }} aria-hidden="true">{tip.text}</span>}
        </nav>
    );
}

/** The main pages, large; the others are behind Tools. */
function Short({ page, onNavigate }) {
    const { t } = useApp();
    const look = 'flex w-full shrink-0 flex-col items-center px-1! py-1! text-sm leading-tight';
    const entry = (id) => <Entry key={id} id={id} page={page} onNavigate={onNavigate} className={look}>{t(`nav.${id}`)}</Entry>;
    return (
        <nav className="flex w-26 shrink-0 flex-col justify-between gap-2 overflow-auto bg-surface p-1 select-none">
            <div className="flex flex-col gap-1">
                {Object.keys(MAIN).map(entry)}
                <hr className="my-1 border-line" />
                <Tools aside page={page} onNavigate={onNavigate} className={look} />
            </div>
            <div className="flex flex-col gap-1">{entry('learn')}{entry('settings')}</div>
        </nav>
    );
}

/** The main pages in a row on top, so the page gets the whole width. */
function Tabs({ page, onNavigate }) {
    const { t } = useApp();
    const look = 'flex items-center gap-1.5';
    const entry = (id) => <Entry key={id} id={id} page={page} onNavigate={onNavigate} className={look}>{t(`nav.${id}`)}</Entry>;
    return (
        <nav className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line bg-surface px-1 pb-1 select-none">
            {Object.keys(MAIN).map(entry)}
            <Tools page={page} onNavigate={onNavigate} className={look} />
            <span className="ml-auto flex gap-1">{entry('learn')}{entry('settings')}</span>
        </nav>
    );
}

const LAYOUTS = { list: List, icons: Icons, short: Short, tabs: Tabs };

/** Pages used less often, each with what it is for. The button takes the name of the one that is open. */
function Tools({ page, onNavigate, aside = false, className }) {
    const { t } = useApp();
    const [open, setOpen] = useState(false);
    const root = useRef(null);
    const list = useRef(null);
    const current = Object.hasOwn(TOOLS, page) ? page : null;

    useEffect(() => {
        if (!open) return undefined;
        const close = (event) => {
            if (event.type === 'keydown' ? event.key === 'Escape' : event.type === 'resize' || !root.current.contains(event.target)) setOpen(false);
        };
        const events = ['pointerdown', 'keydown', 'resize'];
        for (const type of events) window.addEventListener(type, close);
        return () => { for (const type of events) window.removeEventListener(type, close); };
    }, [open]);
    // Next to the button, but never out of the window. Fixed, because the menu itself can scroll.
    useLayoutEffect(() => {
        if (!open) return;
        const button = root.current.getBoundingClientRect();
        const { offsetWidth: width, offsetHeight: height } = list.current;
        const [left, top] = aside ? [button.right + 8, button.top] : [button.left, button.bottom + 4];
        list.current.style.left = `${Math.max(4, Math.min(left, window.innerWidth - width - 4))}px`;
        list.current.style.top = `${Math.max(4, Math.min(top, window.innerHeight - height - 4))}px`;
    }, [open, aside]);

    return (
        <div ref={root}>
            <button className={`button ${className} ${open || current ? 'active' : ''}`} aria-expanded={open} aria-current={current ? 'page' : undefined} onClick={() => setOpen(!open)}>
                <Icon name={current ? TOOLS[current] : 'tools'} />{t(`nav.${current ?? 'tools'}`)}{!aside && <Icon name="down" className="h-3 w-3" />}
            </button>
            {open && (
                <div ref={list} className="fixed z-20 flex max-h-[calc(100vh-0.5rem)] w-80 flex-col overflow-auto rounded-lg border border-line bg-surface p-1 shadow-lg">
                    {Object.entries(TOOLS).map(([id, icon]) => (
                        <button key={id} className={`button flex items-center gap-3 py-1.5! text-left ${page === id ? 'active' : ''}`} aria-current={page === id ? 'page' : undefined} onClick={() => { setOpen(false); onNavigate(id); }}>
                            <Icon name={icon} /><span><span className="block">{t(`nav.${id}`)}</span><span className="block text-sm text-muted">{t(`nav.hint.${id}`)}</span></span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

/** Lessons, examples and guide: three pages in one place. */
export function LearnTabs({ page, onNavigate }) {
    const { t } = useApp();
    return (
        <div className="flex shrink-0 items-center gap-1 border-b border-line px-5 py-1.5">
            <b className="mr-3 text-lg">{t('nav.learn')}</b>
            {Object.entries(LEARN).map(([id, icon]) => <Entry key={id} id={id} page={page} icon={icon} onNavigate={onNavigate} className="flex items-center gap-1.5">{t(`nav.${id}`)}</Entry>)}
        </div>
    );
}

const DRAWINGS = {
    list: <><path d="M0 0h20v40H0z" opacity=".25" /><path d="M4 6h12v2H4zM4 12h9v2H4zM4 18h11v2H4zM4 24h8v2H4zM4 32h10v2H4z" /></>,
    icons: <><path d="M0 0h8v40H0z" opacity=".25" /><path d="M2.5 5h3v3h-3zM2.5 11h3v3h-3zM2.5 17h3v3h-3zM2.5 23h3v3h-3zM2.5 32h3v3h-3z" /></>,
    short: <><path d="M0 0h14v40H0z" opacity=".25" /><path d="M5 4h4v3H5zM3 8h8v1.5H3zM5 13h4v3H5zM3 17h8v1.5H3zM5 22h4v3H5zM3 26h8v1.5H3z" /></>,
    tabs: <><path d="M0 0h64v9H0z" opacity=".25" /><path d="M4 3.5h9v2H4zM17 3.5h7v2h-7zM28 3.5h9v2h-9zM50 3.5h10v2H50z" /></>,
};
const PAGES = { list: 26, icons: 14, short: 20, tabs: 6 };

/** A small drawing of the window with a layout. */
export const LayoutDrawing = ({ layout, className }) => (
    <svg viewBox="0 0 64 40" className={`rounded border border-line text-accent ${className}`} fill="currentColor" aria-hidden="true">
        {DRAWINGS[layout]}
        {[15, 20, 25, 30].map((y, i) => <path key={y} d={`M${PAGES[layout]} ${y}H${[56, 52, 56, 46][i]}`} stroke="var(--muted)" strokeWidth="1.5" opacity=".6" />)}
    </svg>
);
