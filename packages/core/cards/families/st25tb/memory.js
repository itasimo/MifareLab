/** What the data sheets of the ST SRI, SRIX, SRT and ST25TB chips say about their blocks of 32 bits. */

export const COUNTERS = [5, 6];
/** Address of the block with the lock bits. In files it follows the last block of the memory. */
export const SYSTEM_BLOCK = 255;

/** Blocks go over the air, and into files, with their least significant byte first. */
export const readWord = ({ bytes }, unit) => bytes[unit * 4] + bytes[unit * 4 + 1] * 256 + bytes[unit * 4 + 2] * 65536 + bytes[unit * 4 + 3] * 16777216;

/** @returns {boolean} Whether a block is in the file and was read completely */
export const isRead = ({ known }, unit) => unit * 4 + 4 <= known.length && known.subarray(unit * 4, unit * 4 + 4).every(Boolean);

/** Place of block 255 in the file, or null when the file does not have it. */
export const systemUnit = ({ bytes, card }) => (bytes.length === card.units * 4 ? card.units - 1 : null);

/** Bits 21 to 31 of counter 6 count how many times the OTP blocks can still be refilled. */
export const reloadsOf = (word) => Math.floor(word / 2 ** 21);

/**
 * Lock bits of block 255: 1 leaves a block free, 0 protects it for ever.
 * With 8 bits (b24-b31) the first one is for blocks 7 and 8 and each of the others for one block from 9 to 15.
 * With 16 bits (b16-b31) there is one for each block from 0 to 15, counters included.
 * @returns {number[]|null} Protected blocks, or null when block 255 was not read
 */
export function protectedBlocks(dump) {
    const system = systemUnit(dump);
    if (system === null || !isRead(dump, system)) return null;
    const bits = Math.floor(readWord(dump, system) / 65536);
    if (dump.card.lockBits === 16) return Array.from({ length: 16 }, (_, block) => block).filter((block) => !((bits >> block) & 1));
    return Array.from({ length: 9 }, (_, i) => 7 + i).filter((block) => !((bits >> (block === 7 ? 8 : block)) & 1));
}

/** The 6 bits after the maker (bits 42 to 47 of the UID) say which chip it is. */
export const chipCode = (uid) => (uid?.length === 8 && uid[0] === 0xd0 && uid[1] === 0x02 ? uid[2] >> 2 : null);
