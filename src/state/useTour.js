import { useCallback, useMemo, useState } from 'react';
import { TOUR_STEPS, createSamples } from '../tour';

const nothing = () => 0;

/**
 * The guided tour. While it runs, `scene` replaces the files, project, templates and guide of the user, which stay
 * as they were and come back at the end.
 */
export function useTour(t, settings) {
    const [run, setRun] = useState(null); // {index, samples}
    const startTour = useCallback(() => setRun({ index: 0, samples: createSamples() }), []);
    const moveTour = useCallback((index) => setRun((current) => current && { ...current, index }), []);
    const endTour = useCallback(() => setRun(null), []);
    // Everything the tour points at has to be on screen, in the user's own colors.
    const tourSettings = useMemo(() => ({ ...settings, ...SHOW_ALL }), [settings]);
    const samples = run?.samples;
    const project = useMemo(() => samples && {
        entries: samples.entries.map((entry) => ({ ...entry, note: t(entry.note) })),
        addDumps: nothing, readProject: nothing, updateEntry: nothing, removeEntries: nothing, projectText: nothing,
    }, [samples, t]);
    const index = run?.index;
    const scene = useMemo(() => {
        if (!samples) return null;
        const step = TOUR_STEPS[index];
        const stage = { ...step.stage, markers: (step.stage.markers ?? []).map((marker) => ({ ...marker, label: t(marker.label) })) };
        return { tour: { index, step }, stage, dumps: samples.examples[step.demo], project, templates: NONE, guide: stage.guide ?? NONE, tutorial: null, plugins: NONE, settings: tourSettings };
    }, [samples, index, project, t, tourSettings]);
    return { scene, startTour, moveTour, endTour };
}

const NONE = [];
const SHOW_ALL = { simpleMenu: false, help: true, ascii: true, minTrust: 'guess', siblings: true, library: true, plugins: false, hexCase: 'upper', dates: 'iso', zone: 'utc', decimal: 'point' };
