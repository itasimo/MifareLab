import { mixedLocks } from './families/ultralight/locks';

/** NTAG203. */
export default {
    id: 'ntag203',
    name: 'NTAG203',
    family: 'ultralight',
    order: 60,
    units: 42,
    userEnd: 39,
    areas: [[41, 41, 'counter']],
    locks: mixedLocks(40, [[1, 4, 41, 41]], [[1, 0, 41, 41]]),
    page3: 'cc',
    flipper: 'NTAG203',
    topic: 'ntag',
    lesson: 'ntag',
    ndef: { size: 0x12 },
    blank: { 40: [0x00, 0x00, 0x00, 0xbd] },
};
