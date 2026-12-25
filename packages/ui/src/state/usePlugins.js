import { useCallback, useEffect, useMemo, useState } from 'react';
import { DumpError } from '@mifarelab/core/bytes';
import { MAX_PLUGIN_SIZE, cleanOpened, cleanReading, describeForPlugin, runPlugin } from '@mifarelab/core/plugins';
import { readJson, writeJson } from './storage';
import { useApp } from './useApp';

export const PLUGIN_EXTENSION = 'mlscript';

const isPlugin = (entry) => entry && typeof entry.id === 'string' && typeof entry.source === 'string' && entry.source.length <= MAX_PLUGIN_SIZE;

/** Scripts saved in the app. One read from a file stays off until the user turns it on. */
export function usePlugins() {
    const [plugins, setPlugins] = useState(() => {
        const saved = readJson('plugins', []);
        return (Array.isArray(saved) ? saved : []).filter(isPlugin).map(({ id, name, source, enabled }) => ({ id, name: String(name ?? ''), source, enabled: enabled === true }));
    });
    const save = useCallback((change) => setPlugins((current) => {
        const next = change(current);
        writeJson('plugins', next);
        return next;
    }), []);
    const addPlugin = useCallback((name, source, enabled = false) => {
        if (source.length > MAX_PLUGIN_SIZE) throw new DumpError('fileTooLarge');
        const id = crypto.randomUUID();
        save((current) => [...current, { id, name, source, enabled }]);
        return id;
    }, [save]);
    const updatePlugin = useCallback((id, change) => save((current) => current.map((plugin) => (plugin.id === id ? { ...plugin, ...change } : plugin))), [save]);
    const removePlugin = useCallback((id) => save((current) => current.filter((plugin) => plugin.id !== id)), [save]);
    return useMemo(() => ({ plugins, addPlugin, updatePlugin, removePlugin }), [plugins, addPlugin, updatePlugin, removePlugin]);
}

/** Lets the scripts try a file that no built-in format understands. @returns {Promise<Object|null>} A dump */
export async function openWithPlugins(plugins, { name, bytes }) {
    for (const plugin of plugins.filter(({ enabled }) => enabled)) {
        const { result } = await runPlugin(plugin.source, 'open', { name, bytes });
        try {
            const dump = cleanOpened(result);
            if (dump) return { ...dump, name, format: 'plugin' };
        } catch { /* Not this one */ }
    }
    return null;
}

const NOTHING = { fields: [], checks: [], errors: [] };

/** What the active scripts say about a dump. Empty until they have answered. */
export function usePluginReading(dump) {
    const { plugins, settings, stage } = useApp();
    const [reading, setReading] = useState(NOTHING);
    const active = settings.plugins && !stage ? plugins : null;
    useEffect(() => {
        const list = active?.filter(({ enabled }) => enabled) ?? [];
        if (!list.length) return setReading(NOTHING);
        let isCurrent = true;
        Promise.all(list.map(async ({ name, source }) => {
            const { result, error } = await runPlugin(source, 'read', describeForPlugin(dump));
            return error ? { ...NOTHING, errors: [{ name, error }] } : { ...cleanReading(dump, result, name), errors: [] };
        })).then((answers) => {
            if (isCurrent) setReading({ fields: answers.flatMap(({ fields }) => fields), checks: answers.flatMap(({ checks }) => checks), errors: answers.flatMap(({ errors }) => errors) });
        });
        return () => { isCurrent = false; };
    }, [active, dump]);
    return reading;
}
