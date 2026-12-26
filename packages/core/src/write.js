import { DumpError, isKnown } from './bytes';
import { CHECKSUMS } from './checksums';
import { TYPES, getDisplay, readField } from './decoders';
import { getUid } from './dump';
import { setBytes } from './edit';

/** Writing values: the inverse of the decoders, and what has to follow when a value changes. */

const DAY = 86400;
const EPOCHS = { days1970: 0, days1997: Date.UTC(1997, 0, 1) / 1000, days2000: Date.UTC(2000, 0, 1) / 1000 };

/**
 * Reads a date as people write it: ISO, or with the day or month first as in the settings.
 * @returns {number|null} Seconds
 */
export function parseDate(text, zoned = false) {
    const match = /^\s*(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})(?:[ T]+(\d{1,2}):(\d\d)(?::(\d\d))?)?\s*$/.exec(text);
    if (!match) return null;
    const [first, second, third, hours = 0, minutes = 0, seconds = 0] = match.slice(1).map((part) => (part === undefined ? undefined : Number(part)));
    const { dates, localTime } = getDisplay();
    let [year, month, day] = match[1].length === 4 ? [first, second, third] : dates === 'mdy' ? [third, first, second] : [third, second, first];
    if (year < 100) year += 2000;
    if ( month < 1 || month > 12 || hours > 23 || minutes > 59 || seconds > 59) return null;
    if (day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null;
    const parts = [year, month - 1, day, hours, minutes, seconds];
    return (zoned && localTime ? new Date(...parts).getTime() : Date.UTC(...parts)) / 1000;
}

/** Reads a number: decimal with a point or a comma, or hexadecimal after "0x". */
function parseNumber(text, { scale, unit, values }) {
    let plain = text.trim();
    const named = Object.entries(values ?? {}).find(([, name]) => name === plain);
    if (named) return Number(named[0]);
    if (unit && plain.endsWith(unit)) plain = plain.slice(0, -unit.length).trim();
    if (/^0x[0-9a-f]+$/i.test(plain)) return parseInt(plain, 16);
    if (!/^[-+]?\d+([.,]\d+)?$/.test(plain)) return null;
    const number = Number(plain.replace(',', '.'));
    return scale > 1 ? Math.round(number * scale) : number;
}

const toBytes = (number, size, isLittle) => {
    const bytes = Array.from({ length: size }, (_, i) => Math.floor(number / 256 ** i) % 256);
    return isLittle ? bytes : bytes.reverse();
};
const toBcd = (text, size) => (text.length > size * 2 ? null : text.padStart(size * 2, '0').match(/../g).map((pair) => parseInt(pair, 16)));

