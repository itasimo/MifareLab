/** MIFARE Classic Mini, MF1ICS20: 5 sectors of 4 blocks. */
export default {
    id: 'mini',
    name: 'MIFARE Classic Mini',
    family: 'classic',
    order: 10,
    units: 20,
    sectors: 5,
    sak: [0x09],
    // A few blocks may come from any card: only a file with exactly these is a Mini.
    exactOnly: true,
    flipper: 'MINI',
    ndef: { rank: 90 },
};
