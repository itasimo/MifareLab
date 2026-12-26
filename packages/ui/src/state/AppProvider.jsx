import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DumpError } from '@mifarelab/core/bytes';
import { setDisplay } from '@mifarelab/core/decoders';
import { MAX_DIFF, isComparable } from '@mifarelab/core/diff';
import { getCardKey } from '@mifarelab/core/dump';
import { EXTENSIONS, FORMATS, parseDump, serializeDump } from '@mifarelab/core/formats';
import { createTranslator } from '../lang';
import { platform } from '../platform';
import { PROJECT_EXTENSION, packDump, unpackDump } from '@mifarelab/core/project';
import { TEMPLATE_EXTENSION, parseTemplate, serializeTemplate } from '@mifarelab/core/templates';
import { bestFormat } from '@mifarelab/core/reading';
import { changedRanges, commit, goTo, redo, setNote, undo } from '@mifarelab/core/versions';
import { chaptersOf, stepsOf } from '../tutorial';
import { SETTINGS_EXTENSION, applyLook, defaultSettings, parseSettings, serializeSettings } from './settings';
import { readJson, readSettings, writeJson } from './storage';
import { AppContext } from './useApp';
import { PLUGIN_EXTENSION, openWithPlugins, usePlugins } from './usePlugins';
import { useProject } from './useProject';
import { useTemplates } from './useTemplates';
import { useTour } from './useTour';
import { useWatch } from './useWatch';

/** A phone closes apps without asking, so what is open is always kept. */
const keepsOpen = () => platform.kind === 'android';

/** Whether a dump has edits that were not exported. */
const isUnsaved = (dump) => Boolean(dump.previous) && !dump.saved;

/** Dumps left open the last time, with the edits that were not exported as a single change. */
function readSession() {
    const saved = readJson('session', []);
    try {
        return (Array.isArray(saved) ? saved : []).slice(0, MAX_DIFF).map(({ dump, original }) => {
            const next = { ...unpackDump(dump), key: crypto.randomUUID() };
            return original ? commit({ ...next, previous: { ...unpackDump(original), key: next.key } }, { kind: 'restored' }) : next;
        });
    } catch {
        return [];
    }
}

/** The color scheme of the system, for those who want the app to follow it. */
function useSystemTheme() {
    const query = useMemo(() => window.matchMedia('(prefers-color-scheme: light)'), []);
    const [theme, setTheme] = useState(query.matches ? 'light' : 'dark');
    useEffect(() => {
        const change = () => setTheme(query.matches ? 'light' : 'dark');
        query.addEventListener('change', change);
        return () => query.removeEventListener('change', change);
    }, [query]);
    return theme;
}

