import { isKnown, toHex } from './bytes';

/** Everything the app can read a group of bytes as. Used by the inspector, by templates and by the automatic analysis. */

const little = (bytes) => bytes.reduceRight((value, byte) => value * 256 + byte, 0);
const big = (bytes) => bytes.reduce((value, byte) => value * 256 + byte, 0);
const signed = (value, size) => (value >= 2 ** (size * 8 - 1) ? value - 2 ** (size * 8) : value);
const digits = (bytes) => {
    const text = Array.from(bytes, toHex).join('');
    return /^\d+$/.test(text) ? text : null;
};

const DAY = 86400;

/** How dates and decimals are written. The interface sets them from the user's settings; elsewhere they stay ISO and UTC. */
const display = { dates: 'iso', localTime: false, decimal: '.' };
export const setDisplay = (change) => Object.assign(display, change);
export const getDisplay = () => display;

const two = (n) => String(n).padStart(2, '0');
/** @param {boolean} [zoned] Whether the seconds count from 1970 in UTC, and so can be shown in local time */
const stamp = (seconds, length = 19, zoned = false) => {
    const date = new Date(seconds * 1000);
    if (Number.isNaN(date.getTime())) return null;
    const local = zoned && display.localTime;
    const get = (part) => date[`get${local ? '' : 'UTC'}${part}`]();
    const [year, month, dayOfMonth] = [String(get('FullYear')).padStart(4, '0'), two(get('Month') + 1), two(get('Date'))];
    const written = { iso: `${year}-${month}-${dayOfMonth}`, dmy: `${dayOfMonth}/${month}/${year}`, mdy: `${month}/${dayOfMonth}/${year}` }[display.dates];
    return length > 10 ? `${written} ${[get('Hours'), get('Minutes'), get('Seconds')].map(two).join(':')}` : written;
};
const day = (year, month, date) => {
    const time = Date.UTC(year, month - 1, date);
    const read = new Date(time);
    return read.getUTCMonth() === month - 1 && read.getUTCDate() === date ? time / 1000 : null;
};
const DAYS_1997 = Date.UTC(1997, 0, 1) / 1000;
const DAYS_2000 = Date.UTC(2000, 0, 1) / 1000;

/** FAT date: 7 bits of years from 1980, 4 of month, 5 of day. */
const dosDate = (n) => day(1980 + (n >> 9), (n >> 5) & 15, n & 31);
/** Day in 5 bits, month in 4, years from 2000 in 7: the order of FAT turned around, as in some vending keys. */
const dmyDate = (n) => day(2000 + (n & 127), (n >> 7) & 15, n >> 11);
/** FAT date in the high half and time in the low one: 5 bits of hours, 6 of minutes, 5 of seconds in steps of two. */
const dosTime = (n) => {
    const date = dosDate(Math.floor(n / 65536));
    const [hours, minutes, seconds] = [(n >> 11) & 31, (n >> 5) & 63, (n & 31) * 2];
    return date === null || hours > 23 || minutes > 59 || seconds > 59 ? null : date + hours * 3600 + minutes * 60 + seconds;
};
const bcdDate = (yearDigits, dayFirst) => (bytes) => {
    const text = digits(bytes);
    if (!text) return null;
    const year = Number(dayFirst ? text.slice(4) : text.slice(0, yearDigits)) + (yearDigits === 2 ? 2000 : 0);
    const month = Number(dayFirst ? text.slice(2, 4) : text.slice(yearDigits, yearDigits + 2));
    return day(year, month, Number(dayFirst ? text.slice(0, 2) : text.slice(yearDigits + 2)));
};

const integer = (size, order, isSigned) => {
    const read = order === 'le' ? little : big;
    return { c: `${isSigned ? '' : 'u'}int${size * 8}_t`, group: 'number', size, number: (bytes) => (isSigned ? signed(read(bytes), size) : read(bytes)), text: String };
};
/** IEEE 754 single precision, shown with the fewest digits that give the same bytes. */
const float = (isLittle) => ({
    c: 'float', group: 'number', size: 4, isFloat: true,
    number: (bytes) => {
        const value = new DataView(bytes.buffer, bytes.byteOffset, 4).getFloat32(0, isLittle);
        // Outside this range the bytes are almost surely something else.
        return value === 0 || (Math.abs(value) >= 1e-6 && Math.abs(value) < 1e9) ? value : null;
    },
    text: (value) => {
        const digits = [6, 7, 8, 9].find((count) => Math.fround(Number(value.toPrecision(count))) === value) ?? 9;
        return String(Number(value.toPrecision(digits))).replace('.', display.decimal);
    },
});
/** A date: `number` gives Unix seconds. `from` turns a plain number into them, so the type also works on bit fields. */
const date = (size, read, length, from, zoned = false) => ({
    c: 'time_t', group: 'date', size, from, hasTime: length > 10, zoned,
    number: (bytes) => (from ? from(read(bytes)) : read(bytes)),
    text: (seconds) => stamp(seconds, length, zoned),
});

/**
 * Types by id. `size` is null when any length fits, `c` is the name in the decompiled view, `number` reads the
 * value (null when the bytes cannot be one) and `text` shows it.
 */
