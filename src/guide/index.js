import { isKnown } from '../core/bytes';
import { firstBlockOf, isTrailer, sectorOfBlock } from '../core/classic';
import { getFields, getValue } from '../core/dump';
import { MAD_AREAS, NDEF_AID, decodeMad } from '../core/mad';

/** Guide contents. The texts are in the JSON files next to this one, under the same names. */
export const GROUPS = [
    { id: 'start', icon: 'waves', topics: ['nfc', 'dump', 'hex', 'security'] },
    { id: 'cards', icon: 'card', topics: ['cards', 'classic', 'plus', 'ultralight', 'ntag'] },
    { id: 'identity', icon: 'tag', topics: ['uid', 'bcc', 'atqa', 'sak'] },
    { id: 'classic', icon: 'grid', topics: ['sector', 'manufacturer', 'loadMod', 'dataBlock', 'valueBlock', 'trailer', 'keys', 'access', 'userByte'] },
    { id: 'ultralight', icon: 'rows', topics: ['userPage', 'lock', 'otp', 'cc', 'config', 'counter', 'password', 'cardKey', 'reserved'] },
    { id: 'content', icon: 'file', topics: ['ndef', 'mad'] },
    { id: 'app', icon: 'pencil', topics: ['editing', 'comparing', 'colors', 'formats'] },
];
export const TOPICS = GROUPS.flatMap(({ topics }) => topics);

export const RELATED = {
    nfc: ['uid', 'atqa', 'sak', 'cards'], dump: ['hex', 'formats'], hex: ['valueBlock', 'dataBlock'], security: ['keys', 'cardKey', 'password'],
    cards: ['classic', 'plus', 'ultralight', 'ntag'], classic: ['sector', 'trailer', 'manufacturer', 'security'], plus: ['classic', 'cardKey', 'trailer'],
    ultralight: ['lock', 'otp', 'counter', 'ntag'], ntag: ['ndef', 'cc', 'password'],
    uid: ['bcc', 'manufacturer', 'atqa'], bcc: ['uid', 'editing'], atqa: ['sak', 'uid'], sak: ['atqa', 'cards'],
    sector: ['trailer', 'keys', 'dataBlock'], manufacturer: ['uid', 'bcc', 'sak', 'atqa'], loadMod: ['manufacturer', 'nfc'],
    dataBlock: ['valueBlock', 'access', 'comparing'], valueBlock: ['access', 'hex', 'comparing'], trailer: ['keys', 'access', 'userByte'],
    keys: ['trailer', 'access', 'security'], access: ['trailer', 'valueBlock'], userByte: ['mad', 'ndef'],
    userPage: ['cc', 'ndef', 'lock'], lock: ['otp', 'userPage'], otp: ['cc', 'counter', 'lock'], cc: ['ndef', 'otp'],
    config: ['password', 'counter', 'lock'], counter: ['otp', 'config'], password: ['config', 'security'], cardKey: ['security', 'config'], reserved: ['config'],
    ndef: ['cc', 'mad', 'userByte'], mad: ['ndef', 'sector', 'userByte'],
    editing: ['bcc', 'valueBlock', 'access'], comparing: ['valueBlock', 'counter'], colors: ['trailer', 'manufacturer'], formats: ['dump'],
};

/** Fields that make up a kind of block, as [field, first byte, last byte]. */
export const LAYOUTS = {
    manufacturer: [['nuid', 0, 3], ['bcc', 4, 4], ['sak', 5, 5], ['atqa', 6, 7], ['manufacturer', 8, 15]],
    valueBlock: [['value', 0, 3], ['valueInverted', 4, 7], ['value', 8, 11], ['address', 12, 12], ['addressInverted', 13, 13], ['address', 14, 14], ['addressInverted', 15, 15]],
    trailer: [['keyA', 0, 5], ['access', 6, 8], ['userByte', 9, 9], ['keyB', 10, 15]],
    lock: [['bcc', 0, 0], ['internal', 1, 1], ['lock', 2, 3]],
};

