import { hexRange, isKnown } from './bytes';
import { blocksIn, firstBlockOf, keyBUsable } from './classic';
import { getAccess } from './dump';

const BLANK = '000000000000';

/** Keys printed in data sheets or shipped as defaults by common tools (libnfc's mfoc). Anyone tries them first. */
export const PUBLIC_KEYS = ['FFFFFFFFFFFF', 'A0A1A2A3A4A5', 'B0B1B2B3B4B5', 'D3F7D3F7D3F7', '4D3A99C351DD', '1A982C7E459A', 'AABBCCDDEEFF', '714C5C886E97', '587EE5F9350F', 'A0478CC39091', '533CB6C723F6', '8FD0A4F256E9'];

/**
 * Keys of every sector. A card never gives key A back, and gives key B back only when it is plain data: it
 * answers zeros instead (MF1S50YYX_V1, 8.6.3). So a blank key means "not in this dump", not a key of zeros.
 * @returns {{sector: number, keyA: string|null, keyB: string|null, keyBIsData: boolean}[]}
 */
export function getSectorKeys(dump) {
    return Array.from({ length: dump.card.sectors }, (_, sector) => {
        const at = (firstBlockOf(sector) + blocksIn(sector) - 1) * 16;
        const read = (start) => {
            const key = isKnown(dump.known, start, start + 6) ? hexRange(dump, start, start + 6, '') : BLANK;
            return key === BLANK ? null : key;
        };
        const access = getAccess(dump, sector);
        return { sector, keyA: read(at), keyB: read(at + 10), keyBIsData: Boolean(access?.valid) && !keyBUsable(access.groups) };
    });
}

/** Distinct keys that can log in, in the order they appear. */
export function collectKeys(dumps) {
    const keys = dumps.filter(({ card }) => card.keyed).flatMap(getSectorKeys)
        .flatMap(({ keyA, keyB, keyBIsData }) => [keyA, keyBIsData ? null : keyB]);
    return [...new Set(keys.filter(Boolean))];
}

/**
 * Reads a key list: one key per line, as in .dic and .keys files. Comments and anything else are left out.
 * @returns {string[]} Distinct keys, in order
 */
export const parseKeys = (text) => [...new Set(text.split(/\r?\n/).map((line) => line.replace(/[#;].*/, '').replace(/[\s:]/g, '').toUpperCase()).filter((key) => /^[0-9A-F]{12}$/.test(key)))];

/** Text key list: one key per line, as read by Proxmark3 (.dic) and MIFARE Classic Tool (.keys). */
export const serializeKeys = (keys) => new TextEncoder().encode(`# MifareLab\n${keys.join('\n')}\n`);
