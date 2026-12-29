import { toHex } from './bytes';
import { blocksIn, firstBlockOf, isTrailer } from './classic';
import { TYPES, readField } from './decoders';
import { getSections, unitSize } from './dump';
import { rulesOf } from './rules';

/**
 * Writes the analysis of a dump as C-like code: one structure per sector, one line per field.
 * Identifiers are the same in every language of the app.
 * @returns {{indent: number, fields: string[], tokens: {text: string, kind: string, field?: string}[]}[]} Lines. `kind` is
 *   keyword, type, name, number, string, comment, call, plain, or in the rules attribute, keyA, keyB, never and
 *   warning; `field` is the ID of the field a token stands for, and `call`, on a function, what `explainCall` needs
 */
export function decompile(dump, { fields, records }) {
    const lines = [];
    const push = (indent, tokens, ids = []) => lines.push({ indent, tokens: tokens.filter(({ text }) => text), fields: ids });
    const byStart = new Map(fields.map((field) => [field.start, field]));
    const nameAt = (start) => {
        const field = byStart.get(start) ?? fields.find((candidate) => candidate.start <= start && candidate.end > start);
        return field ? { text: field.name, kind: 'name', field: field.id } : { text: `0x${start.toString(16)}`, kind: 'number' };
    };
    const context = { dump, nameAt, fieldAt: (start) => byStart.get(start), uidName: () => nameAt(0) };
    const size = unitSize(dump);
    const recordOf = new Map(records.flatMap((record) => record.units.map((unit) => [unit, record])));

    push(0, [comment(`// ${dump.name ?? dump.card.name}`)]);
    push(0, [comment(`// ${dump.card.name}, ${dump.bytes.length} bytes`)]);
    for (const { name, units: [unit] } of records) {
        push(0, []);
        push(0, [keyword('struct'), plain(' '), type(name), plain(' {')]);
        const start = unit * size;
        for (const field of inRange(fields, start, start + 16)) {
            if (field.role === 'padding') push(1, [type('byte'), plain(` _[${field.end - field.start}];`)]);
            else push(1, [...declaration(field, memberName(field)), plain(';')]);
        }
        push(0, [plain('};')]);
    }

    const sections = getSections(dump);
    for (let i = 0; i < sections.length; i++) {
        const { sector, first, count } = sections[i];
        push(0, []);
        // Sectors without data that share the same trailer are told in one line.
        const plainKey = emptyKey(dump, sections[i], fields);
        if (plainKey !== null) {
            let last = i;
            while (last + 1 < sections.length && emptyKey(dump, sections[last + 1], fields) === plainKey) last++;
            const trailer = fields.filter(({ start }) => start >= (first + count - 1) * 16 && start < (first + count) * 16);
            push(0, attribute(rulesOf(dump, first)));
            push(0, attribute(rulesOf(dump, first + count - 1)));
            push(0, [keyword('struct'), plain(' '), type(last > i ? `sector_${sector}_to_${sections[last].sector}` : `sector_${sector}`), plain(' { '), type('trailer_t'), plain(' trailer = { '), ...trailerTokens(dump, trailer), plain(' }; };  '), comment('// empty')], trailer.map(({ id }) => id));
            i = last;
            continue;
        }
        const inside = inRange(fields, first * size, (first + count) * size);
        const isValue = (unit) => inside.some(({ role, start }) => role === 'value' && Math.floor(start / size) === unit);
        // Rules shared by every data block are written once, above the sector.
        const dataUnits = Array.from({ length: count }, (_, k) => first + k).filter((unit) => sector !== null && !isTrailer(unit));
        const isShared = dataUnits.length > 0 && new Set(dataUnits.map((unit) => ruleKey(rulesOf(dump, unit)))).size === 1;
        if (isShared) push(0, attribute(rulesOf(dump, first), dataUnits.some(isValue)));
        push(0, [keyword('struct'), plain(' '), type(sector === null ? 'memory' : `sector_${sector}`), plain(' {')]);
        let written = isShared ? 'shared' : null;
        /** Writes the rules of a field when they differ from those above it. */
        const describeRules = ({ start, end }) => {
            const unit = Math.floor(start / size);
            if (sector !== null && isTrailer(unit)) return push(1, attribute(rulesOf(dump, unit)));
            if (written === 'shared') return undefined;
            // An Ultralight field can run over pages with different rules.
            const parts = [];
            for (let page = unit; page * size < end; page++) {
                const rules = rulesOf(dump, page);
                const key = ruleKey(rules, isValue(page));
                if (parts.at(-1)?.key === key) parts.at(-1).last = page;
                else parts.push({ key, rules, page, last: page });
            }
            if (parts.length === 1 && parts[0].key === written) return undefined;
            for (const { rules, page, last } of parts) {
                const range = parts.length > 1 ? [comment(`  // ${page === last ? `${dump.card.unit} ${page}` : `${dump.card.unit}s ${page}-${last}`}`)] : [];
                const tokens = attribute(rules, isValue(page));
                if (tokens.length) push(1, [...tokens, ...range]);
            }
            written = parts.at(-1).key;
            return undefined;
        };
        const done = new Set();
        for (const field of inside) {
            if (done.has(field)) continue;
            describeRules(field);
            const unit = Math.floor(field.start / size);
            const record = recordOf.get(unit);
            if (record) {
                const members = inRange(inside, unit * size, unit * size + 16);
                members.forEach((member) => done.add(member));
                const shown = members.filter(({ role }) => role !== 'padding');
                push(1, [type(record.name), plain(' '), { text: `entry_${unit}`, kind: 'name', field: shown[0].id }, plain(' = { '), ...join(shown.map((member) => value(member, context))), plain(' };')], members.map(({ id }) => id));
            } else if (field.role === 'keyA') {
                const trailer = inside.filter(({ start }) => start >= field.start);
                trailer.forEach((member) => done.add(member));
                push(1, [type('trailer_t'), plain(' trailer = { '), ...trailerTokens(dump, trailer), plain(' };')], trailer.map(({ id }) => id));
            } else if (field.role === 'value') {
                const block = inside.filter(({ start, role }) => start >= field.start && start < field.start + 16 && role?.startsWith('value'));
                block.forEach((member) => done.add(member));
                push(1, [type('value_t'), plain(' '), name(field), plain(' = '), ...value(field, context), plain(';')], block.map(({ id }) => id));
            } else if (field.role === 'madUnused' || (field.role === 'madEntry' && !readField(dump, field)?.number)) {
                const free = [field];
                for (const other of inside.slice(inside.indexOf(field) + 1)) {
                    if (other.role !== 'madUnused' && (other.role !== 'madEntry' || readField(dump, other)?.number)) break;
                    free.push(other);
                    done.add(other);
                }
                push(1, [comment(`// ${free.length} free directory entries`)], free.map(({ id }) => id));
            } else if (field.role === 'padding') {
                // Zeros over several blocks are one gap, and so are the ones of blocks never written.
                const gap = [field];
                const filler = dump.bytes[field.start];
                for (const other of inside.slice(inside.indexOf(field) + 1)) {
                    if (other.role !== 'padding' || dump.bytes[other.start] !== filler || other.start !== gap.at(-1).end || (!isShared && ruleKey(rulesOf(dump, Math.floor(other.start / size))) !== ruleKey(rulesOf(dump, Math.floor(field.start / size))))) break;
                    gap.push(other);
                    done.add(other);
                }
                push(1, [comment(`// ${gap.at(-1).end - field.start} ${filler ? toHex(filler) : 'zero'} bytes`)], gap.map(({ id }) => id));
            } else {
                push(1, [...declaration(field, name(field)), plain(' = '), ...value(field, context), plain(';'), ...note(field)], [field.id]);
            }
        }
        push(0, [plain('};')]);
    }
    return lines;
}

