import { passwordAreas, passwordConfig, passwordLogin } from './families/ultralight/config';
import { evenLocks } from './families/ultralight/locks';

/** MIFARE Ultralight EV1 with 128 bytes, MF0UL21. */
export default {
    id: 'ul21',
    name: 'MIFARE Ultralight EV1 (UL21)',
    family: 'ultralight',
    order: 30,
    units: 41,
    userEnd: 35,
    areas: passwordAreas(37),
    locks: evenLocks(36, 2, 4),
    config: passwordConfig,
    login: passwordLogin,
    counters: 3,
    version: [0x00, 0x04, 0x03, 0x01, 0x01, 0x00, 0x0e, 0x03],
    flipper: 'Mifare Ultralight 21',
    lesson: 'ultralightEv1',
    ndef: { size: 0x10 },
    blank: { 36: [0x00, 0x00, 0x00, 0xbd], 37: [0x00, 0x00, 0x00, 0xff] },
};
