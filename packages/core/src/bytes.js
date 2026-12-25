/** Error with a translatable code, thrown by everything in `core`. */
export class DumpError extends Error {
    constructor(code, detail = '') {
        super(detail ? `${code}: ${detail}` : code);
        this.name = 'DumpError';
        this.code = code;
        this.detail = detail;
    }
}

/** @param {number} byte @returns {string} Two uppercase hex digits */
export const toHex = (byte) => byte.toString(16).padStart(2, '0').toUpperCase();

export const hexList = (bytes) => Array.from(bytes, toHex).join(' ');

/** Formats a byte range, writing `unknown` for bytes the reader could not read. */
export function hexRange({ bytes, known }, start, end, separator = ' ', unknown = '--') {
    const out = [];
    for (let i = start; i < end; i++) out.push(known[i] ? toHex(bytes[i]) : unknown);
    return out.join(separator);
}

/**
 * Parses hex text. `--` and `??` mark unknown bytes; whitespace is ignored.
 * @returns {{bytes: Uint8Array, known: Uint8Array}}
 */
export function parseHex(text) {
    const compact = text.replace(/\s+/g, '');
    if (compact.length % 2 || !/^(?:[0-9a-f]{2}|--|\?\?)*$/i.test(compact)) {
        throw new DumpError('invalidHex', text.trim().slice(0, 40));
    }
    const length = compact.length / 2;
    const bytes = new Uint8Array(length);
    const known = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
        const value = parseInt(compact.slice(i * 2, i * 2 + 2), 16);
        if (!Number.isNaN(value)) {
            bytes[i] = value;
            known[i] = 1;
        }
    }
    return { bytes, known };
}

/** @returns {boolean} Whether every byte in the range was read */
export function isKnown(known, start, end) {
    for (let i = start; i < end; i++) if (!known[i]) return false;
    return true;
}

/** Printable ASCII character, or '.' */
export const toAscii = (byte) => (byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : '.');
