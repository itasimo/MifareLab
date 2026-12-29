import { CHECKSUMS, storedChecksum } from './checksums';
import { readField } from './decoders';
import { getUid } from './dump';

/**
 * The functions of the decompiled view: their code, what their arguments are in one call, and each step of the call on
 * the bytes of the card, to watch it run.
 */

const hex = (value, width = 1) => `0x${(value >>> 0).toString(16).toUpperCase().padStart(width * 2, '0')}`;
const C_TYPE = { 1: 'uint8_t', 2: 'uint16_t' };

/** C code of a checksum, written from its rule. */
function checksumSource(rule) {
    const t = C_TYPE[rule.width];
    const family = familyOf(rule);
    if (family === 'crc') {
        const { width, poly, init = 0, reflected = false, xorout = 0 } = rule.crc;
        const top = hex(1 << (width - 1), rule.width);
        const low = hex(reflect(poly, width), rule.width);
        return [
            `${t} ${rule.id}(const uint8_t *data, int length) {`,
            `    ${t} crc = ${hex(init, rule.width)};`,
            '    for (int i = 0; i < length; i++) {',
            reflected || width === 8 ? '        crc ^= data[i];' : '        crc ^= data[i] << 8;',
            '        for (int bit = 0; bit < 8; bit++)',
            reflected ? `            crc = crc & 1 ? (crc >> 1) ^ ${low} : crc >> 1;` : `            crc = crc & ${top} ? (crc << 1) ^ ${hex(poly, rule.width)} : crc << 1;`,
            '    }',
            xorout ? `    return crc ^ ${hex(xorout, rule.width)};` : '    return crc;',
            '}',
        ];
    }
    const step = { xor: 'check ^= data[i];', sum: 'check += data[i];', nibbles: 'check += (data[i] >> 4) + (data[i] & 0x0F);' }[family];
    const last = rule.id.endsWith('_inv') ? 'return check ^ 0xFF;' : rule.id.endsWith('_neg') ? 'return -check;' : 'return check;';
    return [
        `uint8_t ${rule.id}(const uint8_t *data, int length, int address) {`,
        '    uint8_t check = address;',
        '    for (int i = 0; i < length; i++)',
        `        ${step}`,
        `    ${last}`,
        '}',
    ];
}

const SOURCES = {
    reverse: [
        'void reverse(uint8_t *out, const uint8_t *uid, int length) {',
        '    for (int i = 0; i < length; i++)',
        '        out[i] = uid[length - 1 - i];',
        '}',
    ],
    days_since: [
        'uint16_t days_since(int year, date day) {',
        '    return day - date(year, 1, 1);',
        '}',
    ],
};

function reflect(value, width) {
    let out = 0;
    for (let i = 0; i < width; i++) if (value & (1 << i)) out |= 1 << (width - 1 - i);
    return out;
}

const familyOf = (rule) => (rule.crc ? 'crc' : rule.id.replace(/8(_inv|_neg)?$/, ''));
const variantOf = (id) => (id.endsWith('_inv') ? 'inv' : id.endsWith('_neg') ? 'neg' : null);

/**
 * Everything about one call of the decompiled view.
 * @param {Object} call The `call` of a token: `id`, the `field` it gives (`start`, `end`, `type`) and its arguments: for a
 *   checksum the `start` and `end` of the data, `offset` and `withUid`; for a day count the `epoch` and the `date` field
 * @returns {{id: string, family: string, variant: string|null, source: string[], args: {name: string, value: string, bytes?: number[]}[],
 *   bytes: number[], steps: {index: number|null, value: string, text: string}[], result: string, stored: string|null, matches: boolean|null}|null}
 *   `steps` go one by one through `bytes`, with what the function holds after each; `index` is null before the first
 *   and after the last
 */
export function explainCall(dump, call) {
    if (call.id === 'reverse') return explainReverse(dump, call);
    if (call.id === 'days_since') return explainDays(dump, call);
    const rule = CHECKSUMS.find(({ id }) => id === call.id);
    return rule ? explainChecksum(dump, call, rule) : null;
}

