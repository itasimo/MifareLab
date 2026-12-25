import { ntagConfig, passwordAreas, passwordLogin } from './families/ultralight/config';
import { evenLocks } from './families/ultralight/locks';

/** NTAG213, with 144 bytes for the user. */
export default {
    id: 'ntag213',
    name: 'NTAG213',
    family: 'ultralight',
    order: 70,
    units: 45,
    userEnd: 39,
    areas: passwordAreas(41),
    locks: evenLocks(40, 2, 4),
    config: ntagConfig,
    login: passwordLogin,
    version: [0x00, 0x04, 0x04, 0x02, 0x01, 0x00, 0x0f, 0x03],
    page3: 'cc',
    flipper: 'NTAG213',
    topic: 'ntag',
    lesson: 'ntag',
    ndef: { size: 0x12, rank: 1 },
    blank: { 40: [0x00, 0x00, 0x00, 0xbd], 41: [0x04, 0x00, 0x00, 0xff] },
};
