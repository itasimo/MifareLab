import { hexRange, isKnown } from './bytes';
import { blocksIn, firstBlockOf, keyBUsable } from './classic';
import { getAccess } from './dump';

const BLANK = '000000000000';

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
    const keys = dumps.filter(({ family }) => family === 'classic').flatMap(getSectorKeys)
        .flatMap(({ keyA, keyB, keyBIsData }) => [keyA, keyBIsData ? null : keyB]);
    return [...new Set(keys.filter(Boolean))];
}

/** Text key list: one key per line, as read by Proxmark3 (.dic) and MIFARE Classic Tool (.keys). */
export const serializeKeys = (keys) => new TextEncoder().encode(`# MifareLab\n${keys.join('\n')}\n`);
