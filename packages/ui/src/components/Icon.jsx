/** Line icons on a 24×24 grid. */
const PATHS = {
    tools: 'M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM16.5 13v7M13 16.5h7',
    down: 'M5 9l7 7l7-7',
    back: 'M15 5l-7 7l7 7',
    book: 'M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2c2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14',
    bookmark: 'M7 4h10v16l-5-4l-5 4z',
    card: 'M3 6h18v12H3zM7 10h4v4H7z',
    check: 'M5 12l5 5l9-10',
    close: 'M6 6l12 12M18 6L6 18',
    compare: 'M8 4L4 8l4 4M4 8h16M16 12l4 4l-4 4M20 16H4',
    download: 'M12 4v11M7 11l5 5l5-5M4 20h16',
    code: 'M8 8l-4 4l4 4M16 8l4 4l-4 4M14 5l-4 14',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    file: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
    folder: 'M3 6h6l2 2h10v11H3z',
    grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    hash: 'M9 4L7 20M17 4l-2 16M4 9h16M4 15h16',
    history: 'M12 7v5l3 2M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4',
    info: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM12 11v6M12 7.5v.01',
    key: 'M8 11a4 4 0 1 0 0 8a4 4 0 0 0 0-8zM11 12l8-8M16 7l3 3M14 9l2 2',
    lesson: 'M12 5L2 10l10 5l10-5zM6 12v5c3 3 9 3 12 0v-5M22 10v6',
    link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
    lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
    maximize: 'M6 6h12v12H6z',
    minimize: 'M6 12h12',
    moon: 'M20 14A8 8 0 1 1 10 4a7 7 0 0 0 10 10z',
    next: 'M9 5l7 7l-7 7',
    pause: 'M8 5v14M16 5v14',
    pencil: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
    play: 'M7 4l12 8l-12 8z',
    bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.3 1 2.1h5c0-.8.4-1.6 1-2.1A6 6 0 0 0 12 3z',
    script: 'M5 4h14v16H5zM9 10l-1.5 2l1.5 2M15 10l1.5 2l-1.5 2M13 9l-2 6',
    redo: 'M16 5l4 4l-4 4M20 9H10a5 5 0 0 0 0 10h3',
    phone: 'M8 3h8v18H8zM11 18h2',
    plus: 'M12 5v14M5 12h14',
    print: 'M7 9V4h10v5M7 17H4v-7h16v7h-3M7 14h10v6H7z',
    rows: 'M4 5h16v4H4zM4 10h16v4H4zM4 15h16v4H4z',
    save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
    search: 'M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14zM16 16l4 4',
    settings: 'M4 7h7M15 7h5M4 17h3M11 17h9M13 5a2 2 0 1 0 0 4a2 2 0 0 0 0-4zM9 15a2 2 0 1 0 0 4a2 2 0 0 0 0-4z',
    shield: 'M12 3l7 3v5c0 5-3 8-7 10c-4-2-7-5-7-10V6zM9 12l2 2l4-4',
    sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5',
    tag: 'M4 4h8l8 8l-8 8l-8-8zM8.5 8.5v.01',
    target: 'M12 5a7 7 0 1 0 0 14a7 7 0 0 0 0-14zM12 2v5M12 17v5M2 12h5M17 12h5',
    text: 'M5 6h14M12 6v13M9 19h6',
    trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
    undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3',
    warning: 'M12 4L3 20h18zM12 10v4M12 17v.01',
    waves: 'M6 8a8 8 0 0 1 0 8M10 5a13 13 0 0 1 0 14M14 2a18 18 0 0 1 0 20',
    wifi: 'M4 10a12 12 0 0 1 16 0M7 13.5a7 7 0 0 1 10 0M10 17a3 3 0 0 1 4 0M12 20v.01',
};

/** Decorative line icon; the text or the label of the button around it carries the meaning. */
export default function Icon({ name, className = 'h-5 w-5' }) {
    return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden="true">
            <path d={PATHS[name]} />
        </svg>
    );
}
