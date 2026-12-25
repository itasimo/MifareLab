import { unitSize } from './dump';

/**
 * Who may do what with a block or page. On a Classic any one of the listed keys is enough: no operation needs both.
 * @returns {{state: 'ok'|'invalid'|'unread', trailer?: boolean, ops?: Object<string, string[]>}|null} `ops` lists for each
 *   operation the keys ('A', 'B'), 'any' or 'password' that allow it; an empty list means never. Null when no rule applies.
 */
export const rulesOf = (dump, unit) => dump.card.rulesOf(dump, unit);

/** Who a file can be looked at as. A password also allows what needs none. */
export const actorsOf = (dump) => dump.card.actorsOf(dump);

/** Operation that changes each part of a trailer. */
const TRAILER_WRITES = { keyA: 'keyAWrite', access: 'accessWrite', userByte: 'accessWrite', keyB: 'keyBWrite' };

/** Whether someone can change a field, or at least a part of it. */
export function canModify(dump, { start, end, role }, actor) {
    const size = unitSize(dump);
    for (let unit = Math.floor(start / size); unit * size < end; unit++) {
        const rules = rulesOf(dump, unit);
        if (rules?.state !== 'ok') continue;
        const operations = rules.trailer ? [TRAILER_WRITES[role]] : role?.startsWith('value') ? ['write', 'increment', 'decrement'] : ['write'];
        const allowed = operations.flatMap((operation) => rules.ops[operation] ?? []);
        if (allowed.includes(actor) || (actor === 'password' && allowed.includes('any'))) return true;
    }
    return false;
}
