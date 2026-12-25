import { isKnown, toAscii, toHex } from '@mifarelab/core/bytes';
import { blocksIn, firstBlockOf } from '@mifarelab/core/classic';
import { getFields, getSections, getSummary, getValue, unitCount, unitSize } from '@mifarelab/core/dump';
import { decodeMad } from '@mifarelab/core/mad';

/**
 * Lessons shown the first time a file format or a card type is opened. They use the bytes of the open file.
 * Texts are under `lesson` and `chapter` in the JSON files next to this one.
 *
 * A step has an `id` and optionally:
 * - `at(dump)`: what to point at, as { ranges, unit, kinds, sector }, or null when this file does not have it
 * - `lines(dump)`: lines of the file to show, as [line number, text]
 * - `vars(dump)`: values for its text
 * - `when(dump)`: false leaves the step out
 * - `topic`: guide topic with more about it
 */

const bytesOf = (dump, first, last = first) => [first * unitSize(dump), Math.min(dump.bytes.length, (last + 1) * unitSize(dump))];
const units = (first, last) => (dump) => (first < unitCount(dump) ? { ranges: [bytesOf(dump, first, last)] } : null);

/** The fields of some kinds in one block or page; all of them when no kind is given. */
function fields(dump, unit, ...kinds) {
    if (unit === undefined || unit < 0 || unit >= unitCount(dump)) return null;
    const found = getFields(dump, unit).filter(({ kind }) => !kinds.length || kinds.includes(kind));
    return found.length ? { unit, kinds, ranges: found.map(({ start, end }) => [start, end]) } : null;
}
const at = (unit, ...kinds) => (dump) => fields(dump, unit, ...kinds);
/** First block or page that contains a field of this kind. */
const firstWith = (...kinds) => (dump) => {
    const unit = Array.from({ length: unitCount(dump) }, (_, i) => i).find((i) => i > 3 && getFields(dump, i).some(({ kind }) => kinds.includes(kind)));
    return fields(dump, unit, ...kinds);
};

const isUsed = (dump, unit) => {
    const [start, end] = bytesOf(dump, unit);
    return isKnown(dump.known, start, end) && dump.bytes.subarray(start, end).some(Boolean);
};
const dataBlocks = (dump) => getSections(dump).flatMap(({ first, count }) => Array.from({ length: count - 1 }, (_, i) => first + i)).filter(Boolean);
/** Sector used as the example: the first with data after sector 0, whose blocks often hold the directory. */
const exampleSector = (dump) => getSections(dump).find(({ sector, first, count }) => sector > 0
    && Array.from({ length: count - 1 }, (_, i) => first + i).some((unit) => isUsed(dump, unit)))?.sector ?? 1;
const trailerOf = (sector) => firstBlockOf(sector) + blocksIn(sector) - 1;
const trailer = (...kinds) => (dump) => ({ ...fields(dump, trailerOf(exampleSector(dump)), ...kinds), sector: exampleSector(dump) });

/** First known byte written with two different digits, to show how hexadecimal works. */
function exampleByte({ bytes, known }) {
    const index = bytes.findIndex((byte, i) => known[i] && byte > 15 && byte >> 4 !== (byte & 15));
    return index < 0 ? null : index;
}
function findText({ bytes, known }) {
    let start = 0;
    for (let i = 0; i <= bytes.length; i++) {
        const readable = i < bytes.length && known[i] && bytes[i] > 0x20 && bytes[i] < 0x7f;
        if (readable) continue;
        if (i - start >= 4) return [start, i];
        start = i + 1;
    }
    return null;
}

/** NDEF message of a tag: skips the other data blocks (TLV) that may come before it. */
function ndefRange({ bytes, known, card }) {
    const end = Math.min(bytes.length, (card.userEnd + 1) * 4);
    for (let i = 16; i + 1 < end && isKnown(known, i, i + 2);) {
        const type = bytes[i];
        if (type === 0xfe) return null;
        if (type === 0) {
            i++;
            continue;
        }
        const long = bytes[i + 1] === 0xff;
        const length = long ? bytes[i + 2] * 256 + bytes[i + 3] : bytes[i + 1];
        const next = i + (long ? 4 : 2) + length;
        if (type === 3) return length ? [i, Math.min(end, next + 1)] : null;
        i = next;
    }
    return null;
}

