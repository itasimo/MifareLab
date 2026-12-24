import { isKnown } from './bytes';
import { blocksIn, firstBlockOf } from './classic';

/**
 * Application ID of sectors that hold NDEF data: cluster E1h, application 03h (AN1304, 6.1).
 * The note writes it as 03E1h, which is the order in memory.
 */
export const NDEF_AID = 0xe103;

/**
 * CRC-8 with polynomial x^8+x^4+x^3+x^2+1. AN10787 gives the preset as E3h, but its own example (table 11,
 * CRC 89h) only works with the same bits in reverse order, C7h.
 */
export const madCrc = (data) => data.reduce((crc, byte) => {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = crc & 0x80 ? ((crc << 1) ^ 0x1d) & 0xff : crc << 1;
    return crc;
}, 0xc7);

/** The directory in sector 0 covers sectors 1-15, the one in sector 16 (MAD2) covers 17-39. */
export const MAD_AREAS = [{ sector: 0, start: 16, end: 48, first: 1, last: 15 }, { sector: 16, start: 1024, end: 1072, first: 17, last: 39 }];

/** Administration codes: AIDs of function cluster 00h (AN10787, 3.4). */
const STATUS = ['free', 'defective', 'reserved', 'directory', 'cardHolder', 'notApplicable'];

/** Function clusters that cover several codes (AN10787, table 16), as [first, last, name]. */
const CLUSTER_RANGES = [[0x01, 0x07, '01'], [0x11, 0x11, '01'], [0x47, 0x48, '47'], [0x51, 0x54, '47'], [0x56, 0x56, '47'], [0xf8, 0xff, '01']];

/** Key of the function cluster name under `mad.cluster` in the language files. The page falls back to "reserved". */
export function clusterKey(aid) {
    const code = aid >> 8;
    return `c${CLUSTER_RANGES.find(([first, last]) => code >= first && code <= last)?.[2] ?? code.toString(16).padStart(2, '0').toUpperCase()}`;
}

/** Sector 16 and anything above 39 cannot be the card publisher (AN10787, 3.8); 0 means there is none. */
export const isPublisherAllowed = (sector) => sector !== 0x10 && sector < 0x28;

/**
 * Reads the MIFARE Application Directory.
 * @returns {{version: number, multi: boolean, publisher: number, crcValid: boolean[], sectors: {sector: number,
 *   aid: number, status: string|null}[]}|null} Null when the card has no directory or it was not read.
 *   `aid` has the function cluster in its high byte.
 */
export function decodeMad({ family, card, bytes, known }) {
    if (family !== 'classic' || !isKnown(known, 16, 48) || !known[57]) return null;
    const gpb = bytes[57];
    const version = gpb & 3;
    // 69h marks a card that was never personalized; bit 7 (DA) says whether a directory exists.
    if (gpb === 0x69 || !(gpb & 0x80) || (version !== 1 && version !== 2)) return null;
    const areas = MAD_AREAS.slice(0, card.sectors > 16 ? version : 1).filter(({ start, end }) => isKnown(known, start, end));
    const sectors = areas.flatMap(({ start, first, last }) => Array.from({ length: last - first + 1 }, (_, i) => {
        const at = start + 2 + i * 2;
        // Stored low byte first: application code, then function cluster.
        const aid = bytes[at] | (bytes[at + 1] << 8);
        return { sector: first + i, aid, status: aid < 0x100 ? STATUS[aid] ?? 'unknown' : null };
    })).filter(({ sector }) => sector < card.sectors);
    return {
        version,
        multi: Boolean(gpb & 0x40),
        publisher: bytes[17] & (version === 1 ? 0x0f : 0x3f),
        crcValid: areas.map(({ start, end }) => madCrc(bytes.subarray(start + 1, end)) === bytes[start]),
        sectors,
    };
}

/** Data blocks of the given sectors, joined. `offsets[i]` is where byte i comes from in the dump. */
export function joinSectors({ bytes, known }, sectors) {
    const offsets = sectors.flatMap((sector) => {
        const start = firstBlockOf(sector) * 16;
        return Array.from({ length: (blocksIn(sector) - 1) * 16 }, (_, i) => start + i);
    });
    return { bytes: Uint8Array.from(offsets, (at) => bytes[at]), known: Uint8Array.from(offsets, (at) => known[at]), offsets };
}

const HOLDER_FIELDS = ['surname', 'givenName', 'sex', 'other'];

/** Card holder details in sectors with AID 0004h (AN10787, 3.5). @returns {{field: string, text: string}[]} */
export function decodeCardHolder(dump, mad) {
    const sectors = mad.sectors.filter(({ status }) => status === 'cardHolder').map(({ sector }) => sector);
    const { bytes, known } = joinSectors(dump, sectors);
    const out = [];
    for (let at = 0; at < bytes.length && known[at];) {
        const length = bytes[at] & 0x3f;
        if (!length || !isKnown(known, at, Math.min(at + 1 + length, bytes.length)) || at + 1 + length > bytes.length) break;
        const text = new TextDecoder('latin1').decode(bytes.subarray(at + 1, at + 1 + length)).replace(/\0.*$/s, '');
        out.push({ field: HOLDER_FIELDS[bytes[at] >> 6], text });
        at += 1 + length;
    }
    return out;
}
