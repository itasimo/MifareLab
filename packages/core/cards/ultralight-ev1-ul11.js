import { passwordAreas, passwordConfig, passwordLogin } from './families/ultralight/config';

/** MIFARE Ultralight EV1 with 48 bytes, MF0UL11. */
export default {
    id: 'ul11',
    name: 'MIFARE Ultralight EV1 (UL11)',
    family: 'ultralight',
    order: 20,
    units: 20,
    userEnd: 15,
    areas: passwordAreas(16),
    config: passwordConfig,
    login: passwordLogin,
    counters: 3,
    version: [0x00, 0x04, 0x03, 0x01, 0x01, 0x00, 0x0b, 0x03],
    flipper: 'Mifare Ultralight 11',
    lesson: 'ultralightEv1',
    ndef: { size: 0x06 },
    blank: { 16: [0x00, 0x00, 0x00, 0xff] },
};
