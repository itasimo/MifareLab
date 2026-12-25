import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EXTENSIONS } from '@mifarelab/core/formats';
import { platform } from '../platform';

const INTERVAL = 2000;

/**
 * Follows a folder of the computer, where another program saves dumps.
 * @param {(files: Object[]) => void} onFiles Called with the files that appeared, oldest first
 */
export function useWatch(attempt, onFiles) {
    const [folder, setFolder] = useState(null);
    const [failed, setFailed] = useState(false); // The folder cannot be read, as when a drive is unplugged
    const handler = useRef(onFiles);
    useEffect(() => { handler.current = onFiles; });
    useEffect(() => {
        platform.watcher?.status().then(setFolder).catch(console.error);
    }, []);
    useEffect(() => {
        if (!folder) return undefined;
        let timer;
        let isActive = true;
        const poll = async () => {
            try {
                const files = await platform.watcher.poll(EXTENSIONS);
                if (!isActive) return;
                setFailed(false);
                if (files.length) handler.current(files);
            } catch {
                setFailed(true);
            }
            if (isActive) timer = setTimeout(poll, INTERVAL);
        };
        poll();
        return () => {
            isActive = false;
            clearTimeout(timer);
        };
    }, [folder]);
    const chooseFolder = useCallback(() => attempt(async () => setFolder(await platform.watcher.pick())), [attempt]);
    const leaveFolder = useCallback(() => attempt(async () => {
        await platform.watcher.stop();
        setFolder(null);
        setFailed(false);
    }), [attempt]);
    return useMemo(() => ({ canWatch: Boolean(platform.watcher), folder, failed, chooseFolder, leaveFolder }), [folder, failed, chooseFolder, leaveFolder]);
}