const TOPIC_BY_FIELD = {
    nuid: 'uid', keyA: 'keys', keyB: 'keys', data: 'dataBlock', value: 'valueBlock', valueInverted: 'valueBlock', address: 'valueBlock',
    addressInverted: 'valueBlock', internal: 'reserved', pwd: 'password', pack: 'password', key: 'cardKey',
};
/** Guide topic that explains a field. */
export const topicOfField = (kind) => TOPIC_BY_FIELD[kind] ?? kind;

/** Guide topic that explains a whole block or page. */
export function topicOfUnit(dump, unit) {
    if (dump.family === 'classic') {
        if (unit === 0) return 'manufacturer';
        if (isTrailer(unit)) return 'trailer';
        return getValue(dump, unit) ? 'valueBlock' : 'dataBlock';
    }
    if (unit === 2) return 'lock';
    const { kind } = getFields(dump, unit)[0];
    return kind === 'data' ? 'userPage' : topicOfField(kind);
}

/**
 * What a standard says about the place of a block.
 * @returns {{kind: 'mad'|'ndef'|'free'|'application', topic: string, aid?: number}|null}
 */
export function placeOfUnit(dump, unit) {
    if (dump.family === 'ultralight') {
        const { bytes, known } = dump;
        const isNdef = isKnown(known, 12, 16) && bytes[12] === 0xe1 && unit >= 4 && unit < 4 + bytes[14] * 2;
        return isNdef ? { kind: 'ndef', topic: 'ndef' } : null;
    }
    const mad = decodeMad(dump);
    if (!mad || isTrailer(unit)) return null;
    const sector = sectorOfBlock(unit);
    const area = MAD_AREAS.slice(0, mad.crcValid.length).find((entry) => entry.sector === sector);
    if (area) return unit === 0 || unit < firstBlockOf(sector) ? null : { kind: 'mad', topic: 'mad' };
    const entry = mad.sectors.find((candidate) => candidate.sector === sector);
    if (!entry) return null;
    if (entry.aid === NDEF_AID) return { kind: 'ndef', topic: 'ndef' };
    if (entry.status) return entry.status === 'free' ? { kind: 'free', topic: 'mad' } : null;
    return { kind: 'application', topic: 'mad', aid: entry.aid };
}

/**
 * Short name for what a block or page holds. For data blocks it is a guess based on their bytes.
 * @returns {{key: string, vars?: Object}} Text key
 */
export function typeOfUnit(dump, unit) {
    const { bytes, known, family } = dump;
    const topic = topicOfUnit(dump, unit);
    if (topic === 'manufacturer' || topic === 'trailer') return { key: `type.${topic}` };
    if (topic === 'valueBlock') return { key: 'type.value', vars: { value: getValue(dump, unit).value } };
    if (topic !== 'dataBlock' && topic !== 'userPage') return { key: `field.${unit === 2 ? 'lock' : getFields(dump, unit)[0].kind}` };
    const size = family === 'classic' ? 16 : 4;
    const [start, end] = [unit * size, (unit + 1) * size];
    if (!known.subarray(start, end).some(Boolean)) return { key: 'type.unread' };
    const place = placeOfUnit(dump, unit)?.kind;
    if (place === 'mad') return { key: 'type.mad' };
    const data = bytes.subarray(start, end);
    if (isKnown(known, start, end) && data.every((byte) => byte === 0)) return { key: 'type.empty' };
    if (place === 'ndef') return { key: 'type.ndef' };
    // Text padded with zeros. A page is too short to tell.
    const used = data.filter(Boolean);
    const isText = family === 'classic' && isKnown(known, start, end) && used.length >= 4 && used.every((byte) => byte >= 0x20 && byte < 0x7f);
    return { key: isText ? 'type.text' : 'type.data' };
}

/** Block or page whose question mark was clicked, or null. */
export const unitOfInfo = (event) => (event.target.dataset?.info === undefined ? null : Number(event.target.dataset.info));
