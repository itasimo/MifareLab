/** MIFARE Ultralight, MF0ICU1. */
export default {
    id: 'ul',
    name: 'MIFARE Ultralight',
    family: 'ultralight',
    order: 10,
    units: 16,
    // With 15 pages it could be the start of any other chip.
    exactOnly: true,
    userEnd: 15,
    flipper: 'Mifare Ultralight',
    ndef: { size: 0x06 },
};
