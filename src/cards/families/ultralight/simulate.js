import { hexRange, isKnown, toHex } from '../../../core/bytes';
import { hexByte, little4, refuse, writeMemory } from '../../../core/simulate';
import { configPages, decodeConfig, decodeKey, decodeLocks, listLockBits, lockPages } from '../../../core/ultralight';

export const operationsOf = ({ card }) => [...(card.config ? ['login'] : []), 'read', 'write', ...(card.counters ? ['readCounter', 'incrementCounter'] : [])];

const areaOf = (card, kind) => card.areas.find(([, , other]) => other === kind);

/** First page that needs a login, and whether for reading too. */
function protectionOf(dump) {
    const [page] = configPages(dump);
    if (!dump.card.config || page * 4 + 4 > dump.bytes.length) return null;
    const line = decodeConfig(dump, page).find(([key]) => key === 'authWrite' || key === 'authReadWrite');
    return line ? { first: line[1].page, read: line[0] === 'authReadWrite' } : null;
}

export function command({ dump, login }, { op, unit, secret, data, amount = 0 }) {
    const { card, bytes, known } = dump;
    if (op === 'login') return logIn(dump, secret);
    if (op === 'readCounter' || op === 'incrementCounter') return counterCommand(dump, op, unit, amount, login);
    const guard = protectionOf(dump);
    const isLocked = guard && !login;
    const at = unit * 4;
    if (op === 'read') {
        const sent = `30 ${hexByte(unit)}`;
        let limit = card.readable ?? card.units;
        if (isLocked && guard.read) {
            if (unit >= guard.first) return refuse(sent, 'needsPassword', { unit, first: guard.first });
            limit = guard.first;
        }
        if (unit >= limit) return refuse(sent, 'noPage', { unit });
        const secrets = ['pwd', 'pack', 'key'].map((kind) => areaOf(card, kind)).filter(Boolean);
        const pages = [0, 1, 2, 3].map((i) => (unit + i) % limit);
        const answer = pages.map((page) => (secrets.some(([first, last]) => page >= first && page <= last) ? '00 00 00 00' : (page + 1) * 4 <= bytes.length ? hexRange(dump, page * 4, page * 4 + 4) : '-- -- -- --'));
        const notes = [];
        if (pages[3] < unit) notes.push({ id: 'rollOver', vars: { limit: limit - 1 } });
        if (pages.some((page) => secrets.some(([first, last]) => page >= first && page <= last))) notes.push({ id: 'secretsHidden' });
        return { ok: true, sent, answer: answer.join(' '), id: 'fourPages', vars: { first: unit, last: pages[3] }, notes };
    }
    const sent = `A2 ${hexByte(unit)} ${data.map(toHex).join(' ')}`;
    if (unit >= card.units || at + 4 > bytes.length) return refuse(sent, 'noPage', { unit });
    if (unit < 2) return refuse(sent, 'uidPages', { unit });
    if (isLocked && unit >= guard.first) return refuse(sent, 'needsPassword', { unit, first: guard.first });
    const locks = lockPages(dump).map((page) => decodeLocks(dump, page));
    if (unit > 2 && locks.some((lock) => lock?.readOnly.some(([first, last]) => unit >= first && unit <= last))) return refuse(sent, 'pageLocked', { unit });
    const put = (values, id, vars, notes) => ({ ok: true, sent, id, vars, notes, dump: writeMemory(dump, values.map(([offset, byte]) => [at + offset, byte])) });
    if (unit === 2 || unit === card.locks?.page) return put(lockBytes(dump, unit, data), 'locksSet', { unit }, [{ id: 'bitsOnlyUp' }]);
    if (unit === 3) return put(data.map((byte, i) => [i, (known[at + i] ? bytes[at + i] : 0) | byte]), 'otpSet', {}, [{ id: 'bitsOnlyUp' }]);
    const counter = areaOf(card, 'counter');
    if (counter && unit === counter[0]) {
        // Two bytes: the first write may set any number, later ones add 1 to 15 (MF0ICU2, 7.5.11).
        const old = bytes[at] | (bytes[at + 1] << 8);
        const given = data[0] | (data[1] << 8);
        if (old && given > 15) return refuse(sent, 'counterStep');
        const total = old + given;
        if (total > 0xffff) return refuse(sent, 'counterFull');
        return put([[0, total & 255], [1, total >> 8]], 'counted', { value: total });
    }
    if (configPages(dump).slice(0, 2).includes(unit) && decodeConfig(dump, configPages(dump)[1]).some(([key]) => key === 'configLocked')) return refuse(sent, 'configLocked');
    return put(data.map((byte, i) => [i, byte]), 'pageWritten', { unit });
}

