import { hexByte, protection } from './families/ultralight/config';
import { evenLocks } from './families/ultralight/locks';

/** MIFARE Ultralight AES, MF0AES(H)20. */
export default {
    id: 'ulaes',
    name: 'MIFARE Ultralight AES',
    family: 'ultralight',
    order: 50,
    units: 60,
    userEnd: 39,
    areas: [[41, 42, 'config'], [45, 45, 'config'], [48, 55, 'key']],
    locks: evenLocks(40, 2, 4),
    counters: 3,
    version: [0x00, 0x04, 0x03, 0x01, 0x04, 0x00, 0x0f, 0x03],
    lesson: 'ultralightAes',
    ndef: { size: 0x12 },
    // Unlike on the other chips, the byte after the lock bytes is 00.
    blank: { 41: [0x00, 0x00, 0x00, 0x3c] },

    /** With Random ID the card answers zeros instead of its UID until a login (8.5.2). */
    hidesUid: ({ bytes }) => bytes.subarray(0, 9).every((byte) => byte === 0),

    login: { from: [0, 3, 0x7f], off: 0x3c, read: [1, 0, 0x80], limit: [1, 2, 0xff, 0x03], lock: [1, 0, 0x40] },

    /** MF0AES(H)20 tables 7-15. */
    config({ page, first, at, lastPage, readAt }) {
        if (page === first) {
            const cnt = readAt(first + 1, 0);
            return [
                protection(at(3) & 0x7f, lastPage, cnt !== null && Boolean(cnt & 0x80)),
                [at(0) & 1 ? 'randomIdOn' : 'randomIdOff'],
                [at(0) & 2 ? 'secureMessagingOn' : 'secureMessagingOff'],
            ];
        }
        if (page === first + 1) {
            const limit = at(2) | ((at(3) & 3) << 8);
            return [
                [at(0) & 0x40 ? 'configLocked' : 'configOpen'],
                [at(0) & 8 ? 'counter2IncrementFree' : 'counter2IncrementAuth'],
                [at(0) & 4 ? 'counter2ReadFree' : 'counter2ReadAuth'],
                limit ? ['authLimit', { count: limit }] : ['authNoLimit'],
                ['vctid', { value: hexByte(at(1)) }],
            ];
        }
        return [
            [at(0) & 0x40 ? 'key0Locked' : 'key0Open'],
            [at(0) & 0x80 ? 'key1Locked' : 'key1Open'],
            ...(at(0) & 0x20 ? [['keyLocksFrozen']] : []),
        ];
    },
};
