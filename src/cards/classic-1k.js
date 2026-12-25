/** MIFARE Classic 1K, MF1S50YYX_V1. */
export default {
    id: '1k',
    name: 'MIFARE Classic 1K',
    family: 'classic',
    order: 20,
    units: 64,
    sectors: 16,
    sak: [0x08],
    atqa: 0x04,
    ev1: true,
    flipper: '1K',
    ndef: { rank: 90 },
};
