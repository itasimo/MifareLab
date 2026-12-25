/** SRIX4K: like the SRI4K, with an anti-clone function that the data sheet leaves to ST. */
export default {
    id: 'srix4k',
    name: 'SRIX4K',
    family: 'st25tb',
    order: 10,
    units: 129,
    userEnd: 127,
    // Flipper Zero and Proxmark3 also call SRIX4K the chips with code 0, which is not in the data sheet.
    codes: [3, 0],
    selectsLocks: false,
    flipper: 'X4K',
};
