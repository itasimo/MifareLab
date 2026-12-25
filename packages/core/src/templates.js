import { DumpError, isKnown } from './bytes';
import { TYPES, fits, isType } from './decoders';
import { FAMILIES } from './cards';
import { decodeMad } from './mad';
import { overlap, toIdentifier } from './structure';

/**
 * Templates describe the fields of a kind of card once, for every dump of it. In the file, places are written as
 * a block (or page) and an offset, which is how people talk about cards.
 */

const KIND = 'mifarelab-template';
const VERSION = 1;
export const TEMPLATE_EXTENSION = 'mltemplate';

const fail = (detail) => { throw new DumpError('invalidTemplate', detail); };
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isIndex = (value, limit) => Number.isInteger(value) && value >= 0 && value < limit;
const MAX_FIELDS = 2000;
const MAX_BYTES = 4096;

/** Checks a field from outside the app and keeps only what the app knows. */
export function cleanField(raw, size) {
    if (!isObject(raw)) fail('field');
    const name = typeof raw.name === 'string' ? toIdentifier(raw.name).slice(0, 40) : '';
    const start = 'start' in raw ? raw.start : raw.block * size + (raw.offset ?? 0);
    const end = 'end' in raw ? raw.end : start + raw.length;
    if (!name || !isIndex(start, MAX_BYTES) || !Number.isInteger(end) || end <= start || end > MAX_BYTES) fail(name || 'field');
    if (!isType(raw.type)) fail(`${name}: ${raw.type}`);
    const field = { start, end, name, type: raw.type };
    if (raw.bits !== undefined) {
        const [from, length] = Array.isArray(raw.bits) ? raw.bits : [];
        if (!isIndex(from, 8) || !Number.isInteger(length) || length < 1 || length > 32 || from + length > (end - start) * 8 || from + length <= (end - start - 1) * 8 || !(TYPES[raw.type].from || TYPES[raw.type].group === 'number')) fail(`${name}: bits`);
        field.bits = [from, length];
        if (raw.lsb === true) field.lsb = true;
    } else if (!fits(raw.type, end - start)) fail(`${name}: ${raw.type}`);
    if (Number.isFinite(raw.scale) && raw.scale > 1) field.scale = raw.scale;
    for (const key of ['unit', 'comment']) if (typeof raw[key] === 'string' && raw[key].trim()) field[key] = raw[key].trim().slice(0, 200);
    if (isObject(raw.values)) field.values = Object.fromEntries(Object.entries(raw.values).filter(([number, text]) => /^-?\d+$/.test(number) && typeof text === 'string').slice(0, 256));
    return field;
}

/** Bytes of the blocks that a template counts in. It holds for every card of the family. */
const sizeOf = (family) => FAMILIES.get(family).unitSize;

/** @returns {Object} Template read from the text of a file */
export function parseTemplate(text) {
    let raw;
    try {
        raw = JSON.parse(text);
    } catch {
        fail('JSON');
    }
    if (!isObject(raw) || raw.kind !== KIND) fail('kind');
    if (raw.version > VERSION) fail(`version ${raw.version}`);
    if (!FAMILIES.has(raw.family)) fail('family');
    if (typeof raw.name !== 'string' || !raw.name.trim()) fail('name');
    if (!Array.isArray(raw.fields) || !raw.fields.length || raw.fields.length > MAX_FIELDS) fail('fields');
    const size = sizeOf(raw.family);
    const fields = raw.fields.map((field) => cleanField(field, size));
    fields.forEach((field, i) => { if (fields.slice(0, i).some((other) => overlap(other, field))) fail(field.name); });
    const match = (Array.isArray(raw.match) ? raw.match : []).map((rule) => {
        if (isIndex(rule?.sector, 40) && /^[0-9a-f]{4}$/i.test(rule.aid)) return { sector: rule.sector, aid: rule.aid.toUpperCase() };
        if (isIndex(rule?.block, 256) && isIndex(rule.offset ?? 0, size) && typeof rule.hex === 'string') return { block: rule.block, offset: rule.offset ?? 0, hex: hexText(rule.hex) };
        return fail('match');
    });
    return { name: raw.name.trim().slice(0, 80), family: raw.family, match, fields };
}

const hexText = (text) => {
    if (!/^(?:[0-9a-f]{2})+$/i.test(text)) fail('match');
    return text.toUpperCase();
};

/** Text of a template file. */
export function serializeTemplate({ name, family, match, fields }) {
    const size = sizeOf(family);
    return `${JSON.stringify({
        kind: KIND, version: VERSION, name, family, match,
        fields: fields.map(({ start, end, ...field }) => ({ block: Math.floor(start / size), offset: start % size, length: end - start, ...field })),
    }, null, 2)}\n`;
}

/** Whether a dump is of the kind a template describes. One without rules never applies by itself. */
export function matchesTemplate(dump, { family, match }) {
    if (family !== dump.family || !match.length) return false;
    const mad = match.some(({ aid }) => aid) ? decodeMad(dump) : null;
    return match.every((rule) => {
        if (rule.aid) return mad?.sectors.some(({ sector, aid }) => sector === rule.sector && aid === parseInt(rule.aid, 16));
        const start = rule.block * sizeOf(family) + rule.offset;
        const bytes = rule.hex.match(/../g).map((pair) => parseInt(pair, 16));
        return isKnown(dump.known, start, start + bytes.length) && start + bytes.length <= dump.bytes.length && bytes.every((byte, i) => dump.bytes[start + i] === byte);
    });
}

/** The template that fits a dump best: the one with most rules. */
export const findTemplate = (dump, templates) => templates.filter((template) => matchesTemplate(dump, template)).sort((a, b) => b.match.length - a.match.length)[0] ?? null;

/**
 * Makes a template from the analysis of a dump: the user's fields and those that are more than a guess.
 * It will recognize cards by their application directory or, without one, by their fixed texts.
 */
export function createTemplate(name, dump, { fields }, siblings = []) {
    const size = sizeOf(dump.family);
    const own = fields.filter(({ source, trust, role }) => ['user', 'plugin', 'template'].includes(source) || (source === 'auto' && trust !== 'guess' && !['padding', 'dense', 'ndef'].includes(role)));
    const mad = decodeMad(dump);
    let match = (mad?.sectors ?? []).filter(({ status }) => !status).map(({ sector, aid }) => ({ sector, aid: aid.toString(16).toUpperCase().padStart(4, '0') }));
    if (!match.length) {
        const fixed = own.filter(({ start, end, type }) => type === 'text' && isKnown(dump.known, start, end) && siblings.every(({ bytes }) => bytes.subarray(start, end).join() === dump.bytes.subarray(start, end).join()));
        // Digits are what differs between cards.
        match = fixed.map(({ start, end }) => ({ start, text: /^[^\d]{4,}/.exec(new TextDecoder('latin1').decode(dump.bytes.subarray(start, end)).replace(/\0.*$/s, ''))?.[0] })).filter(({ text }) => text).slice(0, 2)
            .map(({ start, text }) => ({ block: Math.floor(start / size), offset: start % size, hex: Array.from(text, (char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('').toUpperCase() }));
    }
    const keep = ['start', 'end', 'name', 'type', 'bits', 'lsb', 'scale', 'unit', 'values', 'comment'];
    return { name, family: dump.family, match, fields: own.map((field) => Object.fromEntries(keep.filter((key) => field[key] !== undefined).map((key) => [key, field[key]]))) };
}