export const TYPES = {
    u8: integer(1, 'le'), i8: integer(1, 'le', true),
    u16le: integer(2, 'le'), u16be: integer(2, 'be'), i16le: integer(2, 'le', true), i16be: integer(2, 'be', true),
    u24le: integer(3, 'le'), u24be: integer(3, 'be'),
    u32le: integer(4, 'le'), u32be: integer(4, 'be'), i32le: integer(4, 'le', true), i32be: integer(4, 'be', true),
    x16le: { ...integer(2, 'le'), text: (n) => `0x${n.toString(16).toUpperCase().padStart(4, '0')}` },
    x16be: { ...integer(2, 'be'), text: (n) => `0x${n.toString(16).toUpperCase().padStart(4, '0')}` },
    bcd: { c: 'bcd', group: 'number', size: null, max: 7, number: (bytes) => { const text = digits(bytes); return text === null ? null : Number(text); }, text: String },
    f32le: float(true), f32be: float(false),
    bool: { c: 'bool', group: 'number', size: 1, number: ([byte]) => (byte > 1 ? null : byte), from: (n) => (n > 1 ? null : n), text: (n) => String(Boolean(n)) },
    unixle: date(4, little, 19, (n) => n, true), unixbe: date(4, big, 19, (n) => n, true),
    dosle: date(4, little, 19, dosTime), dosbe: date(4, big, 19, dosTime),
    dosdatele: date(2, little, 10, dosDate), dosdatebe: date(2, big, 10, dosDate),
    dmy16le: date(2, little, 10, dmyDate), dmy16be: date(2, big, 10, dmyDate),
    ymd8: date(4, bcdDate(4, false), 10), dmy8: date(4, bcdDate(4, true), 10),
    ymd6: date(3, bcdDate(2, false), 10), dmy6: date(3, bcdDate(2, true), 10),
    days1970: date(2, big, 10, (n) => n * DAY),
    days1997: date(2, big, 10, (n) => DAYS_1997 + n * DAY),
    days2000: date(2, big, 10, (n) => DAYS_2000 + n * DAY),
    minutes: { c: 'minutes', group: 'date', size: 2, number: (bytes) => (big(bytes) < 1440 ? big(bytes) : null), from: (n) => (n < 1440 ? n : null), text: (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}` },
    text: { c: 'char', group: 'text', size: null, show: showText },
    hex: { c: 'byte', group: 'raw', size: null, show: (bytes) => Array.from(bytes, toHex).join(' ') },
    bits: { c: 'bits', group: 'raw', size: null, show: (bytes) => Array.from(bytes, (byte) => byte.toString(2).padStart(8, '0')).join(' '), from: (n) => n },
};

/** Text without its padding. Bytes that are not valid UTF-8 are read as Latin-1. */
function showText(bytes) {
    let end = bytes.length;
    while (end && (bytes[end - 1] === 0 || bytes[end - 1] === 0xff)) end--;
    const used = bytes.subarray(0, end);
    let text;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(used);
    } catch {
        text = new TextDecoder('latin1').decode(used);
    }
    // eslint-disable-next-line no-control-regex
    return text.replace(/[\x00-\x1f\x7f]/g, (char) => `\\x${toHex(char.charCodeAt(0))}`);
}

export const isType = (id) => Object.hasOwn(TYPES, id);

/**
 * Reads bits as an unsigned number.
 * @param {number} from First bit; 0 is the highest bit of the first byte, or its lowest when `lsb` is set
 */
export function readBits(bytes, from, length, lsb = false) {
    let value = 0;
    for (let i = 0; i < length; i++) {
        const at = from + i;
        const bit = (bytes[at >> 3] >> (lsb ? at & 7 : 7 - (at & 7))) & 1;
        value = lsb ? value + bit * 2 ** i : value * 2 + bit;
    }
    return value;
}

/** Whether a type can read this many bytes. */
export const fits = (id, length) => (TYPES[id].size === null ? length <= (TYPES[id].max ?? Infinity) : TYPES[id].size === length);

/**
 * Value of a field.
 * @param {{start: number, end: number, type: string, bits?: number[], lsb?: boolean, scale?: number, unit?: string, values?: Object<string, string>}} field
 *   `bits` is [first bit, count], `scale` divides the number, `values` names some of its values
 *   `shown` is a text worked out by a script, used in place of the plain reading
 * @returns {{text: string, number: number|null}|null} Null when the bytes were not read or cannot be of this type
 */
export function readField({ bytes, known }, { start, end, type, bits, lsb, scale, unit, values, shown }) {
    if (!isKnown(known, start, end) || start < 0 || end > bytes.length) return null;
    const data = bytes.subarray(start, end);
    const definition = TYPES[type];
    let number = null;
    if (bits) {
        const raw = readBits(data, bits[0], bits[1], lsb);
        number = definition.from ? definition.from(raw) : raw;
    } else if (definition.show) return { text: shown ?? definition.show(data), number: null };
    else if (fits(type, data.length)) number = definition.number(data);
    if (number === null) return null;
    let text = shown ?? values?.[number] ?? null;
    if (text === null && scale > 1 && definition.group !== 'date') text = (number / scale).toFixed(Math.min(6, Math.ceil(Math.log10(scale)))).replace('.', display.decimal);
    text ??= definition.text ? definition.text(number) : String(number);
    return text === null ? null : { text: unit ? `${text} ${unit}` : text, number };
}

/**
 * Every reading of a selection. A single byte is taken as the start of a value, so wider types are read from it.
 * @returns {{type: string, start: number, end: number, text: string}[]}
 */
export function interpret(dump, start, end) {
    const single = end - start === 1;
    return Object.entries(TYPES).flatMap(([type, { size }]) => {
        const to = single && size ? start + size : end;
        if (to > dump.bytes.length || !fits(type, to - start)) return [];
        const value = readField(dump, { start, end: to, type });
        return value ? [{ type, start, end: to, text: value.text }] : [];
    });
}
