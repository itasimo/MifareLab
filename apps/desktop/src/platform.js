import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

const withBytes = (file) => ({ ...file, bytes: Uint8Array.from(file.bytes) });

/** Commands can overtake each other, and a late `cancel` would stop the scan that comes after it. */
let ending = Promise.resolve();

const desktop = {
    kind: 'desktop',
    openFiles: async (extensions) => (await invoke('open_dumps', { extensions })).map(withBytes),
    saveFile: (name, bytes) => invoke('save_file', { name, bytes: Array.from(bytes) }),
    onCloseRequest(mayClose) {
        const listening = getCurrentWindow().onCloseRequested((event) => mayClose() || event.preventDefault());
        return () => listening.then((stop) => stop());
    },
    closeWindow: () => getCurrentWindow().destroy(),
    windowControls: {
        minimize: () => getCurrentWindow().minimize(),
        maximize: () => getCurrentWindow().toggleMaximize(),
        close: () => getCurrentWindow().close(),
    },
    setDevTools: (open) => invoke('set_devtools', { open }),
    /** Folder whose new dumps are read automatically. The page only gets its path to show, or null. */
    watcher: {
        status: () => invoke('watch_status'),
        pick: () => invoke('watch_pick'),
        stop: () => invoke('watch_stop'),
        /** Files that appeared since the last call, each with its time. */
        poll: async (extensions) => (await invoke('watch_poll', { extensions })).map(withBytes),
    },
    /** A PN532 on a USB serial port. It can be plugged in at any time, so its state is asked again and again. */
    cardReader: {
        isUsb: true,
        status: () => invoke('reader_status'),
        /** Waits for a card. See `Reading` in `packages/core/src/reading.js`. */
        async scan(keys, onMessage) {
            const mine = ending;
            await mine;
            if (mine !== ending) throw { code: 'cancelled', message: 'cancelled' };
            const onProgress = new Channel();
            onProgress.onmessage = onMessage;
            return invoke('reader_scan', { keys, onProgress });
        },
        cancel() {
            ending = invoke('reader_cancel').catch(console.error);
            return ending;
        },
    },
};

/** In a plain browser (`npm run dev`) nothing is added to what a page can do. */
export const platform = isTauri() ? desktop : {};
