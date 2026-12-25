import { getSections, unitSize } from './dump';

/**
 * Who may do what with a block or page. On a Classic any one of the listed keys is enough: no operation needs both.
 * @returns {{state: 'ok'|'invalid'|'unread', trailer?: boolean, ops?: Object<string, string[]>}|null} `ops` lists for each
 *   operation the keys ('A', 'B'), 'any' or 'password' that allow it; an empty list means never. Null when no rule applies.
 */
export const rulesOf = (dump, unit) => dump.card.rulesOf(dump, unit);

/** Who a file can be looked at as. A password also allows what needs none. */
export const actorsOf = (dump) => dump.card.actorsOf(dump);

/**
 * The rules of the whole card in few rows: neighbours with the same ones go together, and so do equal sectors.
 * @returns {{sectors: number[]|null, first: number, last: number, trailer: boolean, state: string|null, ops?: Object, limit: string|null}[]}
 *   `first` and `last` count from the start of the sector, where there are sectors
 */
export function permissionTable(dump) {
    const parts = [];
    for (const { sector, first, count } of getSections(dump)) {
        const rows = [];
        for (let i = 0; i < count; i++) {
            const rules = rulesOf(dump, first + i);
            const limit = rules ? null : dump.card.limitOf(dump, first + i);
            if (!rules && !limit) continue;
            const row = { trailer: Boolean(rules?.trailer), state: rules?.state ?? null, ops: rules?.ops, limit };
            const key = JSON.stringify(row);
            const at = sector === null ? first + i : i;
            if (rows.at(-1)?.key === key && rows.at(-1).last === at - 1) rows.at(-1).last = at;
            else rows.push({ ...row, key, first: at, last: at });
        }
        const key = JSON.stringify(rows);
        if (sector !== null && parts.at(-1)?.key === key) parts.at(-1).sectors[1] = sector;
        else parts.push({ key, sectors: sector === null ? null : [sector, sector], rows });
    }
    return parts.flatMap(({ sectors, rows }) => rows.map(({ first, last, trailer, state, ops, limit }) => ({ sectors, first, last, trailer, state, ops, limit })));
}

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
