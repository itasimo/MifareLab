import { web } from './web';

/**
 * Everything that depends on where the app runs. The interface only asks here, so it never knows about Tauri.
 *
 * @typedef {Object} Platform
 * @property {'web'|'desktop'|'android'} kind
 * @property {(extensions: string[]) => Promise<{name: string, bytes: Uint8Array}[]>} openFiles Files the user picked, or []
 * @property {(name: string, bytes: Uint8Array) => Promise<boolean>} saveFile false if the user cancelled
 * @property {(mayClose: () => boolean) => () => void} onCloseRequest Asks before the app closes; returns how to stop asking
 * @property {() => void} closeWindow Closes without asking
 * @property {((html: string) => Promise<void>)|null} printPage
 *
 * What only some platforms can do is null elsewhere:
 * @property {{minimize: Function, maximize: Function, close: Function}|null} windowControls
 * @property {((open: boolean) => Promise<void>)|null} setDevTools
 * @property {{status: Function, pick: Function, stop: Function, poll: Function}|null} watcher Follows a folder
 * @property {{status: Function, scan: Function, cancel: Function, openSettings?: Function, isUsb?: boolean}|null} cardReader Reads cards with the phone, or with a USB reader. `scan(keys, onProgress, {isNew})`: with `isNew`, the card read before has to be taken away first
 * @property {((onFiles: (files: Object[]) => void) => () => void)|null} onFilesReceived Files sent by other apps
 * @property {((background: string, isDark: boolean) => Promise<void>)|null} setColors Colors the bars of the system
 */
const NONE = { windowControls: null, setDevTools: null, watcher: null, cardReader: null, onFilesReceived: null, setColors: null };

/** @type {Platform} */
export const platform = { ...web, ...NONE };

/** Called once, before anything is drawn. */
export const setPlatform = (own) => Object.assign(platform, own);
