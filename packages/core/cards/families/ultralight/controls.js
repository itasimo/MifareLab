import { isKnown } from '../../../src/bytes';
import { setBytes } from '../../../src/edit';
import { configPages, listLockBits, lockPages } from '../../../src/ultralight';

/**
 * What can be set on the card: lock bits and, where there is a login, from which page it counts. The `login` of a card
 * gives the places as [configuration page, byte, mask], counting pages from the first one.
 */
export function controlsOf(dump) {
    const { bytes, known, card } = dump;
    const put = (at, value) => setBytes(dump, at, [value], false);
    const toggle = (at, mask, inverted = false) => ({
        kind: 'toggle', at, value: isKnown(known, at, at + 1) ? Boolean(bytes[at] & mask) !== inverted : null,
        set: (on) => put(at, on !== inverted ? bytes[at] | mask : bytes[at] & ~mask),
    });

    const controls = lockPages(dump).flatMap((page) => {
        const { locks, freezes } = listLockBits(card, page);
        const isFrozen = (first, last) => freezes.some(([byte, bit, from, to]) => first >= from && last <= to && known[page * 4 + byte] && (bytes[page * 4 + byte] >> bit) & 1);
        const list = (group, bits) => bits.map(([byte, bit, first, last]) => ({ id: `${group}-${page}-${byte}-${bit}`, group, range: [first, last], frozen: group === 'lock' && Boolean(isFrozen(first, last)), ...toggle(page * 4 + byte, 1 << bit) }));
        return [...list('lock', locks), ...list('freeze', freezes)];
    });

    const [first] = configPages(dump);
    if (!card.login || (first + 1) * 4 + 4 > bytes.length) return controls;
    const { from, read, limit, lock } = card.login;
    const placeOf = ([page, byte]) => (first + page) * 4 + byte;
    const at = placeOf(from);
    const page = bytes[at] & from[2];
    const add = (id, control) => controls.push({ id, group: 'login', ...control });
    add('authFrom', {
        kind: 'page', at, max: card.units - 1, value: known[at] ? (page < card.units ? page : 'off') : null,
        set: (value) => put(at, (bytes[at] & ~from[2]) | (value === 'off' ? card.login.off : value)),
    });
    add('authRead', toggle(placeOf(read), read[2], read[3]));
    if (limit) {
        // Ultralight AES needs a second byte for its limit.
        const [low, high] = [placeOf(limit), limit[3] ? placeOf(limit) + 1 : null];
        add('authLimit', {
            kind: 'number', at: low, max: limit[2] | ((limit[3] ?? 0) << 8), value: known[low] && (high === null || known[high]) ? (bytes[low] & limit[2]) | (high === null ? 0 : (bytes[high] & limit[3]) << 8) : null,
            set: (value) => setBytes(dump, low, [(bytes[low] & ~limit[2]) | (value & limit[2]), ...(high === null ? [] : [(bytes[high] & ~limit[3]) | (value >> 8)])], false),
        });
    }
    if (lock) add('configLock', toggle(placeOf(lock), lock[2]));
    return controls;
}