/** Lock bits are only ever added, and not those that a block-locking bit has frozen. */
function lockBytes(dump, page, data) {
    const { locks, freezes } = listLockBits(dump.card, page);
    const at = page * 4;
    const isSet = ([byte, bit]) => (dump.bytes[at + byte] >> bit) & 1;
    const frozen = freezes.filter(isSet);
    const size = page === 2 ? [2, 3] : Array.from({ length: dump.card.locks.size }, (_, i) => i);
    return size.map((offset) => {
        const blocked = locks.filter(([byte, , first, last]) => byte === offset && frozen.some(([, , from, to]) => first >= from && last <= to)).reduce((mask, [, bit]) => mask | (1 << bit), 0);
        return [offset, dump.bytes[at + offset] | (data[offset] & ~blocked)];
    });
}

function logIn(dump, secret) {
    const { card, bytes, known } = dump;
    const isKey = Boolean(areaOf(card, 'key'));
    const sent = isKey ? '1A 00' : `1B ${secret.map(toHex).join(' ')}`;
    const [page] = areaOf(card, isKey ? 'key' : 'pwd');
    const at = page * 4;
    let stored = null;
    if (at + secret.length <= bytes.length) {
        if (isKey) stored = decodeKey(dump, page);
        // Readers get zeros in place of the password, so zeros mean "not in the file".
        else if (isKnown(known, at, at + 4) && bytes.subarray(at, at + 4).some(Boolean)) stored = bytes.subarray(at, at + 4);
    }
    if (stored && !secret.every((byte, i) => byte === stored[i])) {
        const limit = configPages(dump).filter((other) => other * 4 + 4 <= bytes.length).flatMap((other) => decodeConfig(dump, other)).find(([key]) => key === 'authLimit');
        return { ...refuse(sent, isKey ? 'wrongSecretKey' : 'wrongPassword'), notes: limit ? [{ id: 'authLimit', vars: limit[1] }] : [] };
    }
    const pack = areaOf(card, 'pack')?.[0] * 4;
    return { ok: true, sent, answer: isKey ? 'AF … 00' : pack + 2 <= bytes.length ? hexRange(dump, pack, pack + 2) : '-- --', id: 'passwordOk', notes: stored ? [] : [{ id: 'secretAssumed' }], login: { password: true } };
}

const COUNTER_MAX = 0xffffff;

/** Three counters of 24 bits that only go up. On an Ultralight AES the third may need a login. */
function counterCommand(dump, op, index, amount, login) {
    const { meta } = dump;
    const isRead = op === 'readCounter';
    const sent = isRead ? `39 ${hexByte(index)}` : `A5 ${hexByte(index)} ${little4(amount).map(toHex).join(' ')}`;
    const lines = !login ? configPages(dump).flatMap((page) => decodeConfig(dump, page)).map(([key]) => key) : [];
    if (index === 2 && lines.includes(isRead ? 'counter2ReadAuth' : 'counter2IncrementAuth')) return refuse(sent, 'counterLogin', { index });
    const value = meta.counters?.[index]?.value;
    const notes = value === undefined ? [{ id: 'counterAssumed' }] : [];
    if (isRead) return { ok: true, sent, answer: little4(value ?? 0).slice(0, 3).map(toHex).join(' '), id: 'counterRead', vars: { index, value: value ?? 0 }, notes };
    const total = (value ?? 0) + amount;
    if (total > COUNTER_MAX) return refuse(sent, 'counterFull');
    const counters = [0, 1, 2].map((i) => ({ value: 0, tearing: 0xbd, ...meta.counters?.[i], ...(i === index && { value: total }) }));
    return { ok: true, sent, id: 'counted', vars: { value: total }, notes, dump: { ...dump, meta: { ...meta, counters } } };
}
