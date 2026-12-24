/**
 * Supported cards. `units` is the number of 16-byte blocks (Classic)
 * or 4-byte pages (Ultralight/NTAG).
 */
export const UNIT_SIZE = { classic: 16, ultralight: 4 };

/**
 * `sak` and `atqa` are what the card answers over the air: SAK from AN10833 table 4, ATQA from
 * AN10833 table 3 (low byte for a 4-byte ID; bit 0x40 is added for a 7-byte UID).
 * `ev1` marks chips with an EV1 version, whose block 0 shows the load modulation setting.
 */
export const CLASSIC_CARDS = [
    { id: 'mini', name: 'MIFARE Classic Mini', units: 20, sectors: 5, sak: [0x09], flipper: 'MINI' },
    { id: '1k', name: 'MIFARE Classic 1K', units: 64, sectors: 16, sak: [0x08], atqa: 0x04, ev1: true, flipper: '1K' },
    { id: '1k-ev1', name: 'MIFARE Classic EV1 1K', units: 72, sectors: 18, sak: [0x08], atqa: 0x04, ev1: true },
    { id: '2k', name: 'MIFARE Classic / Plus 2K', units: 128, sectors: 32, sak: [0x08, 0x19], atqa: 0x04 },
    { id: '4k', name: 'MIFARE Classic 4K', units: 256, sectors: 40, sak: [0x18], atqa: 0x02, ev1: true, flipper: '4K' },
];

/** Lock bits that follow each other from page 16, as [pages per lock bit, pages per block-locking bit]. */
const evenLocks = (page, step, blockStep) => ({ page, step, blockStep, size: 3 });
/** Ultralight C (table 7) and NTAG203 (figure 8) mix lock and block-locking bits: [byte, bit, first page, last page]. */
const mixedLocks = (page, extraLocks, extraFreezes) => ({
    page,
    size: 2,
    locks: [[0, 1, 16, 19], [0, 2, 20, 23], [0, 3, 24, 27], [0, 5, 28, 31], [0, 6, 32, 35], [0, 7, 36, 39], ...extraLocks],
    freezes: [[0, 0, 16, 27], [0, 4, 28, 39], ...extraFreezes],
});

/** Password-protected chips share this layout: two configuration pages, PWD, PACK. */
const passwordAreas = (first) => [[first, first + 1, 'config'], [first + 2, first + 2, 'pwd'], [first + 3, first + 3, 'pack']];

/**
 * Pages 0-3 are the same on every chip and `userEnd` is the last page of user memory.
 * `areas` lists what follows as [first page, last page, field kind]; pages in no area are reserved.
 * `config` names the decoder in ultralight.js. `readable` is the number of pages a reader can get,
 * when it is lower than `units`. When several chips fit a page count, the first one listed wins.
 */
export const ULTRALIGHT_CARDS = [
    { id: 'ul', name: 'MIFARE Ultralight', units: 16, userEnd: 15, areas: [], flipper: 'Mifare Ultralight' },
    { id: 'ul11', name: 'MIFARE Ultralight EV1 (UL11)', units: 20, userEnd: 15, areas: passwordAreas(16), config: 'ev1', flipper: 'Mifare Ultralight 11', version: [3, 0x0b] },
    { id: 'ul21', name: 'MIFARE Ultralight EV1 (UL21)', units: 41, userEnd: 35, areas: passwordAreas(37), locks: evenLocks(36, 2, 4), config: 'ev1', flipper: 'Mifare Ultralight 21', version: [3, 0x0e] },
    // READ only accepts pages 00h-2Bh: the key pages after them can never be read (MF0ICU2, 9.2).
    { id: 'ulc', name: 'MIFARE Ultralight C', units: 48, readable: 44, userEnd: 39, areas: [[41, 41, 'counter'], [42, 43, 'config'], [44, 47, 'key']],
        locks: mixedLocks(40, [[1, 4, 41, 41], [1, 5, 42, 42], [1, 6, 43, 43], [1, 7, 44, 47]], [[1, 0, 41, 41], [1, 1, 42, 42], [1, 2, 43, 43], [1, 3, 44, 47]]), config: 'ulc' },
    { id: 'ulaes', name: 'MIFARE Ultralight AES', units: 60, userEnd: 39, areas: [[41, 42, 'config'], [45, 45, 'config'], [48, 55, 'key']], locks: evenLocks(40, 2, 4), config: 'aes', version: [3, 0x0f] },
    { id: 'ntag203', name: 'NTAG203', units: 42, userEnd: 39, areas: [[41, 41, 'counter']], locks: mixedLocks(40, [[1, 4, 41, 41]], [[1, 0, 41, 41]]), ntag: true, flipper: 'NTAG203' },
    { id: 'ntag213', name: 'NTAG213', units: 45, userEnd: 39, areas: passwordAreas(41), locks: evenLocks(40, 2, 4), config: 'ntag', ntag: true, flipper: 'NTAG213', version: [4, 0x0f] },
    { id: 'ntag215', name: 'NTAG215', units: 135, userEnd: 129, areas: passwordAreas(131), locks: evenLocks(130, 16, 32), config: 'ntag', ntag: true, flipper: 'NTAG215', version: [4, 0x11] },
    { id: 'ntag216', name: 'NTAG216', units: 231, userEnd: 225, areas: passwordAreas(227), locks: evenLocks(226, 16, 32), config: 'ntag', ntag: true, flipper: 'NTAG216', version: [4, 0x13] },
];

export const classicBySize = (size) => CLASSIC_CARDS.find((card) => card.units * 16 === size);

/**
 * Finds an Ultralight/NTAG card. GET_VERSION data wins over the page count.
 * Some readers omit the last page, so `units - 1` is accepted too.
 */
export function findUltralight(pages, version) {
    const byVersion = version && ULTRALIGHT_CARDS.find(
        (card) => card.version && card.version[0] === version[2] && card.version[1] === version[6],
    );
    return byVersion
        ?? ULTRALIGHT_CARDS.find((card) => card.units === pages)
        ?? ULTRALIGHT_CARDS.find((card) => card.readable === pages)
        ?? ULTRALIGHT_CARDS.find((card) => card.id !== 'ul' && card.units - 1 === pages);
}
