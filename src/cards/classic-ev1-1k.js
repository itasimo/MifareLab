/** MIFARE Classic EV1 1K with the two sectors that hold NXP's signature. */
export default {
    id: '1k-ev1',
    name: 'MIFARE Classic EV1 1K',
    family: 'classic',
    order: 30,
    units: 72,
    sectors: 18,
    sak: [0x08],
    atqa: 0x04,
    ev1: true,
    lesson: 'classicEv1',
};
