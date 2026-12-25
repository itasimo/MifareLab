import { DumpError, parseHex } from './bytes';
import { FAMILIES, cardById } from './cards';
import { createDump, getSections, getUid, unitSize } from './dump';
import { overlap } from './structure';
import { cleanField } from './templates';

/**
 * Scripts written by users. They run in a worker without network, storage or access to the app, one worker for each
 * run, stopped when it takes too long. What comes back is plain data, checked here before it is used.
 */

export const PLUGIN_TIMEOUT = 3000;
export const MAX_PLUGIN_SIZE = 200_000;

/** What the worker loses before the script starts: every way to reach the network, storage or another context. */
const FORBIDDEN = ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'WebTransport', 'EventSource', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker', 'SharedWorker', 'navigator', 'Notification', 'RTCPeerConnection', 'cookieStore', 'FileReaderSync'];

/** Runs before the script, inside the worker. Written as a function so that it is checked like the rest of the code. */
function prelude(names) {
    for (const name of names) {
        for (let owner = self; owner; owner = Object.getPrototypeOf(owner)) {
            try {
                delete owner[name];
            } catch { /* Not removable: hidden below */ }
        }
        try {
            Object.defineProperty(self, name, { value: undefined, writable: false, configurable: false });
        } catch { /* Already gone */ }
    }
    const post = self.postMessage.bind(self);
    const logs = [];
    let definition = null;
    self.plugin = (value) => { definition = value; };
    const write = (...values) => {
        if (logs.length < 200) logs.push(values.map((value) => (typeof value === 'string' ? value : JSON.stringify(value, (_, item) => (item instanceof Uint8Array ? [...item] : item)) ?? String(value))).join(' ').slice(0, 2000));
    };
    self.console = { log: write, info: write, warn: write, error: write, debug: write };
    const helpers = (dump) => {
        const { bytes, unit } = dump;
        const number = (at, size, little) => {
            let value = 0;
            for (let i = 0; i < size; i++) value = value * 256 + bytes[at + (little ? size - 1 - i : i)];
            return value;
        };
        return Object.assign(dump, {
            block: (index) => bytes.subarray(index * unit, (index + 1) * unit),
            u8: (at) => bytes[at], u16le: (at) => number(at, 2, true), u16be: (at) => number(at, 2, false),
            u24le: (at) => number(at, 3, true), u24be: (at) => number(at, 3, false), u32le: (at) => number(at, 4, true), u32be: (at) => number(at, 4, false),
            text: (at, length) => String.fromCharCode(...bytes.subarray(at, at + length)).replace(/\0[^]*$/, ''),
            hex: (at, length) => Array.from(bytes.subarray(at, at + length), (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase(),
        });
    };
    self.onmessage = ({ data: { task, input } }) => {
        try {
            if (!definition || typeof definition !== 'object') throw new Error('plugin({ ... }) was not called');
            const about = { name: String(definition.name ?? ''), description: String(definition.description ?? ''), can: ['fields', 'checks', 'open'].filter((key) => typeof definition[key] === 'function') };
            let result = null;
            if (task === 'open') result = definition.open?.({ ...input, text: new TextDecoder().decode(input.bytes) }) ?? null;
            if (task === 'read') {
                const dump = helpers(input);
                const applies = typeof definition.match !== 'function' || Boolean(definition.match(dump));
                result = { applies, fields: applies ? definition.fields?.(dump) ?? [] : [], checks: applies ? definition.checks?.(dump) ?? [] : [] };
            }
            // Through JSON, so that only plain data leaves the worker.
            post({ about, logs, result: JSON.stringify(result, (_, item) => (item instanceof Uint8Array ? [...item] : item)) });
        } catch (error) {
            post({ logs, error: String(error?.message ?? error) });
        }
    };
}

/** The whole program of the worker. The line break ends a comment left open on the last line of the script. */
export const workerSource = (script) => `(${prelude.toString()})(${JSON.stringify(FORBIDDEN)});\n${script}\n`;

/** Runs one task of a script. @returns {Promise<{about?: Object, logs: string[], result?: *, error?: string}>} */
export function runPlugin(script, task, input = null) {
    return new Promise((resolve) => {
        const url = URL.createObjectURL(new Blob([workerSource(script)], { type: 'text/javascript' }));
        const worker = new Worker(url);
        const finish = (answer) => {
            clearTimeout(timer);
            worker.terminate();
            URL.revokeObjectURL(url);
            resolve({ logs: [], ...answer });
        };
        const timer = setTimeout(() => finish({ error: 'timeout' }), PLUGIN_TIMEOUT);
        worker.onerror = (event) => {
            event.preventDefault();
            finish({ error: `${event.message ?? 'error'}${event.lineno ? ` (${Math.max(1, event.lineno - PRELUDE_LINES)})` : ''}` });
        };
        worker.onmessage = ({ data }) => {
            try {
                finish({ ...data, ...(data.result !== undefined && { result: JSON.parse(data.result) }) });
            } catch {
                finish({ error: 'result' });
            }
        };
        worker.postMessage({ task, input });
    });
}
const PRELUDE_LINES = workerSource('').split('\n').length - 2;

/** What a script gets to know about a dump. */
export const describeForPlugin = (dump) => ({
    name: dump.name, family: dump.family, card: dump.card.id, cardName: dump.card.name, uid: [...(getUid(dump) ?? [])], unit: unitSize(dump),
    bytes: dump.bytes, known: dump.known, sectors: getSections(dump).filter(({ sector }) => sector !== null),
});

const MAX_ITEMS = 1000;
const list = (value) => (Array.isArray(value) ? value.slice(0, MAX_ITEMS) : []);
const text = (value, length) => (typeof value === 'string' ? value.trim().slice(0, length) : '');

/**
 * Checks what a script says about a dump.
 * @returns {{fields: Object[], checks: Object[], rejected: number}} `rejected` counts what was not valid
 */
export function cleanReading(dump, result, name) {
    const fields = [];
    const checks = [];
    let rejected = 0;
    for (const raw of list(result?.fields)) {
        try {
            const field = cleanField(raw, unitSize(dump));
            if (field.end > dump.bytes.length || fields.some((other) => overlap(other, field))) throw new DumpError('invalidTemplate');
            const shown = text(raw.text, 200);
            fields.push(shown ? { ...field, shown } : field);
        } catch {
            rejected++;
        }
    }
    for (const raw of list(result?.checks)) {
        const title = text(raw?.title, 120);
        if (!title) rejected++;
        else checks.push({ plugin: name, title, text: text(raw.text, 500), severity: ['high', 'medium', 'low', 'info'].includes(raw.severity) ? raw.severity : 'info', at: Number.isInteger(raw.at) && raw.at >= 0 && raw.at < dump.bytes.length ? raw.at : null });
    }
    return { fields, checks, rejected };
}

/** Makes a dump from what a script read in a file of its own format, or returns null when it was not one. */
export function cleanOpened(result) {
    if (!result || typeof result !== 'object') return null;
    const isBytes = (value) => Array.isArray(value) && value.length <= 4096 && value.every((byte) => Number.isInteger(byte) && byte >= -1 && byte < 256);
    let data;
    if (typeof result.hex === 'string') data = parseHex(result.hex);
    else if (isBytes(result.bytes)) data = { bytes: Uint8Array.from(result.bytes, (byte) => Math.max(byte, 0)), known: Uint8Array.from(result.bytes, (byte) => (byte < 0 ? 0 : 1)) };
    else throw new DumpError('pluginResult');
    const uid = isBytes(result.uid) && [4, 7].includes(result.uid.length) ? { uid: Uint8Array.from(result.uid) } : {};
    const card = cardById(result.card);
    return createDump(card?.family ?? (FAMILIES.has(result.family) ? result.family : 'classic'), data.bytes, data.known, uid, card);
}