const token = (kind) => (text) => ({ text, kind });
const [plain, keyword, type, number, string, comment, call] = ['plain', 'keyword', 'type', 'number', 'string', 'comment', 'call'].map(token);
const name = (field) => ({ text: field.name, kind: 'name', field: field.id });
const inRange = (fields, start, end) => fields.filter((field) => field.start >= start && field.start < end);
const join = (groups) => groups.flatMap((group, i) => (i ? [plain(', '), ...group] : group));

/** Inside a structure, names lose the block number: "date_8" is just "date". */
const memberName = (field) => ({ text: field.name.replace(/_\d+([a-z]?)$/, (_, letter) => (letter ? `_${letter}` : '')), kind: 'name', field: field.id });

function declaration(field, nameToken) {
    const { type: id, bits, start, end } = field;
    const { c, size, group } = TYPES[id];
    const isUndefined = field.source === 'auto' && field.role === 'unknown';
    const label = isUndefined ? 'undefined' : c;
    const length = end - start;
    const isArray = !bits && size === null && (group !== 'number' || length > 1);
    return [type(label), plain(' '), nameToken, ...(bits ? [plain(' : '), number(String(bits[1]))] : isArray && length > 1 ? [plain('['), number(String(length)), plain(']')] : [])];
}

/** What a field holds: its value, or how it follows from others. */
function value(field, { dump, nameAt, fieldAt, uidName }) {
    const gives = { start: field.start, end: field.end, type: field.type };
    const covers = field.refs.find(({ kind }) => kind === 'covers');
    if (covers) {
        const fn = { id: covers.algorithm, field: gives, start: covers.start, end: covers.end, offset: covers.offset ?? 0, withUid: Boolean(covers.withUid) };
        return [{ ...call(covers.algorithm), call: fn }, plain('('), ...(covers.withUid ? [uidName(), plain(', ')] : []), plain('&'), nameAt(covers.start), plain(', '), number(String(covers.end - covers.start)), ...(covers.offset ? [plain(covers.offset < 0 ? ', -' : ', '), number(`0x${Math.abs(covers.offset).toString(16).toUpperCase()}`)] : []), plain(')'), ...(covers.valid ? [] : [comment(' /* does not match */')])];
    }
    const newest = field.refs.find(({ kind }) => kind === 'pointsTo');
    const note = newest ? [comment(' /* newest entry: '), nameAt(newest.start), comment(' */')] : [];
    const mask = field.refs.find(({ kind, xor }) => kind === 'xorWith' || (kind === 'uid' && xor));
    if (mask) {
        const other = mask.kind === 'uid' ? (mask.reversed ? [call('reverse'), plain('('), uidName(), plain(')')] : [uidName()]) : [nameAt(mask.start)];
        return [number(field.opened), plain(' ^ '), ...other, ...note];
    }
    const days = field.refs.find(({ kind }) => kind === 'daysOf');
    if (days) {
        const date = fieldAt(days.start) ?? { start: days.start, end: days.end, type: 'hex' };
        return [{ ...call('days_since'), call: { id: 'days_since', field: gives, epoch: days.epoch, date: { start: date.start, end: date.end, type: date.type } } }, plain('('), number(String(days.epoch)), plain(', '), nameAt(days.start), plain(')')];
    }
    const copy = field.refs.find(({ kind }) => kind === 'copyOf');
    if (copy) return [nameAt(copy.start)];
    const uid = field.refs.find(({ kind }) => kind === 'uid');
    if (uid && field.role === 'uidCopy') return uid.reversed ? [{ ...call('reverse'), call: { id: 'reverse', field: gives } }, plain('('), uidName(), plain(')')] : [uidName()];
    const read = readField(dump, field);
    const { group } = TYPES[field.type];
    if (!read) return [comment('/* not read */')];
    if (group === 'text') return [string(`"${read.text}"`)];
    if (group === 'raw' && !field.bits) return [number(field.end - field.start > 1 ? `{ ${read.text} }` : `0x${read.text}`)];
    return [number(read.text), ...note];
}

