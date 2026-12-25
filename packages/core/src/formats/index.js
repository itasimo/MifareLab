import { DumpError } from '../bytes';
import { binary } from './binary';
import { flipper } from './flipper';
import { hexText } from './hexText';
import { mct } from './mct';
import { proxmarkJson } from './proxmarkJson';

const TEXT_FORMATS = [flipper, mct, proxmarkJson, hexText];

/** Every supported format. To add one, write a module like these and list it here. */
export const FORMATS = [binary, ...TEXT_FORMATS];

export const EXTENSIONS = [...new Set(FORMATS.flatMap((format) => format.extensions))];

const MAX_FILE_SIZE = 1024 * 1024;

/**
 * Reads a dump file. The format is detected from the content, not the extension.
 * @param {string} name File name
 * @param {Uint8Array} bytes File content
 * @returns {import('../dump').Dump & {name: string, format: string}}
 */
export function parseDump(name, bytes) {
    if (!bytes.length) throw new DumpError('emptyFile');
    if (bytes.length > MAX_FILE_SIZE) throw new DumpError('fileTooLarge');
    const text = decodeText(bytes);
    const format = (text !== null && TEXT_FORMATS.find((candidate) => candidate.detect(text))) || binary;
    try {
        return { ...format.parse(text, bytes, name), name, format: format.id };
    } catch (error) {
        // Text that no format knows, such as a list of keys: its size says nothing.
        throw text !== null && format === binary && error.code === 'unsupportedSize' ? new DumpError('noData') : error;
    }
}

/** @returns {Uint8Array} File content in the given format */
export function serializeDump(dump, formatId) {
    const format = FORMATS.find(({ id }) => id === formatId);
    if (!format?.supports(dump)) throw new DumpError('unsupportedExport');
    const output = format.serialize(dump);
    return typeof output === 'string' ? new TextEncoder().encode(output) : output;
}

/** Decodes UTF-8 text, or returns null for binary content. */
function decodeText(bytes) {
    try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        // eslint-disable-next-line no-control-regex
        return /[\x00-\x08\x0e-\x1f]/.test(text) ? null : text;
    } catch {
        return null;
    }
}
