import { toHex } from './bytes';
import { getValue, unitCount } from './dump';
import { isTrailer } from './classic';

/**
 * Looks for values in dumps of the same card taken at different moments.
 * Results are guesses: `findNumbers` checks numbers the user knows, `findChanges` explains what changed.
 */

const DAY = 86400;
/** Unix times from 2010 to 2040. Any wider, and unrelated bytes look like dates too often. */
const TIME_RANGE = [1262304000, 2208988800];
const MAX_DATE_GAP = 400 * DAY;
const MAX_STEP = 1000;

const readLittle = (bytes, at, width) => {
    let value = 0;
    for (let i = width - 1; i >= 0; i--) value = value * 256 + bytes[at + i];
    return value;
};
const readBig = (bytes, at, width) => {
    let value = 0;
    for (let i = 0; i < width; i++) value = value * 256 + bytes[at + i];
    return value;
};
const readBcd = (bytes, at, width) => {
    const text = Array.from(bytes.subarray(at, at + width), toHex).join('');
    return /^\d+$/.test(text) ? Number(text) : NaN;
};
const isKnownEverywhere = (dumps, start, end) => dumps.every(({ known }) => {
    for (let i = start; i < end; i++) if (!known[i]) return false;
    return true;
});
const changedAt = (dumps, i) => dumps.some(({ bytes }) => bytes[i] !== dumps[0].bytes[i]);

/**
 * Finds where a known number is stored.
 * @param {number[]} targets The number each dump should contain, in the order of `dumps`
 * @returns {{type: string, start: number, end: number}[]} `type` is little, big, bcd or ascii
 */
export function findNumbers(dumps, targets) {
    const [{ bytes: { length } }] = dumps;
    const found = new Map();
    const add = (type, start, end) => {
        // The same bytes match several widths: keep the widest one, by its low-order end.
        const key = `${type}:${type === 'little' ? start : end}`;
        const other = found.get(key);
        if (!other || end - start > other.end - other.start) found.set(key, { type, start, end });
    };
    const matches = (read, start, width, wanted) => dumps.every(({ bytes }, d) => read(bytes, start, width) === wanted[d]);
    for (let width = 1; width <= 4; width++) {
        const limit = 256 ** width;
        // Negative numbers are searched as two's complement.
        const wanted = targets.map((n) => (n < 0 ? n + limit : n));
        const fits = targets.every((n) => (n < 0 ? n >= -limit / 2 : n < limit));
        for (let start = 0; start + width <= length; start++) {
            if (!isKnownEverywhere(dumps, start, start + width)) continue;
            if (fits && matches(readLittle, start, width, wanted)) add('little', start, start + width);
            if (fits && width > 1 && matches(readBig, start, width, wanted)) add('big', start, start + width);
            // Below 10, a BCD byte is the same as a plain one.
            if (targets.some((n) => n > 9) && matches(readBcd, start, width, targets)) add('bcd', start, start + width);
        }
    }
    const texts = targets.map((n) => new TextEncoder().encode(String(n)));
    const [{ length: digits }] = texts;
    if (digits > 1 && texts.every((text) => text.length === digits)) {
        for (let start = 0; start + digits <= length; start++) {
            if (isKnownEverywhere(dumps, start, start + digits) && dumps.every(({ bytes }, d) => texts[d].every((c, i) => bytes[start + i] === c))) add('ascii', start, start + digits);
        }
    }
    return [...found.values()].sort((a, b) => a.start - b.start || b.end - a.end);
}

const reflect = (byte) => parseInt(byte.toString(2).padStart(8, '0').split('').reverse().join(''), 2);
const crc8 = (poly, init, reflected) => (data) => {
    const crc = data.reduce((value, byte) => {
        value ^= reflected ? reflect(byte) : byte;
        for (let i = 0; i < 8; i++) value = value & 0x80 ? ((value << 1) ^ poly) & 0xff : value << 1;
        return value;
    }, init);
    return reflected ? reflect(crc) : crc;
};
const crc16 = (poly, init, reflected, final = 0) => (data) => data.reduce((value, byte) => {
    if (reflected) {
        value ^= byte;
        for (let i = 0; i < 8; i++) value = value & 1 ? (value >> 1) ^ poly : value >> 1;
    } else {
        value ^= byte << 8;
        for (let i = 0; i < 8; i++) value = value & 0x8000 ? ((value << 1) ^ poly) & 0xffff : (value << 1) & 0xffff;
    }
    return value;
}, init) ^ final;

