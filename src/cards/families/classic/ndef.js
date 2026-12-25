import { blocksIn, encodeAccess, firstBlockOf } from '../../../core/classic';
import { MAD_AREAS, NDEF_AID, decodeMad, joinSectors, madCrc } from '../../../core/mad';

/** MIFARE Classic: sectors with the NDEF application ID, in one run that may step over sector 16 (AN1304, 6.1). */
export function ndefArea(dump) {
    const sectors = decodeMad(dump)?.sectors.filter(({ aid }) => aid === NDEF_AID).map(({ sector }) => sector) ?? [];
    if (!sectors.length) return null;
    if (sectors.some((sector, i) => i && sector !== sectors[i - 1] + (sectors[i - 1] === 15 ? 2 : 1))) return { problem: 'notContiguous' };
    const gpbAt = (firstBlockOf(sectors[0]) + blocksIn(sectors[0]) - 1) * 16 + 9;
    const gpb = dump.known[gpbAt] ? dump.bytes[gpbAt] : 0x40;
    if (gpb >> 6 !== 1) return { problem: 'version' };
    if (gpb & 0x0c || ![0, 3].includes(gpb & 3)) return { problem: 'noAccess' };
    return { ...joinSectors(dump, sectors), readOnly: (gpb & 3) === 3 };
}

/** Where a message can go on an open card. */
export function ndefRoom(dump) {
    const area = ndefArea(dump);
    return area && !area.problem ? { room: area.bytes.length, start: 0, area } : null;
}

/** Sectors after the directory that a new tag uses. */
const ndefSectors = (card) => Array.from({ length: card.sectors }, (_, sector) => sector).filter((sector) => sector && sector !== 16);
/** Bytes a new tag has for the message and its header. */
export const tagRoom = (card) => ndefSectors(card).reduce((sum, sector) => sum + (blocksIn(sector) - 1) * 16, 0);

const PUBLIC_MAD_KEY = [0xa0, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5];
const PUBLIC_NDEF_KEY = [0xd3, 0xf7, 0xd3, 0xf7, 0xd3, 0xf7];
const FACTORY_KEY = new Array(6).fill(0xff);

/** Directory, public keys and access bits as in AN1304 and AN1305; key B stays the one from the factory. */
export function createTag(card, message, wrap) {
    const bytes = new Uint8Array(card.units * 16);
    const isLarge = card.sectors > 16;
    const uid = [0, 0, 0, 1];
    bytes.set([...uid, 1, card.sak[0] | 0x80, card.atqa ?? 0x04, 0x00]);
    // Only the sectors the message needs are given to NDEF.
    const data = wrap(message, tagRoom(card));
    const used = [];
    for (let room = 0, i = 0; room < data.length; i++) {
        used.push(ndefSectors(card)[i]);
        room += (blocksIn(used.at(-1)) - 1) * 16;
    }
    for (const { start, end, first, last } of MAD_AREAS.slice(0, isLarge ? 2 : 1)) {
        for (let sector = first; sector <= last; sector++) {
            const aid = used.includes(sector) ? NDEF_AID : sector < card.sectors ? 0 : 0x0005;
            bytes.set([aid & 255, aid >> 8], start + 2 + (sector - first) * 2);
        }
        bytes[start] = madCrc(bytes.subarray(start + 1, end));
    }
    let at = 0;
    for (const sector of used) {
        const start = firstBlockOf(sector) * 16;
        const length = (blocksIn(sector) - 1) * 16;
        bytes.set(data.slice(at, at + length), start);
        at += length;
    }
    for (let sector = 0; sector < card.sectors; sector++) {
        const trailer = (firstBlockOf(sector) + blocksIn(sector) - 1) * 16;
        const isDirectory = sector === 0 || (isLarge && sector === 16);
        const parts = isDirectory ? [PUBLIC_MAD_KEY, ['100', '100', '100', '011'], isLarge ? 0xc2 : 0xc1]
            : used.includes(sector) ? [PUBLIC_NDEF_KEY, ['000', '000', '000', '011'], 0x40] : [FACTORY_KEY, ['000', '000', '000', '001'], 0x69];
        bytes.set([...parts[0], ...encodeAccess(parts[1]), parts[2], ...FACTORY_KEY], trailer);
    }
    return bytes;
}