const MAX_LINE = 90;
/** Lines of the opened file that match, or the first ones. */
const lines = (test = /./, max = 6) => ({ file }) => new TextDecoder().decode(file).split(/\r?\n/)
    .map((text, i) => [i + 1, text.length > MAX_LINE ? `${text.slice(0, MAX_LINE)}…` : text])
    .filter(([, text]) => test.test(text)).slice(0, max);
/** Start of a binary file: position, bytes and text. */
const hexLines = ({ file }) => [0, 16, 32, 48].filter((start) => start < file.length).map((start) => {
    const row = [...file.subarray(start, start + 16)];
    return [start, `${row.map(toHex).join(' ')}`];
});

const isClassic = ({ card }) => card.keyed;
const isUltralight = ({ card }) => card.family === 'ultralight';
const isSt = ({ card }) => card.family === 'st25tb';
const size = (dump) => ({ size: dump.bytes.length, card: dump.card.name, count: unitCount(dump), sectors: dump.card.sectors });
const perLine = (dump) => ({ digits: unitSize(dump) * 2, bytes: unitSize(dump) });

const SHARED = {
    dynamicLocks: { id: 'dynamicLocks', topic: 'lock', when: ({ card }) => Boolean(card.locks), at: (dump) => fields(dump, dump.card.locks.page, 'lock') },
    config: { id: 'config', topic: 'config', at: firstWith('config') },
    password: { id: 'password', topic: 'password', at: firstWith('pwd') },
};
/** Counters outside the memory are only in files that save them. */
const counterValues = ({ meta: { counters } }) => (counters ? { note: ['counterValues', { values: counters.map(({ value }) => value).join(', ') }] } : null);