function note(field) {
    if (field.comment) return [comment(`  // ${field.comment}`)];
    const sector = field.refs.find(({ kind }) => kind === 'sector');
    return sector ? [comment(`  // -> 0x${sector.start.toString(16).toUpperCase().padStart(3, '0')}`)] : [];
}

function trailerTokens(dump, trailer) {
    return join(trailer.map((field) => {
        const read = readField(dump, field);
        return [{ text: (read?.text ?? '--').replaceAll(' ', ''), kind: 'number', field: field.id }];
    }));
}

const ruleKey = (rules, isValue = true) => JSON.stringify(attribute(rules, isValue).map(({ text }) => text));

const who = { A: { text: 'A', kind: 'keyA' }, B: { text: 'B', kind: 'keyB' }, any: plain('any'), password: { text: 'password', kind: 'keyB' } };
/** Keys that allow an operation. "A|B" means that either is enough. */
const allowed = (keys) => (keys.length ? keys.flatMap((key, i) => (i ? [plain('|'), who[key]] : [who[key]])) : [{ text: 'never', kind: 'never' }]);

/** Rules as an attribute in front of a field, such as [[read: A|B, write: B]]. Only value blocks have inc and dec. */
function attribute(rules, isValue = false) {
    if (!rules) return [];
    if (rules.state === 'invalid') return [{ text: '[[invalid access bits]]', kind: 'warning' }];
    if (rules.state === 'unread') return [comment('[[access: not read]]')];
    const { ops, trailer } = rules;
    const list = trailer
        ? [['key A write', ops.keyAWrite], ['access read', ops.accessRead], ['access write', ops.accessWrite], ['key B read', ops.keyBRead], ['key B write', ops.keyBWrite]]
        : [['read', ops.read], ['write', ops.write], ...(isValue && ops.increment ? [['inc', ops.increment], ['dec', ops.decrement]] : [])];
    return [plain('[['), ...join(list.map(([label, keys]) => [plain(`${label}: `), ...allowed(keys)])), plain(']]')];
}

/** Trailer of a sector whose data blocks hold only zeros, or null when they hold something. */
function emptyKey(dump, { sector, first, count }, fields) {
    if (sector === null || sector === 0) return null;
    const start = firstBlockOf(sector) * 16;
    const end = start + (blocksIn(sector) - 1) * 16;
    const inside = inRange(fields, start, end);
    if (!inside.length || !inside.every(({ role, source }) => role === 'padding' && source === 'auto') || dump.known.subarray(start, end).includes(0)) return null;
    return `${count}:${dump.bytes.subarray(end, (first + count) * 16).join()}:${dump.known.subarray(end, end + 16).join()}`;
}

/** The code as plain text. */
export const codeText = (lines) => lines.map(({ indent, tokens }) => '    '.repeat(indent) + tokens.map(({ text }) => text).join('')).join('\n');