function explainChecksum(dump, call, rule) {
    const family = familyOf(rule);
    const uid = call.withUid ? getUid(dump) : null;
    if (call.withUid && !uid) return null;
    const data = [...dump.bytes.subarray(call.start, call.end)];
    const bytes = [...(uid ?? []), ...data];
    const offset = call.offset ?? 0;
    const width = rule.width;
    const steps = [];
    let value;
    if (family === 'crc') {
        const { init = 0, xorout = 0 } = rule.crc;
        value = init;
        steps.push({ index: null, value: hex(value, width), text: `crc = ${hex(init, width)}` });
        bytes.forEach((byte, i) => {
            const before = value;
            value = rule.compute(bytes.slice(0, i + 1)) ^ xorout;
            steps.push({ index: i, value: hex(value, width), text: `crc(${hex(before, width)}, ${hex(byte)}) = ${hex(value, width)}` });
        });
        if (xorout) {
            value ^= xorout;
            steps.push({ index: null, value: hex(value, width), text: `crc ^ ${hex(xorout, width)} = ${hex(value, width)}` });
        }
    } else {
        value = offset & 0xff;
        steps.push({ index: null, value: hex(value), text: `check = ${offset < 0 ? `-${hex(-offset)}` : hex(offset)}` });
        bytes.forEach((byte, i) => {
            const before = value;
            if (family === 'xor') value ^= byte;
            else if (family === 'sum') value = (value + byte) & 0xff;
            else value = (value + (byte >> 4) + (byte & 15)) & 0xff;
            const op = family === 'xor' ? `${hex(before)} ^ ${hex(byte)}` : family === 'sum' ? `${hex(before)} + ${hex(byte)}` : `${hex(before)} + ${byte >> 4} + ${byte & 15}`;
            steps.push({ index: i, value: hex(value), text: `${op} = ${hex(value)}` });
        });
        const variant = variantOf(rule.id);
        if (variant) {
            const before = value;
            value = variant === 'inv' ? value ^ 0xff : -value & 0xff;
            steps.push({ index: null, value: hex(value), text: variant === 'inv' ? `${hex(before)} ^ 0xFF = ${hex(value)}` : `-${hex(before)} = ${hex(value)}` });
        }
    }
    const result = rule.compute(Uint8Array.from(bytes), offset);
    const stored = storedChecksum(dump.bytes, call.field.start, width, call.field.type.endsWith('le') ? 'le' : 'be');
    const args = [
        ...(uid ? [{ name: 'uid', value: [...uid].map((byte) => hex(byte).slice(2)).join(' ') }] : []),
        { name: 'data', value: data.slice(0, 16).map((byte) => hex(byte).slice(2)).join(' ') + (data.length > 16 ? ' …' : '') },
        { name: 'length', value: String(data.length) },
        ...(family === 'crc' ? [] : [{ name: 'address', value: offset < 0 ? `-${hex(-offset)}` : hex(offset) }]),
    ];
    return { id: rule.id, family, variant: variantOf(rule.id), source: checksumSource(rule), args, bytes, steps, result: hex(result, width), stored: hex(stored, width), matches: result === stored };
}

function explainReverse(dump, call) {
    const uid = getUid(dump);
    if (!uid) return null;
    const out = [...uid].reverse();
    const steps = [{ index: null, value: '', text: '' }, ...out.map((byte, i) => ({ index: uid.length - 1 - i, value: out.slice(0, i + 1).map((b) => hex(b).slice(2)).join(' '), text: `out[${i}] = uid[${uid.length - 1 - i}] = ${hex(byte)}` }))];
    const stored = [...dump.bytes.subarray(call.field.start, call.field.end)];
    const text = (list) => list.map((byte) => hex(byte).slice(2)).join(' ');
    return { id: 'reverse', family: 'reverse', variant: null, source: SOURCES.reverse, args: [{ name: 'uid', value: text(uid) }, { name: 'length', value: String(uid.length) }], bytes: [...uid], steps, result: text(out), stored: text(stored), matches: text(out) === text(stored) };
}

function explainDays(dump, call) {
    const date = readField(dump, call.date);
    const day = date?.text?.slice(0, 10);
    if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    const to = Date.parse(`${day}T00:00:00Z`);
    const from = Date.UTC(call.epoch, 0, 1);
    const days = Math.round((to - from) / 86400000);
    const steps = [{ index: null, value: '0', text: `${call.epoch}-01-01` }];
    // A year at a time, then the days of the last one
    const last = Number(day.slice(0, 4));
    const years = last - call.epoch;
    const stride = Math.max(1, Math.ceil(years / 12));
    for (let year = call.epoch + stride; year <= last; year += stride) {
        const at = Math.round((Date.UTC(year, 0, 1) - from) / 86400000);
        steps.push({ index: null, value: String(at), text: `${year}-01-01` });
    }
    steps.push({ index: null, value: String(days), text: day });
    const stored = readField(dump, call.field)?.number ?? null;
    return { id: 'days_since', family: 'days', variant: null, source: SOURCES.days_since, args: [{ name: 'year', value: String(call.epoch) }, { name: 'day', value: day }], bytes: [], steps, result: String(days), stored: stored === null ? null : String(stored), matches: stored === null ? null : stored === days };
}
