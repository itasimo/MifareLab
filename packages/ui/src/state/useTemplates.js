import { useCallback, useMemo, useState } from 'react';
import { parseTemplate, serializeTemplate } from '@mifarelab/core/templates';
import { readJson, writeJson } from './storage';

/** Templates saved in the app, checked again when read. */
export function useTemplates() {
    const [templates, setTemplates] = useState(() => {
        const saved = readJson('templates', []);
        return (Array.isArray(saved) ? saved : []).flatMap((text) => {
            try {
                return [parseTemplate(text)];
            } catch {
                return [];
            }
        });
    });
    const save = useCallback((change) => setTemplates((current) => {
        const next = change(current);
        writeJson('templates', next.map(serializeTemplate));
        return next;
    }), []);
    /** Adds a template, or replaces the one with the same name. */
    const addTemplate = useCallback((template) => save((current) => [...current.filter(({ name }) => name !== template.name), template]), [save]);
    const removeTemplate = useCallback((name) => save((current) => current.filter((template) => template.name !== name)), [save]);
    return useMemo(() => ({ templates, addTemplate, removeTemplate }), [templates, addTemplate, removeTemplate]);
}
