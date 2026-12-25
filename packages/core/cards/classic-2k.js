/** 2K of memory used as a Classic: MIFARE Plus 2K in security level 1. */
export default {
    id: '2k',
    name: 'MIFARE Classic / Plus 2K',
    family: 'classic',
    order: 40,
    units: 128,
    sectors: 32,
    sak: [0x08, 0x19],
    atqa: 0x04,
    lesson: 'plus',
};
