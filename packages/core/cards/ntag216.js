import { ntagConfig, passwordAreas, passwordLogin } from './families/ultralight/config';
import { evenLocks } from './families/ultralight/locks';

/** NTAG216, with 888 bytes for the user. */
export default {
    id: 'ntag216',
    name: 'NTAG216',
    family: 'ultralight',
    order: 90,
    units: 231,
    userEnd: 225,
    areas: passwordAreas(227),
    locks: evenLocks(226, 16, 32),
    config: ntagConfig,
    login: passwordLogin,
    version: [0x00, 0x04, 0x04, 0x02, 0x01, 0x00, 0x13, 0x03],
    page3: 'cc',
    flipper: 'NTAG216',
    topic: 'ntag',
    lesson: 'ntag',
    ndef: { size: 0x6d, rank: 3 },
    blank: { 226: [0x00, 0x00, 0x00, 0xbd], 227: [0x04, 0x00, 0x00, 0xff] },
};
