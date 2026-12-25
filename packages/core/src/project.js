import { DumpError, parseHex, toHex } from './bytes';
import { FAMILIES, cardById } from './cards';
import { createDump } from './dump';

/** A project keeps many dumps, each with the moment it was made and a note. */

const KIND = 'mifarelab-project';
const VERSION = 1;
export const PROJECT_EXTENSION = 'mlproject';

const pack = (bytes, known) => Array.from(bytes, (byte, i) => (!known || known[i] ? toHex(byte) : '--')).join('');
function unpack(text) {
    if (typeof text !== 'string' || !/^(?:[0-9a-f]{2}|--)*$/i.test(text)) throw new DumpError('invalidProject');
    const pairs = text.match(/../g) ?? [];
    return { bytes: Uint8Array.from(pairs, (pair) => (pair === '--' ? 0 : parseInt(pair, 16))), known: Uint8Array.from(pairs, (pair) => (pair === '--' ? 0 : 1)) };
}

/** Metadata with its byte arrays as text. */
const packMeta = (meta) => Object.fromEntries(Object.entries(meta).filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => [key, value instanceof Uint8Array ? { hex: pack(value) } : value]));
const unpackMeta = (meta) => Object.fromEntries(Object.entries(meta ?? {}).map(([key, value]) => [key, value && typeof value === 'object' && 'hex' in value ? parseHex(value.hex).bytes : value]));

/** @returns {Object} Plain object that JSON can hold */
export const packDump = ({ family, card, bytes, known, meta, name, format }) => ({ family, card: card.id, cardName: card.name, data: pack(bytes, known), meta: packMeta(meta), name, format });

export function unpackDump({ family, card, cardName, data, meta, name, format }) {
    const { bytes, known } = unpack(data);
    const found = cardById(card);
    const isOwn = found?.family === family;
    if (!FAMILIES.has(family) || (!isOwn && !FAMILIES.get(family).unknownCard)) throw new DumpError('invalidProject');
    const dump = createDump(family, bytes, known, unpackMeta(meta), isOwn ? found : undefined, String(cardName ?? ''));
    return { ...dump, name: String(name), format: String(format) };
}

export const serializeProject = (entries) => `${JSON.stringify({ kind: KIND, version: VERSION, entries }, null, 1)}\n`;

/** @returns {{id: string, time: number, note: string, dump: Object}[]} Entries, still packed, after checking that they open */
export function parseProject(text) {
    let raw;
    try {
        raw = JSON.parse(text);
    } catch {
        throw new DumpError('invalidProject');
    }
    if (raw?.kind !== KIND || !Array.isArray(raw.entries)) throw new DumpError('invalidProject');
    if (raw.version > VERSION) throw new DumpError('invalidProject', `version ${raw.version}`);
    return raw.entries.map((entry) => {
        try {
            unpackDump(entry.dump);
        } catch {
            throw new DumpError('invalidProject', String(entry?.dump?.name ?? ''));
        }
        return { id: String(entry.id ?? ''), time: Number.isFinite(entry.time) ? entry.time : 0, note: String(entry.note ?? ''), dump: entry.dump };
    });
}

/** A date in a file name, such as "card-2026-12-01.bin" or "dump_20261201_0815". @returns {number|null} Milliseconds */
export function timeInName(name) {
    const match = /(20\d\d)[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?:[-_. T]*([01]\d|2[0-3])[-_.:]?([0-5]\d))?/.exec(name);
    if (!match) return null;
    const [, year, month, day, hours = 0, minutes = 0] = match.map(Number);
    return new Date(year, month - 1, day, hours || 0, minutes || 0).getTime();
}
