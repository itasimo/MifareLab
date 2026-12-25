import { hexRange, isKnown, toHex } from '../../../core/bytes';
import { decodeAccess, decodeValue, encodeValue, isTrailer, keyBUsable, sectorOfBlock } from '../../../core/classic';
import { getAccess } from '../../../core/dump';
import { getSectorKeys } from '../../../core/keys';
import { rulesOf } from '../../../core/rules';
import { hexByte, little4, refuse, writeMemory } from '../../../core/simulate';

export const OPERATIONS = ['auth', 'read', 'write', 'increment', 'decrement', 'restore', 'transfer'];
const COMMANDS = { read: '30', write: 'A0', decrement: 'C0', increment: 'C1', restore: 'C2', transfer: 'B0' };

export function command({ dump, login, register }, { op, unit, key, secret, data, amount = 0 }) {
    const sector = sectorOfBlock(unit);
    const at = unit * 16;
    const block = hexByte(unit);
    if (op === 'auth') {
        const sent = `${key === 'A' ? '60' : '61'} ${block}`;
        const stored = getSectorKeys(dump)[sector];
        // Also when key B is readable, and so is only data, the card still compares it.
        const wanted = key === 'A' ? stored.keyA : stored.keyB;
        const given = secret.map(toHex).join('');
        if (wanted && wanted !== given) return { ok: false, sent, answer: '–', id: 'wrongKey', vars: { key, sector } };
        const access = getAccess(dump, sector);
        const notes = [];
        if (!wanted) notes.push({ id: 'keyAssumed', vars: { key, sector } });
        if (key === 'B' && access?.valid && !keyBUsable(access.groups)) notes.push({ id: 'keyBReadable', vars: { sector } });
        return { ok: true, sent, answer: 'nT', id: 'loggedIn', vars: { key, sector }, notes, login: { sector, key }, register: null };
    }
    const sent = `${COMMANDS[op]} ${block}`;
    if (!login) return refuse(sent, 'noLogin', { sector });
    if (login.sector !== sector) return refuse(sent, 'otherSector', { sector, logged: login.sector });
    const access = getAccess(dump, sector);
    if (!access) return refuse(sent, 'accessUnread', { sector });
    if (!access.valid) return refuse(sent, 'accessInvalid', { sector });
    if (login.key === 'B' && !keyBUsable(access.groups)) return refuse(sent, 'keyBUseless', { sector });
    const { ops } = rulesOf(dump, unit);
    const may = (operation) => ops[operation]?.includes(login.key);
    const denied = (operation) => refuse(sent, ops[operation]?.length ? 'needsKey' : 'never', { operation, unit, key: login.key, keys: ops[operation]?.join(' / ') });

    if (isTrailer(unit)) {
        if (op === 'read') return readTrailer({ sent, dump, at, may, sector });
        if (op === 'write') return writeTrailer({ sent, dump, at, may, data, unit, sector, denied });
        return refuse(sent, 'trailerValue', { unit });
    }
    if (op === 'read') {
        if (!may('read')) return denied('read');
        return { ok: true, sent, answer: hexRange(dump, at, at + 16), id: 'allowed', vars: { operation: op, unit, key: login.key } };
    }
    if (op === 'write') {
        if (unit === 0) return refuse(sent, 'manufacturer');
        if (!may('write')) return denied('write');
        const notes = decodeValue(dump.bytes, at) && !decodeValue(Uint8Array.from(data), 0) ? [{ id: 'valueBroken', vars: { unit } }] : [];
        return { ok: true, sent: `${sent} + ${data.map(toHex).join(' ')}`, id: 'allowed', vars: { operation: op, unit, key: login.key }, notes, dump: writeMemory(dump, data.map((byte, i) => [at + i, byte])) };
    }
    if (op === 'transfer') {
        if (!may('decrement')) return denied('decrement');
        if (!register) return refuse(sent, 'noRegister');
        return { ok: true, sent, id: 'transferred', vars: { value: register.value, unit }, dump: writeMemory(dump, encodeValue(register.value, register.address).map((byte, i) => [at + i, byte])) };
    }
    // Restore uses the same condition as decrement (MF1S50YYX_V1, table 7).
    if (!may(op === 'increment' ? 'increment' : 'decrement')) return denied(op === 'increment' ? 'increment' : 'decrement');
    const value = isKnown(dump.known, at, at + 16) ? decodeValue(dump.bytes, at) : null;
    if (!value) return refuse(sent, 'notValue', { unit });
    const result = op === 'increment' ? value.value + amount : op === 'decrement' ? value.value - amount : value.value;
    if (result > 0x7fffffff || result < -0x80000000) return refuse(sent, 'overflow');
    return {
        ok: true, sent: op === 'restore' ? sent : `${sent} + ${little4(amount).map(toHex).join(' ')}`, answer: '–', id: 'inRegister', vars: { value: result },
        notes: [{ id: 'needsTransfer' }], register: { value: result, address: value.address, sector },
    };
}

/** Key A never comes back, key B only when the access bits make it data; hidden parts read as zeros (8.6.3). */
function readTrailer({ sent, dump, at, may, sector }) {
    const shown = Array.from({ length: 16 }, (_, i) => {
        const isShown = i >= 6 && (i < 10 ? may('accessRead') : may('keyBRead'));
        return isShown ? hexRange(dump, at + i, at + i + 1) : '00';
    });
    return { ok: true, sent, answer: shown.join(' '), id: 'trailerRead', vars: { sector }, notes: [{ id: may('keyBRead') ? 'keyBShown' : 'keysHidden' }] };
}

/** Each part of a trailer has its own condition: those the key may not change keep their bytes. */
function writeTrailer({ sent, dump, at, may, data, unit, sector, denied }) {
    const parts = [['keyAWrite', 0, 6], ['accessWrite', 6, 10], ['keyBWrite', 10, 16]];
    const open = parts.filter(([operation]) => may(operation));
    if (!open.length) return denied(parts.find(([operation]) => rulesOf(dump, unit).ops[operation].length)?.[0] ?? 'keyAWrite');
    const notes = [];
    if (open.length < parts.length) notes.push({ id: 'partsKept', vars: { parts: parts.filter((part) => !open.includes(part)).map(([operation]) => operation) } });
    if (may('accessWrite') && !decodeAccess(...data.slice(6, 9)).valid) notes.push({ id: 'sectorLost', vars: { sector } });
    const entries = open.flatMap(([, from, to]) => data.slice(from, to).map((byte, i) => [at + from + i, byte]));
    return { ok: true, sent: `${sent} + ${data.map(toHex).join(' ')}`, id: 'trailerWritten', vars: { sector }, notes, dump: writeMemory(dump, entries) };
}
