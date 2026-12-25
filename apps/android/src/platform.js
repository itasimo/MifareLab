import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import { chooseFiles } from '@mifarelab/ui/web';
import { fakeReader } from './fakeReader';

const call = (command, args) => invoke(`plugin:card-reader|${command}`, args);

/** Bytes travel as Base64: a list of numbers would be slow on a phone. */
function toBase64(bytes) {
    let text = '';
    for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return btoa(text);
}
const fromBase64 = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

/** Commands can overtake each other, and a late `cancel` would stop the scan that comes after it. */
let ending = Promise.resolve();

const android = {
    kind: 'android',
    // Android knows none of the extensions of dumps, so it would show no file at all.
    openFiles: () => chooseFiles(''),
    saveFile: async (name, bytes) => (await call('save_file', { name, data: toBase64(bytes) })).saved,
    onCloseRequest: () => () => {}, // Open dumps are kept, so nothing is lost
    printPage: null,
    cardReader: {
        /** @returns {Promise<{available: boolean, enabled: boolean, classic: boolean}>} */
        status: () => call('status'),
        /** Waits for a card. See `Reading` in `packages/core/src/reading.js`. */
        async scan(keys, onMessage) {
            const mine = ending;
            await mine;
            if (mine !== ending) throw { code: 'cancelled', message: 'cancelled' };
            const onProgress = new Channel();
            onProgress.onmessage = onMessage;
            return call('scan', { keys, onProgress });
        },
        cancel() {
            ending = call('cancel').catch(console.error);
            return ending;
        },
        openSettings: () => call('open_settings'),
    },
    /** Files arrive while another app is in front, so they are looked for whenever this one comes back. */
    onFilesReceived(onFiles) {
        const take = async () => {
            if (document.visibilityState !== 'visible') return;
            const { files } = await call('take_files');
            if (files.length) onFiles(files.map(({ name, data }) => ({ name, bytes: fromBase64(data) })));
        };
        const look = () => take().catch(console.error);
        look();
        document.addEventListener('visibilitychange', look);
        window.addEventListener('focus', look);
        return () => {
            document.removeEventListener('visibilitychange', look);
            window.removeEventListener('focus', look);
        };
    },
    /** Android wants all six digits, and a minified style sheet has `#222`. */
    setColors: (background, isDark) => call('set_colors', { background: background.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3'), isDark }),
};

/** In a plain browser (`npm run dev`) a pretend card can be read, to work on the interface without a phone. */
export const platform = isTauri() ? android : { kind: 'android', printPage: null, onCloseRequest: android.onCloseRequest, cardReader: fakeReader };
