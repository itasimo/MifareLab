/**
 * Configuration pages. The `config` of a card is a function that explains one of them, given
 * {page, first configuration page, at(byte), lastPage, readAt(page, byte)}, as lines for `describe`.
 */

/** Password-protected chips share this layout: two configuration pages, PWD, PACK. */
export const passwordAreas = (first) => [[first, first + 1, 'config'], [first + 2, first + 2, 'pwd'], [first + 3, first + 3, 'pack']];

export const hexByte = (byte) => byte.toString(16).padStart(2, '0').toUpperCase();

/** "Login needed from page X" as a line for `describeField`. */
export const protection = (first, lastPage, readToo) => (first > lastPage ? ['authOff'] : [readToo ? 'authReadWrite' : 'authWrite', { page: first }]);

/** MF0ULx1 tables 5-8 and NTAG21x tables 8-11: they differ in the mirror and in the NFC counter. */
function describePassword({ page, first, at, lastPage, readAt }, ntag) {
    if (page === first) {
        const accessRead = readAt(first + 1, 0);
        const lines = [protection(at(3), lastPage, accessRead === null ? false : Boolean(accessRead & 0x80))];
        lines.push([at(0) & 4 ? 'strongModulation' : 'normalModulation']);
        if (ntag) {
            const mode = at(0) >> 6;
            // A page of 03h or lower turns the mirror off.
            lines.push(mode && at(2) > 3 ? [['', 'mirrorUid', 'mirrorCounter', 'mirrorBoth'][mode], { page: at(2), byte: (at(0) >> 4) & 3 }] : ['mirrorOff']);
        }
        return lines;
    }
    const access = at(0);
    const lines = [
        [access & 0x40 ? 'configLocked' : 'configOpen'],
        access & 7 ? ['authLimit', { count: access & 7 }] : ['authNoLimit'],
    ];
    if (ntag) lines.push([access & 0x10 ? (access & 8 ? 'nfcCounterProtected' : 'nfcCounterOn') : 'nfcCounterOff']);
    else lines.push(['vctid', { value: hexByte(at(1)) }]);
    return lines;
}

/** Where these chips keep the settings of the login, for `controls.js`: MF0ULx1 table 5, NTAG21x table 8. */
export const passwordLogin = { from: [0, 3, 0xff], off: 0xff, read: [1, 0, 0x80], limit: [1, 0, 0x07], lock: [1, 0, 0x40] };

/** Ultralight EV1. */
export const passwordConfig = (place) => describePassword(place, false);
/** NTAG213, 215 and 216. */
export const ntagConfig = (place) => describePassword(place, true);