export const CHAPTERS = [
    { id: 'basics', group: 'start', icon: 'waves', demo: 'transit', steps: [
        { id: 'welcome', topic: 'nfc', vars: size },
        { id: 'bytes', topic: 'hex', at: (dump) => {
            const index = exampleByte(dump);
            return index === null ? null : { ranges: [[index, index + 1]] };
        }, vars: (dump) => {
            const byte = dump.bytes[exampleByte(dump) ?? 0];
            return { hex: toHex(byte), high: byte >> 4, low: byte & 15, value: byte };
        } },
        { id: 'text', topic: 'hex', at: (dump) => {
            const range = findText(dump);
            return range && { ranges: [range], note: ['textFound', { text: Array.from(dump.bytes.subarray(...range), toAscii).join('') }] };
        } },
        { id: 'order', topic: 'hex' },
        { id: 'identity', topic: 'uid', at: (dump) => fields(dump, 0, 'uid'), vars: (dump) => ({ count: getSummary(dump).uid?.length ?? 4 }) },
    ] },

    { id: 'bin', group: 'files', icon: 'file', demo: 'transit', steps: [
        { id: 'binRaw', topic: 'formats', lines: hexLines, at: units(0, 0) },
        { id: 'binSize', topic: 'cards', vars: (dump) => ({ ...size(dump), file: dump.file.length }) },
        { id: 'binLimits', topic: 'dump' },
    ] },
    { id: 'eml', group: 'files', icon: 'text', demo: 'hotel', steps: [
        { id: 'emlLines', topic: 'formats', lines: lines(), at: units(0, 0), vars: perLine },
        { id: 'emlOrder', lines: lines(undefined, 4), at: units(3, 3) },
        { id: 'emlLimits', topic: 'dump' },
    ] },
    { id: 'mct', group: 'files', icon: 'phone', demo: 'badge', steps: [
        { id: 'mctSectors', topic: 'sector', lines: lines(), at: units(0, 3) },
        { id: 'mctUnknown', topic: 'dump', lines: lines(/-/, 4), at: (dump) => {
            const start = dump.known.indexOf(0);
            return start < 0 ? null : { ranges: [bytesOf(dump, start >> 4)] };
        } },
        { id: 'mctLimits', topic: 'manufacturer', at: at(0) },
    ] },
    { id: 'flipper', group: 'files', icon: 'waves', demo: 'link', steps: [
        { id: 'flipperHeader', topic: 'formats', lines: lines(/^(Filetype|Version|Device type|Mifare Classic type|NTAG\/Ultralight type|Data format version):/) },
        { id: 'flipperIdentity', topic: 'sak', when: (dump) => !isSt(dump), lines: lines(/^(UID|ATQA|SAK):/), at: at(0, 'uid') },
        { id: 'flipperBlocks', topic: 'dump', when: isClassic, lines: lines(/^Block \d+:/, 4), at: units(0, 3) },
        { id: 'flipperPages', topic: 'dump', when: isUltralight, lines: lines(/^(Pages|Page \d+)/), at: units(0, 3) },
        { id: 'flipperSt', topic: 'srix', when: isSt, lines: lines(/^(UID|ST25TB Type|Block [0-2]|System OTP Block):/), at: units(0, 2) },
        { id: 'flipperExtra', topic: 'counter', when: isUltralight, lines: lines(/^(Signature|Mifare version|Counter|Tearing)/, 8) },
    ] },
    { id: 'pm3json', group: 'files', icon: 'rows', demo: 'city', steps: [
        { id: 'jsonShape', topic: 'formats', lines: lines(/"(Created|FileType|Card|blocks|SectorKeys)"/) },
        { id: 'jsonCard', topic: 'atqa', lines: lines(/"(UID|ATQA|SAK|Version|Signature|Counter\d)"/, 7), at: at(0, 'uid') },
        { id: 'jsonBlocks', topic: 'dump', lines: lines(/^\s*"\d+": "/, 4), at: units(0, 3) },
        { id: 'jsonKeys', topic: 'keys', when: isClassic, lines: lines(/"(KeyA|KeyB|AccessConditions)"/, 3), at: at(3) },
    ] },

    { id: 'classic', group: 'cards', icon: 'grid', demo: 'transit', steps: [
        { id: 'classicMap', topic: 'classic', at: units(0, 3), vars: size },
        { id: 'manufacturer', topic: 'manufacturer', at: at(0, 'uid') },
        { id: 'checks', topic: 'bcc', at: at(0, 'bcc', 'sak', 'atqa') },
        { id: 'data', topic: 'dataBlock', at: (dump) => {
            const unit = dataBlocks(dump).find((block) => block > 2 && isUsed(dump, block) && !getValue(dump, block));
            return fields(dump, unit ?? 4);
        } },
        { id: 'value', topic: 'valueBlock', at: (dump) => fields(dump, dataBlocks(dump).find((block) => getValue(dump, block))) },
        { id: 'trailer', topic: 'trailer', at: (dump) => ({ ranges: trailer()(dump).ranges }) },
        { id: 'keys', topic: 'keys', at: (dump) => ({ ...trailer('keyA', 'keyB')(dump), sector: undefined }) },
        { id: 'access', topic: 'access', at: trailer('access') },
        { id: 'mad', topic: 'mad', at: (dump) => (decodeMad(dump) ? { ranges: [bytesOf(dump, 1, 2)] } : null) },
        { id: 'classicSecurity', topic: 'security' },
    ] },
    { id: 'classicEv1', group: 'cards', icon: 'grid', demo: 'rules', steps: [
        { id: 'extraSectors', topic: 'classic', at: units(64, 71) },
        { id: 'loadMod', topic: 'loadMod', at: at(0, 'loadMod') },
    ] },
    { id: 'classic4k', group: 'cards', icon: 'grid', demo: 'city', steps: [
        { id: 'bigSectors', topic: 'sector', at: units(128, 143) },
        { id: 'bigAccess', topic: 'access', at: (dump) => ({ ...fields(dump, 143, 'access'), sector: 32 }) },
    ] },
    { id: 'plus', group: 'cards', icon: 'grid', demo: 'hotel', steps: [
        { id: 'plusCards', topic: 'plus', at: units(64, 67) },
        { id: 'plusLevels', topic: 'plus', at: () => ({ ranges: [[3 * 16 + 5, 3 * 16 + 6]] }) },
    ] },
    { id: 'ultralight', group: 'cards', icon: 'tag', demo: 'ticket', steps: [
        { id: 'pages', topic: 'ultralight', at: units(0, 3), vars: size },
        { id: 'pagesUid', topic: 'uid', at: () => ({ ranges: [[0, 9]], unit: 0, kinds: [] }) },
        { id: 'lock', topic: 'lock', at: at(2, 'lock') },
        { id: 'otp', topic: 'otp', when: ({ card }) => card.page3 === 'otp', at: at(3, 'otp') },
        { id: 'userPages', topic: 'userPage', at: (dump) => units(4, dump.card.userEnd)(dump), vars: ({ card }) => ({ last: card.userEnd, size: (card.userEnd - 3) * 4 }) },
    ] },
    { id: 'ultralightEv1', group: 'cards', icon: 'hash', demo: 'rides', steps: [
        SHARED.dynamicLocks, SHARED.config, SHARED.password,
        { id: 'threeCounters', topic: 'counter', at: counterValues },
    ] },
    { id: 'ultralightC', group: 'cards', icon: 'key', demo: 'loyalty', steps: [
        SHARED.dynamicLocks,
        { id: 'authC', topic: 'config', at: firstWith('config') },
        { id: 'keyC', topic: 'cardKey', at: firstWith('key') },
        { id: 'memoryCounter', topic: 'counter', at: firstWith('counter') },
    ] },
    { id: 'ultralightAes', group: 'cards', icon: 'key', demo: 'secure', steps: [
        SHARED.dynamicLocks,
        { id: 'authAes', topic: 'config', at: firstWith('config') },
        { id: 'keyAes', topic: 'cardKey', at: firstWith('key') },
        { id: 'threeCounters', topic: 'counter', at: counterValues },
    ] },
    { id: 'ntag', group: 'cards', icon: 'bookmark', demo: 'poster', steps: [
        { id: 'cc', topic: 'cc', at: at(3, 'cc') },
        { id: 'ndef', topic: 'ndef', at: (dump) => {
            const range = ndefRange(dump);
            return range && { ranges: [range] };
        } },
        SHARED.dynamicLocks,
        { ...SHARED.config, when: ({ card }) => Boolean(card.config) },
        { ...SHARED.password, when: ({ card }) => Boolean(card.config) },
        { id: 'readCounter', topic: 'counter', when: ({ card }) => Boolean(card.config) },
        { id: 'memoryCounter', topic: 'counter', when: ({ card }) => !card.config, at: firstWith('counter') },
    ] },
    { id: 'srix', group: 'cards', icon: 'hash', demo: 'canteen', steps: [
        { id: 'srixMap', topic: 'srix', at: units(0, 6), vars: ({ card }) => ({ count: card.memoryUnits(card) }) },
        { id: 'srixUid', topic: 'uid' },
        { id: 'srixOtp', topic: 'stOtp', when: ({ card }) => card.reloads, at: at(0) },
        { id: 'srixCounters', topic: 'stCounter', at: units(5, 6) },
        { id: 'srixData', topic: 'stBlock', at: units(7, 15) },
        { id: 'srixLock', topic: 'stLock', at: (dump) => (dump.bytes.length === dump.card.units * 4 ? fields(dump, dump.card.units - 1, 'stLock') : null) },
    ] },
];

/** @returns {string[]} Chapters that explain an open file, in reading order */
export const chaptersOf = ({ format, card }) => ['basics', format, card.familyLesson, card.lesson].filter((id) => CHAPTERS.some((chapter) => chapter.id === id));

const FINISH = { id: 'finish', chapter: null };

/** All the steps of some chapters for this file, with a closing one. */
export const stepsOf = (chapters, dump) => [
    ...chapters.flatMap((id) => CHAPTERS.find((chapter) => chapter.id === id).steps.filter(({ when }) => !when || when(dump)).map((step) => ({ ...step, chapter: id }))),
    FINISH,
];

/** Current step with everything worked out for this file. `missing` is set when the file lacks what it explains. */
export function resolveStep({ chapters, index }, dump) {
    const steps = stepsOf(chapters, dump);
    const step = steps[Math.min(index, steps.length - 1)];
    const target = step.at?.(dump);
    return { ...step, steps, ranges: [], ...target, missing: target === null, vars: step.vars?.(dump) ?? {}, lines: step.lines?.(dump) ?? [] };
}
