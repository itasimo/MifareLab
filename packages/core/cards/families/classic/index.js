import { isKnown } from '../../../src/bytes';
import { blocksIn, decodeManufacturer, decodeValue, firstBlockOf, isTrailer, permissions, realSak, sectorOfBlock } from '../../../src/classic';
import { getAccess, getValue } from '../../../src/dump';
import { MAD_AREAS, NDEF_AID, decodeMad } from '../../../src/mad';
import { audit } from './audit';
import { describe } from './describe';
import { edit } from './edit';
import { createTag, ndefArea, ndefRoom, tagRoom } from './ndef';
import { OPERATIONS, command } from './simulate';

const VALUE = [['value', 4], ['valueInverted', 4], ['value', 4], ['address', 1], ['addressInverted', 1], ['address', 1], ['addressInverted', 1]];
/** Bytes 11-15 of block 0. Byte 11 is the load modulation status of chips with an EV1 version (MF1S50YYX_V1, figure 14). */
const lastManufacturerBytes = (card) => (card.ev1 ? [['loadMod', 1], ['manufacturer', 4]] : [['manufacturer', 5]]);

/**
 * MIFARE Classic and cards that work like it: blocks of 16 bytes in sectors, each with two keys and access bits.
 *
 * `sak` and `atqa` of a card are what it answers over the air: SAK from AN10833 table 4, ATQA from AN10833 table 3
 * (low byte for a 4-byte ID; bit 0x40 is added for a 7-byte UID). `ev1` marks chips with an EV1 version.
 */
export default {
    id: 'classic',
    order: 10,
    unit: 'block',
    topic: 'classic',
    settingsTopic: 'manufacturer',
    accessTopic: 'access',
    dataTopic: 'dataBlock',
    familyLesson: 'classic',
    unitSize: 16,
    userStart: 1,
    keyed: true,
    fixedSize: true,
    proxmark: 'mfc v2',
    bccAt: 4,
    unknownCard: null,

    readUid({ bytes, known, meta }) {
        const { uidSize } = decodeManufacturer({ bytes, known, meta });
        return isKnown(known, 0, uidSize) ? bytes.slice(0, uidSize) : null;
    },
    identify(dump) {
        const { bytes, known, card } = dump;
        let { atqa = null, sak = null } = dump.meta;
        const { sakAt, atqaAt, uidSize, bccValid } = decodeManufacturer(dump);
        if (sak === null && known[sakAt]) sak = realSak(bytes[sakAt]);
        if (!atqa && card.atqa && card.sak.includes(sak)) atqa = [0, card.atqa | (uidSize === 7 ? 0x40 : 0)];
        else if (!atqa && isKnown(known, atqaAt, atqaAt + 2)) atqa = [bytes[atqaAt + 1], bytes[atqaAt]];
        return { atqa, sak, bccValid };
    },
    sectionsOf: ({ card }) => Array.from({ length: card.sectors }, (_, sector) => ({ sector, first: firstBlockOf(sector), count: blocksIn(sector) })),
    fieldsOf(dump, block) {
        if (block === 0) {
            return decodeManufacturer(dump).uidSize === 7
                ? [['uid', 7], ['sak', 1], ['atqa', 2], ['manufacturer', 1], ...lastManufacturerBytes(dump.card)]
                : [['uid', 4], ['bcc', 1], ['sak', 1], ['atqa', 2], ['manufacturer', 3], ...lastManufacturerBytes(dump.card)];
        }
        if (isTrailer(block)) return [['keyA', 6], ['access', 3], ['userByte', 1], ['keyB', 6]];
        return getValue(dump, block) ? VALUE : [['data', 16]];
    },
    topicOf(dump, block) {
        if (block === 0) return 'manufacturer';
        if (isTrailer(block)) return 'trailer';
        return getValue(dump, block) ? 'valueBlock' : 'dataBlock';
    },
    placeOf(dump, block) {
        const mad = decodeMad(dump);
        if (!mad || isTrailer(block)) return null;
        const sector = sectorOfBlock(block);
        const area = MAD_AREAS.slice(0, mad.crcValid.length).find((entry) => entry.sector === sector);
        if (area) return block === 0 || block < firstBlockOf(sector) ? null : { kind: 'mad', topic: 'mad' };
        const entry = mad.sectors.find((candidate) => candidate.sector === sector);
        if (!entry) return null;
        if (entry.aid === NDEF_AID) return { kind: 'ndef', topic: 'ndef' };
        if (entry.status) return entry.status === 'free' ? { kind: 'free', topic: 'mad' } : null;
        return { kind: 'application', topic: 'mad', aid: entry.aid };
    },
    describe,
    /** A 4-byte ID is a NUID, not a UID. */
    labelOf: (dump, kind) => (kind === 'uid' && decodeManufacturer(dump).uidSize === 4 ? 'nuid' : kind),
    valueOf({ bytes, known }, block) {
        if (block === 0 || isTrailer(block)) return null;
        return isKnown(known, block * 16, block * 16 + 16) ? decodeValue(bytes, block * 16) : null;
    },
    settingsUnits: () => [0],

    chunksOf: ({ bytes }) => Array.from({ length: bytes.length / 16 }, (_, unit) => ({ start: unit * 16, end: unit * 16 + 16, unit })).filter(({ unit }) => unit && !isTrailer(unit)),
    windowsOf(dump) {
        return this.chunksOf(dump).map((chunk) => ({ ...chunk, from: chunk.start }));
    },
    isUserByte: (_dump, at) => at >= 16 && !isTrailer(at >> 4),

    rulesOf(dump, unit) {
        const sector = sectorOfBlock(unit);
        const access = getAccess(dump, sector);
        if (!access) return { state: 'unread' };
        if (!access.valid) return { state: 'invalid' };
        const trailer = isTrailer(unit);
        const group = trailer ? 3 : Math.floor((unit - firstBlockOf(sector)) / ((blocksIn(sector) - 1) / 3));
        const ops = Object.entries(permissions(access.groups, group, unit === 0)).map(([operation, keys]) => [operation, [...keys]]);
        return { state: 'ok', trailer, ops: Object.fromEntries(ops) };
    },
    actorsOf: () => ['A', 'B'],
    audit,
    edit,
    operationsOf: () => OPERATIONS,
    command,
    ndefArea,
    ndefRoom,
    tagRoom,
    createTag,
};
