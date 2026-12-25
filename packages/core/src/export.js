import { toHex } from './bytes';
import { unitSize, unitNumber } from './dump';
import { readField } from './decoders';

/** @returns {Promise<string>} SHA-256 in hexadecimal */
export async function sha256(bytes) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), toHex).join('').toLowerCase();
}

/** Fields worth a row in a table: no padding, and none of the copies inside a value block. */
export const listFields = ({ fields }) => fields.filter(({ role }) => !['padding', 'valueInverted', 'valueCopy', 'valueAddress'].includes(role));

/** The analysis as plain data. */
export function describeAnalysis(dump, program) {
    const size = unitSize(dump);
    return {
        file: dump.name, card: dump.card.name, format: dump.format, chip: program.profile.chip,
        kinds: program.profile.kinds.map(({ id, cluster, sectors }) => ({ id, ...(cluster && { cluster: cluster.slice(1), sectors }) })),
        fields: listFields(program).map((field) => ({
            name: field.name, block: unitNumber(dump, Math.floor(field.start / size)), offset: field.start % size, length: field.end - field.start,
            type: field.type, source: field.source, trust: field.trust, value: readField(dump, field)?.text ?? null,
            ...(field.bits && { bits: field.bits }), ...(field.comment && { comment: field.comment }),
        })),
    };
}

/** Quotes a cell, and stops spreadsheets from running text that starts like a formula. */
function cell(value) {
    let text = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
export const toCsv = (rows) => rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';

export const FIELD_COLUMNS = ['file', 'name', 'block', 'offset', 'length', 'type', 'trust', 'value'];
/** Fields of one or more analyses as CSV rows, without a heading. */
export const fieldRows = ({ file, fields }) => fields.map((field) => FIELD_COLUMNS.map((column) => (column === 'file' ? file : field[column])));
