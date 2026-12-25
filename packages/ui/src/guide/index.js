import { textAt } from '@mifarelab/core/text';
import { isKnown } from '@mifarelab/core/bytes';
import { getFields, getValue } from '@mifarelab/core/dump';

/** Guide contents. The texts are in the JSON files next to this one, under the same names. */
export const GROUPS = [
    { id: 'start', icon: 'waves', topics: ['nfc', 'dump', 'hex', 'security'] },
    { id: 'cards', icon: 'card', topics: ['cards', 'classic', 'plus', 'ultralight', 'ntag', 'srix'] },
    { id: 'identity', icon: 'tag', topics: ['uid', 'bcc', 'atqa', 'sak'] },
    { id: 'classic', icon: 'grid', topics: ['sector', 'manufacturer', 'loadMod', 'dataBlock', 'valueBlock', 'trailer', 'keys', 'access', 'userByte'] },
    { id: 'ultralight', icon: 'rows', topics: ['userPage', 'lock', 'otp', 'cc', 'config', 'counter', 'password', 'cardKey', 'reserved'] },
    { id: 'srix', icon: 'hash', topics: ['stBlock', 'stOtp', 'stCounter', 'stLock'] },
    { id: 'content', icon: 'file', topics: ['ndef', 'mad'] },
    { id: 'app', icon: 'pencil', topics: ['editing', 'comparing', 'colors', 'formats'] },
];
export const TOPICS = GROUPS.flatMap(({ topics }) => topics);

export const RELATED = {
    nfc: ['uid', 'atqa', 'sak', 'cards'], dump: ['hex', 'formats'], hex: ['valueBlock', 'dataBlock'], security: ['keys', 'cardKey', 'password'],
    cards: ['classic', 'plus', 'ultralight', 'ntag', 'srix'], classic: ['sector', 'trailer', 'manufacturer', 'security'], plus: ['classic', 'cardKey', 'trailer'],
    ultralight: ['lock', 'otp', 'counter', 'ntag'], ntag: ['ndef', 'cc', 'password'],
    uid: ['bcc', 'manufacturer', 'atqa'], bcc: ['uid', 'editing'], atqa: ['sak', 'uid'], sak: ['atqa', 'cards'],
    sector: ['trailer', 'keys', 'dataBlock'], manufacturer: ['uid', 'bcc', 'sak', 'atqa'], loadMod: ['manufacturer', 'nfc'],
    dataBlock: ['valueBlock', 'access', 'comparing'], valueBlock: ['access', 'hex', 'comparing'], trailer: ['keys', 'access', 'userByte'],
    keys: ['trailer', 'access', 'security'], access: ['trailer', 'valueBlock'], userByte: ['mad', 'ndef'],
    userPage: ['cc', 'ndef', 'lock'], lock: ['otp', 'userPage'], otp: ['cc', 'counter', 'lock'], cc: ['ndef', 'otp'],
    config: ['password', 'counter', 'lock'], counter: ['otp', 'config'], password: ['config', 'security'], cardKey: ['security', 'config'], reserved: ['config'],
    ndef: ['cc', 'mad', 'userByte'], mad: ['ndef', 'sector', 'userByte'],
    srix: ['stOtp', 'stCounter', 'stLock', 'uid'], stBlock: ['stLock', 'comparing'], stOtp: ['stCounter', 'stLock'], stCounter: ['stOtp', 'comparing'], stLock: ['stBlock', 'security'],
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
    addressInverted: 'valueBlock', internal: 'reserved', pwd: 'password', pack: 'password', key: 'cardKey', chipId: 'stLock',
};
/** Guide topic that explains a field. Fields that only one card has lead to the comparison of the cards. */
export const topicOfField = (kind) => TOPIC_BY_FIELD[kind] ?? (TOPICS.includes(kind) ? kind : 'cards');

/** Guide topic that explains a whole block or page. */
export function topicOfUnit(dump, unit) {
    const { card } = dump;
    const kind = mainField(dump, unit);
    return card.topicOf(dump, unit) ?? (kind === 'data' ? card.dataTopic : topicOfField(kind));
}
const mainField = (dump, unit) => dump.card.mainField(unit, dump) ?? getFields(dump, unit)[0].kind;

/**
 * What a standard says about the place of a block.
 * @returns {{kind: 'mad'|'ndef'|'free'|'application', topic: string, aid?: number}|null}
 */
export const placeOfUnit = (dump, unit) => dump.card.placeOf(dump, unit);

/**
 * Short name for what a block or page holds. For data blocks it is a guess based on their bytes.
 * @param {Object|null} [text] Text that passes through it, see findTexts
 * @param {Object[]} [parts] Parts with a certain meaning, see locateParts: they tell what comes after their end
 * @returns {{key: string, vars?: Object}} Text key
 */
export function typeOfUnit(dump, unit, text = null, parts = []) {
    const { bytes, known, card } = dump;
    const topic = topicOfUnit(dump, unit);
    if (topic === 'manufacturer' || topic === 'trailer') return { key: `type.${topic}` };
    if (topic === 'valueBlock') return { key: 'type.value', vars: { value: getValue(dump, unit).value } };
    if (!['dataBlock', 'userPage', 'stBlock'].includes(topic)) return { key: `field.${mainField(dump, unit)}` };
    const size = card.unitSize;
    const [start, end] = [unit * size, (unit + 1) * size];
    if (!known.subarray(start, end).some(Boolean)) return { key: 'type.unread' };
    const place = placeOfUnit(dump, unit)?.kind;
    if (place === 'mad') return { key: 'type.mad' };
    const data = bytes.subarray(start, end);
    if (isKnown(known, start, end) && data.every((byte) => byte === 0)) return { key: 'type.empty' };
    if (text && !text.ndef) return { key: 'type.text' };
    if (place === 'ndef' && (!parts.some(({ kind }) => kind === 'ndef') || textAt(parts.filter(({ kind }) => kind === 'ndef'), start, end))) return { key: 'type.ndef' };
    if (text) return { key: 'type.text' };
    // Text padded with zeros. A page is too short to tell.
    const used = data.filter(Boolean);
    const isText = size >= 16 && isKnown(known, start, end) && used.length >= 4 && used.every((byte) => byte >= 0x20 && byte < 0x7f);
    return { key: isText ? 'type.text' : 'type.data' };
}

/** What the help button explains on each page; elsewhere, the open card. */
export const TOPIC_BY_PAGE = { view: 'editing', analyze: 'colors', structure: 'colors', diff: 'comparing', access: 'access', audit: 'security', create: 'ndef', demos: 'formats', tutorial: 'dump' };

/** Pages that teach, together under one entry of the menu. */
export const isLearning = (page) => ['tutorial', 'demos', 'guide'].includes(page);

/** Block or page whose number was clicked, or null. */
export const unitOfInfo = (event) => (event.target.dataset?.info === undefined ? null : Number(event.target.dataset.info));