/** The plain number that a type stores for a value, as when it only takes some bits. */
function toRaw(type, number) {
    if (type.startsWith('dmy16')) {
        const date = new Date(number * 1000);
        const years = date.getUTCFullYear() - 2000;
        return years < 0 || years > 127 ? null : (date.getUTCDate() << 11) | ((date.getUTCMonth() + 1) << 7) | years;
    }
    if (type.startsWith('dos')) {
        const date = new Date(number * 1000);
        const years = date.getUTCFullYear() - 1980;
        if (years < 0 || years > 127) return null;
        const day = (years << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate();
        return type.startsWith('dosdate') ? day : day * 65536 + ((date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1));
    }
    if (type in EPOCHS) return (number - EPOCHS[type]) / DAY;
    return number;
}

function encodeText(text, length, old) {
    const plain = text.replace(/\\x([0-9a-f]{2})/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
    let isUtf8 = true;
    try {
        new TextDecoder('utf-8', { fatal: true }).decode(old);
    } catch {
        isUtf8 = false;
    }
    const bytes = isUtf8 ? [...new TextEncoder().encode(plain)] : Array.from(plain, (char) => char.charCodeAt(0));
    if (bytes.length > length || bytes.some((byte) => byte > 255)) return null;
    // Keep the padding the card already uses.
    const pad = [0x20, 0xff].includes(old.at(-1)) ? old.at(-1) : 0;
    return [...bytes, ...new Array(length - bytes.length).fill(pad)];
}

/** Bytes of a value without its bit position. */
function encodeWhole(type, number, size) {
    if (type === 'bcd') return number < 0 || !Number.isInteger(number) ? null : toBcd(String(number), size);
    if (TYPES[type].isFloat) {
        const view = new DataView(new ArrayBuffer(4));
        view.setFloat32(0, number, type.endsWith('le'));
        return [...new Uint8Array(view.buffer)];
    }
    const digits = /^(ymd|dmy)([68])$/.exec(type);
    if (digits) {
        const [year, month, day] = new Date(number * 1000).toISOString().slice(0, 10).split('-');
        if (digits[2] === '6' && !year.startsWith('20')) return null;
        const shown = digits[2] === '6' ? year.slice(2) : year;
        return toBcd(digits[1] === 'ymd' ? shown + month + day : day + month + shown, size);
    }
    let raw = toRaw(type, number);
    const isSigned = /^i\d/.test(type);
    const limit = 256 ** size;
    if (raw === null || !Number.isInteger(raw) || raw >= (isSigned ? limit / 2 : limit) || raw < (isSigned ? -limit / 2 : 0)) return null;
    if (raw < 0) raw += limit;
    return toBytes(raw, size, type.endsWith('le') || size === 1);
}

/**
 * Bytes a field needs to hold a value written as text, the way `readField` shows it.
 * @returns {number[]|null} Null when the text is not a value of this type or does not fit
 */
export function encodeField({ bytes }, field, text) {
    const { start, end, type, bits, lsb } = field;
    const definition = TYPES[type];
    const old = bytes.subarray(start, end);
    const length = end - start;
    if (type === 'hex' && !bits) {
        const digits = text.replace(/0x|[\s:,{}-]/gi, '');
        return /^(?:[0-9a-f]{2})+$/i.test(digits) && digits.length === length * 2 ? digits.match(/../g).map((pair) => parseInt(pair, 16)) : null;
    }
    if (type === 'text') return encodeText(text, length, old);
    if (type === 'bits' && !bits) {
        const digits = text.replace(/\s/g, '');
        return /^[01]+$/.test(digits) && digits.length === length * 8 ? digits.match(/.{8}/g).map((byte) => parseInt(byte, 2)) : null;
    }
    let number;
    if (type === 'minutes') {
        const match = /^\s*(\d{1,2}):(\d\d)\s*$/.exec(text);
        number = match && Number(match[1]) < 24 && Number(match[2]) < 60 ? Number(match[1]) * 60 + Number(match[2]) : null;
    } else if (type === 'bool') number = { true: 1, false: 0, 1: 1, 0: 0 }[text.trim().toLowerCase()] ?? null;
    else if (definition.group === 'date') number = parseDate(text, definition.zoned);
    else number = parseNumber(text, field);
    if (number === null) return null;
    if (!bits) return encodeWhole(type, number, length);
    const raw = toRaw(type, number);
    if (raw === null || !Number.isInteger(raw) || raw < 0 || raw >= 2 ** bits[1]) return null;
    const next = [...old];
    for (let i = 0; i < bits[1]; i++) {
        const at = bits[0] + i;
        const mask = 1 << (lsb ? at & 7 : 7 - (at & 7));
        const bit = Math.floor(raw / 2 ** (lsb ? i : bits[1] - 1 - i)) % 2;
        next[at >> 3] = bit ? next[at >> 3] | mask : next[at >> 3] & ~mask;
    }
    return next;
}

/** Text to start from when editing: the plain value, without the unit or the name a script or template gives it. */
export const editableText = (dump, { start, end, type, bits, lsb, scale }) => readField(dump, { start, end, type, bits, lsb, scale })?.text ?? '';

/** Start of the 16 bytes that are compared to find copies. */
const chunkOf = (at) => at & ~15;

/** Groups of chunks with the same content, by chunk. */
function copyGroups(fields) {
    const roots = new Map();
    for (const { start, refs, role } of fields) {
        const copy = refs.find(({ kind, inverted }) => kind === 'copyOf' && !inverted);
        // The second number of a value block belongs to its own block.
        if (!copy || role === 'valueCopy' || chunkOf(copy.start) === chunkOf(start)) continue;
        roots.set(chunkOf(start), chunkOf(copy.start));
    }
    return (chunk) => {
        const root = roots.get(chunk) ?? chunk;
        return [root, ...[...roots].filter(([, other]) => other === root).map(([other]) => other)].filter((other) => other !== chunk);
    };
}

/**
 * Writes a value into a field, then brings along what depends on it: the copies inside a value block, the backup
 * of the block, and every checksum whose rule is known and that was right before.
 * @param {Object} program Analysis of the dump
 * @param {{follow?: boolean}} [options] `follow` set to false writes only the bytes of the field
 * @returns {{dump: Object, copies: number[], checksums: Object[]}} The changed dump, one undo step ahead of the
 *   given one, the blocks of 16 bytes and the checksums that followed
 */
export function writeField(dump, field, text, { fields }, { follow = true } = {}) {
    const values = encodeField(dump, field, text);
    if (!values) throw new DumpError('invalidValue', text.slice(0, 40));
    let next = setBytes(dump, field.start, values, follow);
    const copies = new Set();
    const checksums = [];
    if (follow) {
        const copiesOf = copyGroups(fields);
        values.forEach((_, i) => {
            const at = field.start + i;
            const chunk = chunkOf(at);
            for (const other of copiesOf(chunk)) {
                const target = other + (at - chunk);
                if (next.bytes[target] === next.bytes[at]) continue;
                next = setBytes(next, target, [next.bytes[at]]);
                copies.add(other);
            }
        });
        // One checksum can cover another: go on until nothing changes, but never in circles.
        const open = fields.filter(({ start, refs }) => start !== field.start && refs.some(({ kind, valid }) => kind === 'covers' && valid));
        for (let turn = 0; turn < 3; turn++) {
            let isStable = true;
            for (const target of open) {
                const { algorithm, start, end, withUid, offset } = target.refs.find(({ kind }) => kind === 'covers');
                const rule = CHECKSUMS.find(({ id }) => id === algorithm);
                if (!rule || !isKnown(next.known, start, end)) continue;
                const uid = withUid ? getUid(next) : null;
                const sum = rule.compute(uid ? Uint8Array.from([...uid, ...next.bytes.subarray(start, end)]) : next.bytes.subarray(start, end), offset);
                const bytes = toBytes(sum, rule.width, target.type.endsWith('le') || rule.width === 1);
                if (bytes.every((byte, i) => next.bytes[target.start + i] === byte)) {
                    // The directory's was already updated with the byte.
                    if (bytes.some((byte, i) => dump.bytes[target.start + i] !== byte) && !checksums.includes(target)) checksums.push(target);
                    continue;
                }
                next = setBytes(next, target.start, bytes, false);
                if (!checksums.includes(target)) checksums.push(target);
                isStable = false;
            }
            if (isStable) break;
        }
    }
    return { dump: { ...next, previous: dump }, copies: [...copies], checksums };
}
