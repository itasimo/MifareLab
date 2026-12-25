import { protection } from './families/ultralight/config';
import { mixedLocks } from './families/ultralight/locks';

/** MIFARE Ultralight C, MF0ICU2. */
export default {
    id: 'ulc',
    name: 'MIFARE Ultralight C',
    family: 'ultralight',
    order: 40,
    units: 48,
    // READ only accepts pages 00h-2Bh: the key pages after them can never be read (MF0ICU2, 9.2).
    readable: 44,
    userEnd: 39,
    areas: [[41, 41, 'counter'], [42, 43, 'config'], [44, 47, 'key']],
    locks: mixedLocks(40, [[1, 4, 41, 41], [1, 5, 42, 42], [1, 6, 43, 43], [1, 7, 44, 47]], [[1, 0, 41, 41], [1, 1, 42, 42], [1, 2, 43, 43], [1, 3, 44, 47]]),
    lesson: 'ultralightC',
    ndef: { size: 0x12 },
    blank: { 40: [0x00, 0x00, 0x00, 0xbd], 42: [0x30] },

    login: { from: [0, 0, 0xff], off: 0x30, read: [1, 0, 0x01, true] },

    /** MF0ICU2, 7.5.8. AUTH0 and AUTH1 are byte 0 of pages 42 and 43. */
    config({ page, first, at, lastPage, readAt }) {
        if (page !== first) return [[at(0) & 1 ? 'auth1Write' : 'auth1ReadWrite']];
        const auth1 = readAt(first + 1, 0);
        return [protection(at(0), lastPage, auth1 !== null && !(auth1 & 1))];
    },

    /** The 3DES key is stored in two halves of 8 bytes, each backwards (MF0ICU2, table 11). */
    orderKey: (stored) => Uint8Array.from([...stored.slice(0, 8).reverse(), ...stored.slice(8).reverse()]),
};