/** Provides the state shared by all pages. `dumps[0]` is the main file, the others are compared with it. */
export default function AppProvider({ children }) {
    const [settings, setSettings] = useState(readSettings);
    const [dumps, setDumps] = useState(() => (settings.reopen || keepsOpen() ? readSession() : []));
    const [notice, setNotice] = useState(null);
    const [guide, setGuide] = useState([]); // Pages opened in the guide panel, latest last
    const [goal, setGoal] = useState(null); // Page to show, asked for by something outside the pages
    const [tutorial, setTutorial] = useState(null); // { chapters, index, skipped } while a lesson is running
    const t = useMemo(() => createTranslator(settings.lang), [settings.lang]);
    const { scene, startTour, moveTour, endTour } = useTour(t, settings);
    const systemTheme = useSystemTheme();
    const theme = settings.theme === 'system' ? systemTheme : settings.theme;
    const shown = scene?.settings ?? settings;
    // Before the pages are drawn: they read how to write dates and decimals.
    setDisplay({ dates: shown.dates, localTime: shown.zone === 'local', decimal: shown.decimal === 'comma' ? ',' : '.' });

    useEffect(() => writeJson('settings', settings), [settings]);
    useLayoutEffect(() => {
        applyLook(shown, theme);
        platform.setColors?.(getComputedStyle(document.documentElement).getPropertyValue('--surface').trim(), theme === 'dark').catch(console.error);
    }, [shown, theme]);

    useEffect(() => {
        const original = (dump) => { while (dump.previous) dump = dump.previous; return dump; };
        writeJson('session', settings.reopen || keepsOpen() ? dumps.map((dump) => ({ dump: packDump(dump), ...(isUnsaved(dump) && { original: packDump(original(dump)) }) })) : []);
    }, [settings.reopen, dumps]);

    useEffect(() => {
        platform.setDevTools?.(settings.devTools).catch(console.error);
    }, [settings.devTools]);

    /** Runs an action and shows its error, if any, to the user. */
    const attempt = useCallback(async (action) => {
        setNotice(null);
        try {
            await action();
        } catch (error) {
            if (!(error instanceof DumpError)) console.error(error);
            const known = error instanceof DumpError;
            setNotice({ kind: 'error', key: `error.${known ? error.code : 'unexpected'}`, detail: known ? error.detail : String(error?.message ?? error) });
        }
    }, []);

    const project = useProject(attempt);
    const templates = useTemplates();
    const plugins = usePlugins();
    const { readProject, addDumps, entries } = project;
    const { addTemplate } = templates;

    // Closing the window with unsaved edits asks first, however it was requested.
    useEffect(() => platform.onCloseRequest(() => {
        if (!settings.confirmClose || !dumps.some(isUnsaved)) return true;
        endTour(); // It hides the files and the question
        setNotice({ kind: 'error', key: 'unsaved', action: { key: 'discard', run: platform.closeWindow } });
        return false;
    }), [dumps, endTour, settings.confirmClose]);

    /** Replaces a dump with an edited version of it, or with the version before the last edit. */
    const replaceDump = useCallback((next) => setDumps((current) => current.map((dump) => (dump.key === next.key ? next : dump))), []);
    /** @param {{kind: string, vars?: Object}} [change] What was done, for the history */
    const editDump = useCallback((next, change) => replaceDump(commit(next, change)), [replaceDump]);
    const undoEdit = useCallback((dump) => dump.previous && replaceDump(undo(dump)), [replaceDump]);
    const redoEdit = useCallback((dump) => dump.future && replaceDump(redo(dump)), [replaceDump]);
    const showVersion = useCallback((dump, index) => replaceDump(goTo(dump, index)), [replaceDump]);
    const noteVersion = useCallback((dump, index, note) => replaceDump(setNote(dump, index, note)), [replaceDump]);

    const startTutorial = useCallback((chapters) => {
        setGuide([]);
        setTutorial(chapters.length ? { chapters, index: 0, skipped: [] } : null);
    }, []);
    /** Goes to a step; `skip` is the chapter left unread, if any. */
    const moveTutorial = useCallback((index, skip) => setTutorial((current) => current && { ...current, index, skipped: skip ? [...current.skipped, skip] : current.skipped }), []);
    /** Remembers which chapters were read to the end; the others are not offered again either. */
    const closeTutorial = useCallback(() => {
        if (!tutorial || !dumps[0]) return;
        const current = stepsOf(tutorial.chapters, dumps[0])[tutorial.index].chapter;
        const read = current ? tutorial.chapters.indexOf(current) : tutorial.chapters.length;
        setSettings((old) => ({ ...old, lessons: {
            ...old.lessons,
            ...Object.fromEntries(tutorial.chapters.map((id, i) => [id, i < read && !tutorial.skipped.includes(id) ? 'done' : old.lessons[id] ?? 'skipped'])),
        } }));
        setTutorial(null);
    }, [tutorial, dumps]);

    /**
     * Loads files as the main dump, or adds them to the comparison when `compare` is set.
     * Then starts the given tutorial chapters, or those about anything opened for the first time.
     */
    const loadFiles = useCallback((files, compare = false, discard = false, chapters = undefined) => attempt(async () => {
        // Projects and templates can be opened or dropped like any other file.
        const isKind = (extension) => ({ name }) => name.toLowerCase().endsWith(`.${extension}`);
        for (const { bytes } of files.filter(isKind(PROJECT_EXTENSION))) {
            const count = readProject(bytes);
            setNotice({ kind: 'info', key: 'project.read', vars: { count } });
        }
        for (const { bytes } of files.filter(isKind(TEMPLATE_EXTENSION))) {
            const template = parseTemplate(new TextDecoder().decode(bytes));
            addTemplate(template);
            setNotice({ kind: 'info', key: 'template.read', vars: { name: template.name } });
        }
        for (const { name, bytes } of files.filter(isKind(PLUGIN_EXTENSION))) {
            plugins.addPlugin(name.slice(0, -PLUGIN_EXTENSION.length - 1), new TextDecoder().decode(bytes));
            setNotice({ kind: 'info', key: 'plugin.read', vars: { name } });
        }
        for (const { bytes } of files.filter(isKind(SETTINGS_EXTENSION))) {
            const read = parseSettings(new TextDecoder().decode(bytes));
            if (!read) throw new DumpError('invalidSettings');
            setSettings((current) => ({ ...current, ...read }));
            setNotice({ kind: 'info', key: 'settings.read' });
        }
        files = files.filter((file) => ![PROJECT_EXTENSION, TEMPLATE_EXTENSION, PLUGIN_EXTENSION, SETTINGS_EXTENSION].some((extension) => isKind(extension)(file)));
        if (!files.length) return;
        const parsed = await Promise.all(files.map(async (file) => {
            const { name, bytes } = file;
            // A card that was just read is already a dump.
            if (file.dump) return { ...file.dump, file: bytes, key: crypto.randomUUID() };
            let dump;
            try {
                dump = parseDump(name, bytes);
            } catch (error) {
                dump = settings.plugins ? await openWithPlugins(plugins.plugins, file) : null;
                if (!dump) throw error;
            }
            return { ...dump, file: bytes, key: crypto.randomUUID() };
        }));
        // The project keeps every reading, even one that cannot be compared: a card may not be there to be read again.
        if (files[0].dump) addDumps(parsed);
        const next = compare ? [...dumps, ...parsed] : parsed;
        if (next.length > MAX_DIFF) throw new DumpError('tooMany');
        if (!next.every((dump) => isComparable(next[0], dump))) throw new DumpError('typeMismatch');
        if (!compare && !discard && dumps.some(isUnsaved)) {
            setNotice({ kind: 'error', key: 'unsaved', action: { key: 'discard', run: () => loadFiles(files, false, true, chapters) } });
            return;
        }
        setDumps(next);
        if (settings.autoProject && !files[0].dump) addDumps(parsed);
        if (compare && dumps.length) return;
        startTutorial(chapters ?? (settings.tutorial ? chaptersOf(next[0]).filter((id) => !settings.lessons[id]) : []));
    }), [attempt, dumps, settings.tutorial, settings.lessons, settings.plugins, settings.autoProject, startTutorial, readProject, addDumps, addTemplate, plugins]);

    /** Opens dumps that are already read, such as those of the project. */
    const openDumps = useCallback((next, discard = false, page = undefined) => {
        if (!discard && dumps.some(isUnsaved)) return setNotice({ kind: 'error', key: 'unsaved', action: { key: 'discard', run: () => openDumps(next, true, page) } });
        setTutorial(null);
        setNotice(null);
        if (page) setGoal({ page });
        return setDumps(next.slice(0, MAX_DIFF).map((dump) => ({ ...dump, key: crypto.randomUUID() })));
    }, [dumps]);

    /** Adds a dump that is already read to the comparison. */
    const compareDump = useCallback((dump) => setDumps((current) => (current.length < MAX_DIFF ? [...current, { ...dump, key: crypto.randomUUID() }] : current)), []);

    /** Opens a dump that comes from a card, like a file in the format that keeps the most of it. */
    const openReading = useCallback((dump, compare = false) => {
        const format = bestFormat(dump);
        setGoal({ page: compare && dumps.length ? 'diff' : 'view' });
        return loadFiles([{ name: dump.name, bytes: serializeDump(dump, format.id), dump }], compare && dumps.length > 0);
    }, [dumps.length, loadFiles]);

    const pickFiles = useCallback(
        (compare = false) => attempt(async () => loadFiles(await platform.openFiles([...EXTENSIONS, PROJECT_EXTENSION, TEMPLATE_EXTENSION, PLUGIN_EXTENSION, SETTINGS_EXTENSION]), compare)),
        [attempt, loadFiles],
    );

    /** New dumps from the followed folder go to the project; the message says what changed since the last one of the card. */
    const watch = useWatch(attempt, (files) => attempt(() => {
        const read = files.flatMap(({ name, bytes, time }) => {
            try {
                return [{ ...parseDump(name, bytes), time }];
            } catch {
                return []; // Other programs keep their own files there too
            }
        });
        if (!read.length || !addDumps(read)) return;
        const last = read.at(-1);
        const before = entries.filter((entry) => entry.card === getCardKey(last)).at(-1)?.dump;
        const changes = before ? changedRanges(before, last).reduce((sum, [start, end]) => sum + end - start, 0) : null;
        setNotice({
            kind: 'info', key: before ? 'watch.changed' : 'watch.new', vars: { name: last.name, count: changes, files: read.length }, keep: true,
            action: { key: before ? 'watch.compare' : 'watch.open', run: () => openDumps(before ? [before, last] : [last], false, before ? 'diff' : undefined) },
        });
    }));

    // Files another app sent. The listener stays the same while what it does changes with the open files.
    const receive = useRef(null);
    useEffect(() => { receive.current = (files) => { endTour(); setGoal({ page: 'view' }); loadFiles(files); }; });
    useEffect(() => platform.onFilesReceived?.((files) => receive.current(files)), []);

    const removeDump = useCallback((key) => setDumps((current) => current.filter((dump) => dump.key !== key)), []);

    const exportDump = useCallback((dump, formatId) => attempt(async () => {
        const wanted = formatId ?? (settings.exportFormat === 'same' ? dump.format : settings.exportFormat);
        const format = FORMATS.find((entry) => entry.id === wanted && entry.supports(dump)) ?? bestFormat(dump);
        const name = `${dump.card.fileStem(dump, format.id) ?? dump.name.replace(/\.[^.]*$/, '')}.${format.extensions[0]}`;
        if (!await platform.saveFile(name, serializeDump(dump, format.id))) return;
        replaceDump({ ...dump, saved: true });
        const lossy = !format.keepsUnknown(dump) && dump.known.includes(0);
        setNotice({ kind: 'info', key: lossy ? 'savedLossy' : 'saved' });
    }), [attempt, replaceDump, settings.exportFormat]);

    const saveText = useCallback((name, bytes) => attempt(async () => {
        if (await platform.saveFile(name, bytes)) setNotice({ kind: 'info', key: 'saved' });
    }), [attempt]);

    /** Explains a topic ({ topic }) or a block of the main dump ({ unit }) in the side panel. */
    const openGuide = useCallback((target) => setGuide((current) => [...current, target]), []);
    /** Like openGuide, but starts over instead of adding a step to go back to. */
    const showGuide = useCallback((target) => setGuide([target]), []);
    const backGuide = useCallback(() => setGuide((current) => current.slice(0, -1)), []);
    const closeGuide = useCallback(() => setGuide([]), []);

    const value = useMemo(() => ({
        t, settings, dumps, notice, loadFiles, openReading, pickFiles, removeDump, exportDump, editDump, undoEdit, redoEdit, showVersion, noteVersion, saveText, theme, goal, watch, ...plugins,
        attempt, openDumps, compareDump, project, ...templates,
        savePlugin: ({ name, source }) => saveText(`${name}.${PLUGIN_EXTENSION}`, new TextEncoder().encode(source)),
        saveSettings: () => saveText(`mifarelab.${SETTINGS_EXTENSION}`, new TextEncoder().encode(serializeSettings(settings))),
        resetSettings: () => setSettings((current) => ({ ...current, ...defaultSettings(), lang: current.lang })),
        saveTemplate: (template) => saveText(`${template.name}.${TEMPLATE_EXTENSION}`, new TextEncoder().encode(serializeTemplate(template))),
        guide, openGuide, showGuide, backGuide, closeGuide,
        tutorial, startTutorial, moveTutorial, closeTutorial,
        startTour: () => { setNotice(null); startTour(); },
        moveTour, endTour,
        showInfo: (key, vars) => setNotice({ kind: 'info', key, vars }),
        updateSettings: (change) => setSettings((current) => ({ ...current, ...change })),
        dismissNotice: () => setNotice(null),
        ...scene, // Last: it takes the place of the files, the project and the rest
    }), [scene, startTour, moveTour, endTour, t, settings, dumps, notice, loadFiles, openReading, pickFiles, removeDump, exportDump, editDump, undoEdit, redoEdit, showVersion, noteVersion, saveText, attempt, openDumps, compareDump, project, templates, plugins, watch, theme, goal, guide, openGuide, showGuide, backGuide, closeGuide, tutorial, startTutorial, moveTutorial, closeTutorial]);

    return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
