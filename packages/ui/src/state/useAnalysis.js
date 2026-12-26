import { useCallback, useMemo, useState } from 'react';
import { getCardKey, unitSize } from '@mifarelab/core/dump';
import { overlap, analyze } from '@mifarelab/core/structure';
import { LIBRARY } from '@mifarelab/core/library';
import { cleanField, findTemplate } from '@mifarelab/core/templates';
import { readJson, writeJson } from './storage';
import { useApp } from './useApp';
import { usePluginReading } from './usePlugins';

/** Fields the user defined on a card, saved so they come back with its other dumps. */
function useFields(dump) {
    const storageKey = `fields:${getCardKey(dump)}`;
    const size = unitSize(dump);
    const [fields, setFields] = useState(() => {
        const saved = readJson(storageKey, []);
        return (Array.isArray(saved) ? saved : []).flatMap((field) => {
            try {
                return [cleanField(field, size)];
            } catch {
                return [];
            }
        });
    });
    const save = useCallback((next) => {
        writeJson(storageKey, next);
        setFields(next);
    }, [storageKey]);
    /** Defines a field. It takes the place of those it overlaps. */
    const setField = useCallback((field) => {
        const clean = cleanField(field, size);
        save([...fields.filter((other) => !overlap(other, clean)), clean]);
    }, [fields, save, size]);
    /** Defines several fields at once, as the places the user picked that mean the same as another. */
    const defineFields = useCallback((list) => {
        const clean = list.map((field) => cleanField(field, size));
        save([...fields.filter((other) => !clean.some((field) => overlap(other, field))), ...clean]);
    }, [fields, save, size]);
    /** Goes back to the automatic analysis in a range. */
    const resetFields = useCallback(({ start, end }) => save(fields.filter((field) => field.start >= end || field.end <= start)), [fields, save]);
    return { user: fields, setField, defineFields, resetFields };
}

const NONE = [];

/**
 * Automatic analysis of a dump, with the user's fields, the template that fits it and what is known of the same
 * card from the project and from the open files.
 */
export function useAnalysis(dump) {
    const { dumps, templates, project, stage, settings } = useApp();
    const plugins = usePluginReading(dump);
    const { user: saved, setField, defineFields, resetFields } = useFields(dump);
    const user = stage ? NONE : saved;
    const [chosen, setChosen] = useState(null); // Name of a template, '' for none, null for the one that fits
    const card = getCardKey(dump);
    const siblings = useMemo(() => {
        if (!settings.siblings) return [dump];
        const all = [...project.entries.filter((entry) => entry.card === card).map((entry) => entry.dump), ...dumps.filter((other) => getCardKey(other) === card)];
        const seen = new Set();
        return all.filter(({ bytes }) => {
            const key = bytes.join();
            return seen.has(key) ? false : seen.add(key);
        });
    }, [project.entries, dumps, card, dump, settings.siblings]);
    const template = useMemo(() => {
        const known = settings.library ? LIBRARY : NONE;
        // The user's own templates win over those that come with the app.
        return chosen === null ? findTemplate(dump, templates) ?? findTemplate(dump, known) : [...templates, ...known].find(({ name }) => name === chosen) ?? null;
    }, [chosen, dump, templates, settings.library]);
    const program = useMemo(() => analyze(dump, { siblings, user, template, plugins: plugins.fields, minTrust: settings.minTrust }), [dump, siblings, user, template, plugins, settings.minTrust]);
    return { program, plugins, siblings, template, user, setField, defineFields, resetFields, chooseTemplate: setChosen };
}
