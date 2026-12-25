/** MIFARE Classic 4K, MF1S70YYX_V1: from sector 32 on, sectors have 16 blocks. */
export default {
    id: '4k',
    name: 'MIFARE Classic 4K',
    family: 'classic',
    order: 50,
    units: 256,
    sectors: 40,
    sak: [0x18],
    atqa: 0x02,
    ev1: true,
    flipper: '4K',
    lesson: 'classic4k',
    ndef: { rank: 90 },
};
