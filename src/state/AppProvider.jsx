import { useCallback, useEffect, useMemo, useState } from 'react';
import { DumpError } from '../core/bytes';
import { MAX_DIFF, isComparable } from '../core/diff';
import { EXTENSIONS, FORMATS, parseDump, serializeDump } from '../core/formats';
import { createTranslator } from '../lang';
import { closeWindow, onCloseRequest, openFiles, saveFile, setDevTools } from '../platform';
import { chaptersOf, stepsOf } from '../tutorial';
import { readSettings, writeJson } from './storage';
import { AppContext } from './useApp';

/** Whether a dump has edits that were not exported. */
const isUnsaved = (dump) => Boolean(dump.previous) && !dump.saved;

/** Provides the state shared by all pages. `dumps[0]` is the main file, the others are compared with it. */
export default function AppProvider({ children }) {
    const [settings, setSettings] = useState(readSettings);
    const [dumps, setDumps] = useState([]);
    const [notice, setNotice] = useState(null);
    const [guide, setGuide] = useState([]); // Pages opened in the guide panel, latest last
    const [tutorial, setTutorial] = useState(null); // { chapters, index, skipped } while a lesson is running
    const t = useMemo(() => createTranslator(settings.lang), [settings.lang]);

    useEffect(() => {
        writeJson('settings', settings);
        document.documentElement.className = settings.theme;
        document.documentElement.lang = settings.lang;
    }, [settings]);

    useEffect(() => {
        setDevTools(settings.devTools).catch(console.error);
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

    // Closing the window with unsaved edits asks first, however it was requested.
    useEffect(() => onCloseRequest(() => {
        if (!dumps.some(isUnsaved)) return true;
        setNotice({ kind: 'error', key: 'unsaved', action: { key: 'discard', run: closeWindow } });
        return false;
    }), [dumps]);

    /** Replaces a dump with an edited version of it, or with the version before the last edit. */
    const replaceDump = useCallback((next) => setDumps((current) => current.map((dump) => (dump.key === next.key ? next : dump))), []);
    const editDump = useCallback((next) => replaceDump({ ...next, saved: false }), [replaceDump]);
    const undoEdit = useCallback((dump) => dump.previous && replaceDump(dump.previous), [replaceDump]);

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
    const loadFiles = useCallback((files, compare = false, discard = false, chapters = undefined) => attempt(() => {
        if (!files.length) return;
        const parsed = files.map(({ name, bytes }) => ({ ...parseDump(name, bytes), file: bytes, key: crypto.randomUUID() }));
        const next = compare ? [...dumps, ...parsed] : parsed;
        if (next.length > MAX_DIFF) throw new DumpError('tooMany');
        if (!next.every((dump) => isComparable(next[0], dump))) throw new DumpError('typeMismatch');
        if (!compare && !discard && dumps.some(isUnsaved)) {
            setNotice({ kind: 'error', key: 'unsaved', action: { key: 'discard', run: () => loadFiles(files, false, true, chapters) } });
            return;
        }
        setDumps(next);
        if (compare && dumps.length) return;
        startTutorial(chapters ?? (settings.tutorial ? chaptersOf(next[0]).filter((id) => !settings.lessons[id]) : []));
    }), [attempt, dumps, settings.tutorial, settings.lessons, startTutorial]);

    const pickFiles = useCallback(
        (compare = false) => attempt(async () => loadFiles(await openFiles(EXTENSIONS), compare)),
        [attempt, loadFiles],
    );

    const removeDump = useCallback((key) => setDumps((current) => current.filter((dump) => dump.key !== key)), []);

    const exportDump = useCallback((dump, formatId) => attempt(async () => {
        const format = FORMATS.find(({ id }) => id === formatId);
        const name = `${dump.name.replace(/\.[^.]*$/, '')}.${format.extensions[0]}`;
        if (!await saveFile(name, serializeDump(dump, formatId))) return;
        replaceDump({ ...dump, saved: true });
        const lossy = !format.keepsUnknown(dump) && dump.known.includes(0);
        setNotice({ kind: 'info', key: lossy ? 'savedLossy' : 'saved' });
    }), [attempt, replaceDump]);

    const saveText = useCallback((name, bytes) => attempt(async () => {
        if (await saveFile(name, bytes)) setNotice({ kind: 'info', key: 'saved' });
    }), [attempt]);

    /** Explains a topic ({ topic }) or a block of the main dump ({ unit }) in the side panel. */
    const openGuide = useCallback((target) => setGuide((current) => [...current, target]), []);
    /** Like openGuide, but starts over instead of adding a step to go back to. */
    const showGuide = useCallback((target) => setGuide([target]), []);
    const backGuide = useCallback(() => setGuide((current) => current.slice(0, -1)), []);
    const closeGuide = useCallback(() => setGuide([]), []);

    const value = useMemo(() => ({
        t, settings, dumps, notice, loadFiles, pickFiles, removeDump, exportDump, editDump, undoEdit, saveText,
        guide, openGuide, showGuide, backGuide, closeGuide,
        tutorial, startTutorial, moveTutorial, closeTutorial,
        showInfo: (key, vars) => setNotice({ kind: 'info', key, vars }),
        updateSettings: (change) => setSettings((current) => ({ ...current, ...change })),
        dismissNotice: () => setNotice(null),
    }), [t, settings, dumps, notice, loadFiles, pickFiles, removeDump, exportDump, editDump, undoEdit, saveText, guide, openGuide, showGuide, backGuide, closeGuide, tutorial, startTutorial, moveTutorial, closeTutorial]);

    return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
