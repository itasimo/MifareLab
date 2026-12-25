import { getCardKey, getUid } from './dump';
import { isComparable } from './diff';
import { TYPES, readField } from './decoders';
import { analyze } from './structure';

/** Bytes that differ from the previous dump. */
const countChanges = (before, after) => after.bytes.reduce((count, byte, i) => count + (before.known[i] && after.known[i] && before.bytes[i] !== byte ? 1 : 0), 0);

/**
 * Follows the fields of one card through time.
 * @param {Object[]} dumps Dumps of the same card, oldest first
 * @returns {{program: Object, changes: (number|null)[], rows: {field: Object, values: (string|null)[], numbers: (number|null)[]}[]}}
 *   `changes` counts the bytes that differ from the dump before; `rows` has only the fields that change
 */
export function timeline(dumps, options = {}) {
    const last = dumps.at(-1);
    const program = analyze(last, { ...options, siblings: dumps });
    const changes = dumps.map((dump, i) => (i ? countChanges(dumps[i - 1], dump) : null));
    const rows = program.fields.filter(({ role, refs }) => !['valueInverted', 'valueCopy', 'valueAddress'].includes(role) && !refs.some(({ kind }) => kind === 'copyOf')).map((field) => {
        const reads = dumps.map((dump) => readField(dump, field));
        return { field, values: reads.map((read) => read?.text ?? null), numbers: reads.map((read) => (TYPES[field.type].group === 'number' ? read?.number ?? null : null)) };
    }).filter(({ values }) => new Set(values.filter((value) => value !== null)).size > 1);
    return { program, changes, rows };
}

/**
 * Compares many cards of the same system.
 * @returns {{kinds: ('fixed'|'uid'|'card'|'varying'|'unknown')[], counts: Object, cards: number}} For each byte: the same
 *   on all cards; equal to a byte of the UID; different between cards but steady on each; or changing on one card
 */
export function compareCards(dumps) {
    const comparable = dumps.filter((dump) => isComparable(dumps[0], dump));
    const byCard = Map.groupBy ? Map.groupBy(comparable, getCardKey) : comparable.reduce((map, dump) => map.set(getCardKey(dump), [...(map.get(getCardKey(dump)) ?? []), dump]), new Map());
    const cards = [...byCard.values()];
    const uids = cards.map(([dump]) => getUid(dump));
    const counts = { fixed: 0, uid: 0, card: 0, varying: 0, unknown: 0 };
    const kinds = Array.from(comparable[0].bytes, (_, i) => {
        const kind = classify(i);
        counts[kind]++;
        return kind;
    });
    function classify(i) {
        if (!comparable.every(({ known }) => known[i])) return 'unknown';
        const values = cards.map(([dump]) => dump.bytes[i]);
        if (cards.some((group) => group.some(({ bytes }) => bytes[i] !== group[0].bytes[i]))) return 'varying';
        if (values.every((value) => value === values[0])) return 'fixed';
        // With two cards, one byte in 256 matches by chance; three or more rule that out.
        const size = uids[0]?.length ?? 0;
        if (cards.length > 2 && uids.every((uid) => uid?.length === size)) {
            for (let at = 0; at < size; at++) if (values.every((value, card) => value === uids[card][at]) && new Set(values).size > 2) return 'uid';
        }
        return 'card';
    }
    return { kinds, counts, cards: cards.length };
}
