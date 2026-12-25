/**
 * Everything that depends on where the app runs. In a plain browser (`npm run dev`)
 * it falls back to web APIs, so the interface can be developed without compiling Rust.
 */
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

export const isDesktop = isTauri();

/** @returns {Promise<{name: string, bytes: Uint8Array}[]>} Files the user picked, or [] if cancelled */
export async function openFiles(extensions) {
    if (isDesktop) {
        const files = await invoke('open_dumps', { extensions });
        return files.map(({ name, bytes }) => ({ name, bytes: Uint8Array.from(bytes) }));
    }
    const files = await new Promise((resolve) => {
        const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
        input.accept = extensions.map((ext) => `.${ext}`).join();
        input.onchange = () => resolve([...input.files]);
        input.oncancel = () => resolve([]);
        input.click();
    });
    return readFiles(files);
}

/** Reads files dropped on the window. */
export const readFiles = (files) => Promise.all(
    [...files].map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })),
);

/** @returns {Promise<boolean>} false if the user cancelled */
export async function saveFile(name, bytes) {
    if (isDesktop) return invoke('save_file', { name, bytes: Array.from(bytes) });
    const url = URL.createObjectURL(new Blob([bytes]));
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    URL.revokeObjectURL(url);
    return true;
}

export const setDevTools = (open) => (isDesktop ? invoke('set_devtools', { open }) : Promise.resolve());

/** Folder whose new dumps are read automatically. Only the desktop app can follow one. */
export const watcher = {
    /** @returns {Promise<string|null>} Path to show, or null when no folder is followed */
    status: () => (isDesktop ? invoke('watch_status') : Promise.resolve(null)),
    pick: () => invoke('watch_pick'),
    stop: () => invoke('watch_stop'),
    /** @returns {Promise<{name: string, bytes: Uint8Array, time: number}[]>} Files that appeared since the last call */
    poll: async (extensions) => (await invoke('watch_poll', { extensions })).map((file) => ({ ...file, bytes: Uint8Array.from(file.bytes) })),
};

/**
 * Runs `mayClose` whenever the window is asked to close, and keeps it open when that returns false.
 * @returns {() => void} Stops listening
 */
export function onCloseRequest(mayClose) {
    if (!isDesktop) {
        const warn = (event) => mayClose() || event.preventDefault();
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }
    const listening = getCurrentWindow().onCloseRequested((event) => mayClose() || event.preventDefault());
    return () => listening.then((stop) => stop());
}

/** Closes the window without asking. */
export const closeWindow = () => (isDesktop ? getCurrentWindow().destroy() : window.close());

export const windowControls = {
    minimize: () => getCurrentWindow().minimize(),
    maximize: () => getCurrentWindow().toggleMaximize(),
    close: () => getCurrentWindow().close(),
};

/** Opens the print dialog for an HTML page; from there it can be saved as PDF. */
export function printPage(html) {
    return new Promise((resolve) => {
        const frame = Object.assign(document.createElement('iframe'), { srcdoc: html, title: 'print' });
        Object.assign(frame.style, { position: 'fixed', width: 0, height: 0, border: 0 });
        frame.onload = () => {
            frame.contentWindow.onafterprint = () => setTimeout(() => frame.remove());
            frame.contentWindow.focus();
            frame.contentWindow.print();
            resolve();
        };
        document.body.append(frame);
    });
}
