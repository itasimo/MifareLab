/** Lock bits that follow each other from page 16, as [pages per lock bit, pages per block-locking bit]. */
export const evenLocks = (page, step, blockStep) => ({ page, step, blockStep, size: 3 });

/** Ultralight C (table 7) and NTAG203 (figure 8) mix lock and block-locking bits: [byte, bit, first page, last page]. */
export const mixedLocks = (page, extraLocks, extraFreezes) => ({
    page,
    size: 2,
    locks: [[0, 1, 16, 19], [0, 2, 20, 23], [0, 3, 24, 27], [0, 5, 28, 31], [0, 6, 32, 35], [0, 7, 36, 39], ...extraLocks],
    freezes: [[0, 0, 16, 27], [0, 4, 28, 39], ...extraFreezes],
});
