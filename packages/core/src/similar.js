import { readField } from './decoders';
import { unitNumber, unitSize } from './dump';

/** Roles fixed by the chip or by a rule of the card: a definition of the user does not carry over to them. */
const FIXED = new Set(['checksum', 'uidCopy', 'padding', 'valueInverted', 'valueAddress', 'masked', 'pointer']);

/**
 * Places where a field the user defined probably means the same, because of where they are, never because of their
 * value: the same place in the other blocks laid out like its own, as the entries of a log or the records of a list,
 * and its copies. Nothing is changed: the user picks which of them to define.
 * @param {Object} field The user's field, as it is in `fields`
 * @param {Object[]} fields Every field of the analysis
 * @returns {{start: number, end: number, unit: number, number: number, reason: 'layout'|'copy', name: string, text: string|null}[]}
 *   Closest first. `name` is a name for it from the field's own, `text` its value read as the field says
 */
export function findSimilar(dump, fields, field) {
    const size = unitSize(dump);
    const unit = Math.floor(field.start / size);
    if (Math.floor((field.end - 1) / size) !== unit) return [];
    const offset = field.start - unit * size;
    const length = field.end - field.start;
    const inUnit = (other, at) => other.start >= at * size && other.end <= (at + 1) * size;
    // The other fields of a block, by their place in it: they tell its layout.
    const layoutOf = (at, skip) => fields.filter((other) => inUnit(other, at) && !skip(other)).map((other) => `${other.start - at * size}:${other.end - other.start}:${other.type}:${other.bits ?? ''}`).sort().join('|');
    const own = layoutOf(unit, (other) => other === field);
    const found = [];
    const base = field.name.replace(/_\d+[a-z]?$/, '') || field.name;
    const canTake = (other) => other && other.source !== 'user' && other.source !== 'spec' && !FIXED.has(other.role) && !other.bits === !field.bits;
    if (own) {
        for (let at = 0; at < dump.bytes.length / size; at++) {
            if (at === unit) continue;
            const [from, to] = [at * size + offset, at * size + offset + length];
            // The analysis may have cut the place in pieces, such as a small number and the zero before it.
            const inside = fields.filter((other) => other.start < to && other.end > from);
            if (!inside.length || inside.some((other) => other.start < from || other.end > to || !(canTake(other) || (other.role === 'padding' && other.source === 'auto')))) continue;
            if (layoutOf(at, (other) => inside.includes(other)) !== own) continue;
            found.push({ start: from, end: to, unit: at, reason: 'layout' });
        }
    }
    // Copies, either way round
    for (const other of fields) {
        const isCopy = other.refs?.some(({ kind, start }) => kind === 'copyOf' && start === field.start) || field.refs?.some(({ kind, start }) => kind === 'copyOf' && start === other.start);
        if (other === field || !isCopy || other.end - other.start !== length || !canTake(other) || found.some(({ start }) => start === other.start)) continue;
        found.push({ start: other.start, end: other.end, unit: Math.floor(other.start / size), reason: 'copy' });
    }
    const definition = Object.fromEntries(['type', 'bits', 'lsb', 'scale', 'unit', 'values'].filter((key) => field[key] !== undefined).map((key) => [key, field[key]]));
    return found.sort((a, b) => Math.abs(a.unit - unit) - Math.abs(b.unit - unit) || a.unit - b.unit).map((place) => {
        const number = unitNumber(dump, place.unit);
        return { ...place, number, name: place.reason === 'copy' ? `${base}_copy_${number}` : `${base}_${number}`, text: readField(dump, { ...definition, start: place.start, end: place.end })?.text ?? null };
    });
}
