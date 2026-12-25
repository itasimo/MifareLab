import { ntagConfig, passwordAreas, passwordLogin } from './families/ultralight/config';
import { evenLocks } from './families/ultralight/locks';

/** NTAG215, with 504 bytes for the user. */
export default {
    id: 'ntag215',
    name: 'NTAG215',
    family: 'ultralight',
    order: 80,
    units: 135,
    userEnd: 129,
    areas: passwordAreas(131),
    locks: evenLocks(130, 16, 32),
    config: ntagConfig,
    login: passwordLogin,
    version: [0x00, 0x04, 0x04, 0x02, 0x01, 0x00, 0x11, 0x03],
    page3: 'cc',
    flipper: 'NTAG215',
    topic: 'ntag',
    lesson: 'ntag',
    ndef: { size: 0x3e, rank: 2 },
    blank: { 130: [0x00, 0x00, 0x00, 0xbd], 131: [0x04, 0x00, 0x00, 0xff] },
};
