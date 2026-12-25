import { blocksIn, encodeAccess, firstBlockOf } from './classic';

/**
 * Changes one byte and returns a new dump that remembers the old one in `previous`.
 * @param {boolean} [fix] Also update the bytes that depend on it: check bytes, the copies inside a value
 *   block, the inverted access bits and the checksum of the application directory. Editing a check byte
 *   itself never triggers a fix, so wrong ones can still be written on purpose.
 */
export function setByte(dump, index, value, fix = true) {
    const next = { ...dump, bytes: dump.bytes.slice(), known: dump.known.slice(), meta: { ...dump.meta }, previous: dump };
    const put = (at, byte) => {
        next.bytes[at] = byte;
        next.known[at] = 1;
    };
    put(index, value);
    dump.card.edit(dump, next, index, put, fix);
    return next;
}

/** Writes consecutive bytes as a single change that can be undone in one step. */
export function setBytes(dump, start, values, fix = true) {
    let next = dump;
    values.forEach((value, i) => {
        if (start + i < dump.bytes.length) next = setByte(next, start + i, value, fix);
    });
    return next === dump ? dump : { ...next, previous: dump };
}

/** Replaces the access bits of a sector. */
export function setAccess(dump, sector, groups) {
    const at = (firstBlockOf(sector) + blocksIn(sector) - 1) * 16 + 6;
    return setBytes(dump, at, encodeAccess(groups), false);
}

/** Bytes that differ from the version before any edit. */
export function countEdits(dump) {
    let original = dump;
    while (original.previous) original = original.previous;
    return dump.bytes.reduce((n, byte, i) => n + (byte !== original.bytes[i] || dump.known[i] !== original.known[i] ? 1 : 0), 0);
}