/** Checksums as [name, width in bytes, function]. */
const CHECKSUMS = [
    ['XOR', 1, (data) => data.reduce((a, b) => a ^ b, 0)],
    ['XOR (inverted)', 1, (data) => data.reduce((a, b) => a ^ b, 0xff)],
    ['Sum', 1, (data) => data.reduce((a, b) => (a + b) & 255, 0)],
    ['Sum (inverted)', 1, (data) => data.reduce((a, b) => (a + b) & 255, 0) ^ 0xff],
    ['Sum (negated)', 1, (data) => -data.reduce((a, b) => a + b, 0) & 0xff],
    ['CRC-8', 1, crc8(0x07, 0, false)],
    ['CRC-8 MAD', 1, crc8(0x1d, 0xc7, false)],
    ['CRC-8 Maxim', 1, crc8(0x31, 0, true)],
    ['CRC-16 CCITT', 2, crc16(0x1021, 0xffff, false)],
    ['CRC-16 XMODEM', 2, crc16(0x1021, 0, false)],
    ['CRC-A', 2, crc16(0x8408, 0x6363, true)],
    ['CRC-B', 2, crc16(0x8408, 0xffff, true, 0xffff)],
    ['CRC-16 Modbus', 2, crc16(0xa001, 0xffff, true)],
    ['CRC-16 ARC', 2, crc16(0xa001, 0, true)],
];

/**
 * Explains the bytes that differ between dumps.
 * @returns {{type: 'value'|'checksum'|'date'|'counter', start: number, end: number, values: (number|string)[], name?: string}[]}
 *   Best explanations first. `values` has one entry per dump.
 */
export function findChanges(dumps) {
    if (dumps.length < 2) return [];
    const [first] = dumps;
    // Ultralight pages are too small to hold data and its checksum, so four are taken together.
    const units = first.family === 'classic' ? unitCount(first) : Math.ceil(unitCount(first) / 4);
    const results = [];
    for (let unit = 0; unit < units; unit++) {
        const start = unit * 16;
        const end = Math.min(start + 16, first.bytes.length);
        if (first.family === 'classic' && (unit === 0 || isTrailer(unit))) continue;
        const changed = [];
        for (let i = first.family === 'classic' ? start : Math.max(start, 12); i < end; i++) if (changedAt(dumps, i) && isKnownEverywhere(dumps, i, i + 1)) changed.push(i);
        if (!changed.length) continue;
        const values = first.family === 'classic' ? dumps.map((dump) => getValue(dump, unit)?.value) : [];
        if (values.length && values.every((value) => value !== undefined)) {
            results.push({ type: 'value', start, end, values });
            continue;
        }
        const checksums = findChecksums(dumps, start, end, changed);
        const isChecksum = (i) => checksums.some((found) => i >= found.start && i < found.end);
        results.push(...checksums, ...findDates(dumps, start, end, changed), ...findCounters(dumps, changed.filter((i) => !isChecksum(i))));
    }
    const order = ['value', 'checksum', 'date', 'counter'];
    return results.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type) || a.start - b.start);
}

/** A checksum comes after the data it covers. A CRC may also be the first thing in the block, as in the MAD. */
function findChecksums(dumps, start, end, changed) {
    const results = [];
    for (let at = start; at < end; at++) {
        if (!changed.includes(at) && !changed.includes(at + 1)) continue;
        for (const [name, width, compute] of CHECKSUMS) {
            if (at + width > end || results.some((found) => found.start === at)) continue;
            const ranges = [[start, at]];
            // XORs and sums are symmetric: any byte would match the rest of its block.
            if (at === start && name.startsWith('CRC')) ranges.push([at + width, end]);
            for (const [from, to] of ranges) {
                // The covered data has to change, and one byte would be a copy rather than a checksum.
                if (to - from < 2 || !changed.some((i) => i >= from && i < to) || !isKnownEverywhere(dumps, from, to) || !isKnownEverywhere(dumps, at, at + width)) continue;
                const sums = dumps.map(({ bytes }) => compute(bytes.subarray(from, to)));
                if (sums.every((sum) => sum === sums[0])) continue;
                if ([readLittle, readBig].some((read) => dumps.every(({ bytes }, d) => read(bytes, at, width) === sums[d]))) {
                    results.push({ type: 'checksum', name, start: at, end: at + width, values: sums.map((sum) => sum.toString(16).toUpperCase().padStart(width * 2, '0')) });
                    break;
                }
            }
        }
    }
    return results;
}

