import { useCallback, useMemo, useState } from 'react';
import { getCardKey } from '@mifarelab/core/dump';
import { packDump, parseProject, serializeProject, timeInName, unpackDump } from '@mifarelab/core/project';
import { readJson, writeJson } from './storage';

const sorted = (entries) => entries.toSorted((a, b) => a.time - b.time);
const open = (entry) => {
    const dump = unpackDump(entry.dump);
    return { ...entry, dump, card: getCardKey(dump), stored: entry.dump };
};
const close = ({ id, time, note, stored }) => ({ id, time, note, dump: stored });

/** Dumps collected by the user, oldest first. They stay in the app until removed. */
export function useProject(attempt) {
    const [entries, setEntries] = useState(() => {
        const saved = readJson('project', []);
        return sorted((Array.isArray(saved) ? saved : []).flatMap((entry) => {
            try {
                return [open(entry)];
            } catch {
                return [];
            }
        }));
    });
    const save = useCallback((next) => {
        writeJson('project', next.map(close));
        setEntries(sorted(next));
    }, []);

    /** Adds dumps that are not there yet. @returns {number} How many were added */
    const addEntries = useCallback((added) => {
        const isSame = (a, b) => a.stored.data === b.stored.data && a.card === b.card;
        const fresh = added.filter((entry, i) => !entries.some((other) => isSame(entry, other)) && !added.slice(0, i).some((other) => isSame(entry, other)));
        if (fresh.length) save([...entries, ...fresh]);
        return fresh.length;
    }, [entries, save]);
    // Files do not say when a card was read, except sometimes in their name. A millisecond apart keeps their order.
    const addDumps = useCallback((dumps) => addEntries(dumps.map((dump, i) => open({ id: crypto.randomUUID(), time: dump.time ?? timeInName(dump.name) ?? Date.now() + i, note: '', dump: packDump(dump) }))), [addEntries]);
    const readProject = useCallback((bytes) => addEntries(parseProject(new TextDecoder().decode(bytes)).map((entry) => open({ ...entry, id: crypto.randomUUID() }))), [addEntries]);
    const updateEntry = useCallback((id, change) => attempt(() => save(entries.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)))), [attempt, entries, save]);
    const removeEntries = useCallback((ids) => attempt(() => save(entries.filter(({ id }) => !ids.includes(id)))), [attempt, entries, save]);
    const projectText = useCallback(() => serializeProject(entries.map(close)), [entries]);
    return useMemo(() => ({ entries, addDumps, readProject, updateEntry, removeEntries, projectText }), [entries, addDumps, readProject, updateEntry, removeEntries, projectText]);
}