/** Date encodings as [width, function that returns Unix seconds or NaN, whether it has a time]. */
const DATES = [
    [4, (bytes, at) => unixTime(readLittle(bytes, at, 4)), true],
    [4, (bytes, at) => unixTime(readBig(bytes, at, 4)), true],
    [4, (bytes, at) => calendar(bcd(bytes, at, 4), 0), false],
    [4, (bytes, at) => calendar(bcd(bytes, at, 4), 1), false],
    [3, (bytes, at) => calendar(bcd(bytes, at, 3), 0), false],
    [3, (bytes, at) => calendar(bcd(bytes, at, 3), 1), false],
];
const unixTime = (seconds) => (seconds >= TIME_RANGE[0] && seconds < TIME_RANGE[1] ? seconds : NaN);
const bcd = (bytes, at, width) => Array.from(bytes.subarray(at, at + width), toHex).join('');

/** Reads "YYYYMMDD" or "YYMMDD", or day first when `dayFirst` is set. */
function calendar(text, dayFirst) {
    if (!/^\d+$/.test(text)) return NaN;
    const yearDigits = text.length - 4;
    const year = Number(dayFirst ? text.slice(4) : text.slice(0, yearDigits)) + (yearDigits === 2 ? 2000 : 0);
    const month = Number(dayFirst ? text.slice(2, 4) : text.slice(yearDigits, yearDigits + 2));
    const day = Number(dayFirst ? text.slice(0, 2) : text.slice(yearDigits + 2));
    const date = new Date(Date.UTC(year, month - 1, day));
    const exists = date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
    return exists ? unixTime(date.getTime() / 1000) : NaN;
}

function findDates(dumps, start, end, changed) {
    const found = [];
    for (let at = start; at < end; at++) {
        for (const [width, read, hasTime] of DATES) {
            if (at + width > end || !changed.some((i) => i >= at && i < at + width) || !isKnownEverywhere(dumps, at, at + width)) continue;
            const times = dumps.map(({ bytes }) => read(bytes, at));
            const gap = Math.max(...times) - Math.min(...times);
            // A NaN makes the gap NaN, which fails this test too.
            if (!(gap <= MAX_DATE_GAP)) continue;
            const format = (time) => new Date(time * 1000).toISOString().slice(0, hasTime ? 16 : 10).replace('T', ' ');
            found.push({ gap, width, type: 'date', start: at, end: at + width, values: times.map(format) });
        }
    }
    // Shifted readings of one date overlap: keep the one that changed least.
    const kept = [];
    found.sort((a, b) => a.gap - b.gap || b.width - a.width);
    for (const { type, start: from, end: to, values } of found) {
        if (!kept.some((other) => from < other.end && other.start < to)) kept.push({ type, start: from, end: to, values });
    }
    return kept;
}

/** Runs of up to 4 changed bytes that moved by a small amount. */
function findCounters(dumps, changed) {
    const runs = [];
    for (const i of changed) {
        if (runs.at(-1)?.end === i) runs.at(-1).end++;
        else runs.push({ start: i, end: i + 1 });
    }
    return runs.filter(({ start, end }) => end - start <= 4).flatMap(({ start, end }) => {
        const readings = [readLittle, readBig].map((read) => dumps.map(({ bytes }) => read(bytes, start, end - start)));
        const step = (values) => Math.max(...values.slice(1).map((value, i) => Math.abs(value - values[i])));
        const [values] = readings.sort((a, b) => step(a) - step(b));
        return step(values) <= MAX_STEP ? [{ type: 'counter', start, end, values }] : [];
    });
}
