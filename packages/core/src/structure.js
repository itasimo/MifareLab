import { hexRange, isKnown } from './bytes';
import { CHECKSUMS, MIN_EVIDENCE, storedChecksum } from './checksums';
import { blocksIn, firstBlockOf, permissions, sectorOfBlock } from './classic';
import { TYPES, readField } from './decoders';
import { getAccess, getFields, getSections, getUid, getValue, unitCount, unitSize } from './dump';
import { getSectorKeys } from './keys';
import { MAD_AREAS, NDEF_AID, clusterKey, decodeMad } from './mad';
import { locateNdef } from './ndef';

/**
 * Automatic analysis: turns a dump into a list of named, typed fields that refer to each other, the way a
 * decompiler turns machine code into variables. Each pass claims bytes that no earlier pass did, so what is
 * certain (the user, the data sheets, a template) wins over what is worked out from the content.
 *
 * @typedef {Object} Field
 * @property {string} id Place of the field, stable while it does not move
 * @property {number} start @property {number} end
 * @property {string} type Key of TYPES
 * @property {string} name Identifier, unique in the dump
 * @property {'user'|'spec'|'plugin'|'template'|'auto'} source
 * @property {'certain'|'likely'|'guess'} trust How sure an automatic field is
 * @property {string} [role] What the field is for: a kind from getFields, or one set below
 * @property {{kind: 'copyOf'|'covers'|'sector'|'sameKey'|'uid', start: number, end: number}[]} refs
 */

/** Fields that somebody defined, not the analysis. */
const isGiven = ({ source }) => ['user', 'plugin', 'template'].includes(source);

const DAY = 86400;
const YEAR = 365.25 * DAY;
const MAX_STEP = 1000;

export const fieldId = ({ start, bits }) => (bits ? `${start}.${bits[0]}` : `${start}`);

/** Turns any text into an identifier. */
export const toIdentifier = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, '_$1');

/** Bits taken by a field, counted from the start of the dump. */
const bitSpan = ({ start, end, bits }) => (bits ? [start * 8 + bits[0], start * 8 + bits[0] + bits[1]] : [start * 8, end * 8]);
export const overlap = (a, b) => {
    // Lowest-bit-first fields count their bits the other way round, so against others they take whole bytes.
    if (Boolean(a.lsb) !== Boolean(b.lsb) || !a.bits || !b.bits) return a.start < b.end && b.start < a.end;
    const [[from, to], [otherFrom, otherTo]] = [bitSpan(a), bitSpan(b)];
    return from < otherTo && otherFrom < to;
};

/**
 * @param {import('./dump').Dump} dump
 * @param {{siblings?: Object[], user?: Object[], template?: Object}} [options] `siblings` are other dumps of the same
 *   card from oldest to newest, `user` the fields the user defined, which replace automatic ones, `plugins` those that scripts found,
 *   `peers` other cards of the same system, whose checksums follow the same rules,
 *   `minTrust` the least sure ideas to show
 * @returns {{fields: Field[], records: {name: string, units: number[]}[], profile: Object, access: Map}}
 */
export function analyze(dump, { siblings = [], user = [], template = null, plugins = [], peers = [], minTrust = 'guess' } = {}) {
    const same = siblings.filter(({ family, bytes }) => family === dump.family && bytes.length === dump.bytes.length);
    const given = [
        ...user.map((field) => ({ ...field, source: 'user', trust: 'certain' })),
    ];
    // Scripts look at the content, so they know better than a template; what the user says wins over both.
    for (const [source, fields] of [['plugin', plugins], ['template', template?.fields ?? []]]) {
        given.push(...fields.filter((field) => !given.some((other) => overlap(field, other))).map((field) => ({ ...field, source, trust: 'certain' })));
    }
    // Renaming a field must not hide what it is. So given fields first try to match one that the analysis finds by
    // itself, and only those that do not claim their bytes up front.
    let claimed = [];
    for (;;) {
        const work = runPasses(new Workspace(dump, same, peers.filter(({ family, bytes }) => family === dump.family && bytes.length === dump.bytes.length)), claimed);
        const missing = given.filter((field) => !claimed.includes(field) && !work.redefine(field));
        if (!missing.length) return finish(work, minTrust);
        claimed = [...claimed, ...missing];
    }
}

function runPasses(work, claimed) {
    for (const field of claimed.filter(({ source }) => source === 'user')) work.add(field, true);
    addSpecified(work);
    for (const field of claimed.filter(({ source }) => source !== 'user')) work.add(field, true);
    addDirectory(work);
    addNdef(work);
    addValues(work);
    addUidCopies(work);
    addTexts(work);
    addChecksums(work);
    addAddressChecks(work);
    addBlockChecks(work);
    addColumns(work);
    addChanges(work);
    addDates(work);
    addMasks(work);
    addPointers(work);
    addDayCounts(work);
    addBlockCopies(work);
    addDense(work);
    addRest(work);
    return work;
}

const TRUST = ['guess', 'likely', 'certain'];

function finish(work, minTrust) {
    // Below the level the user asked for, an idea is not shown: the bytes stay without a meaning.
    for (const field of work.fields) {
        if (field.source === 'auto' && TRUST.indexOf(field.trust) < TRUST.indexOf(minTrust)) Object.assign(field, { type: 'hex', role: 'unknown', base: 'data', refs: [] });
    }
    const fields = nameFields(work);
    linkCopies(work, fields);
    return { fields, records: findRecords(work, fields), profile: describeCard(work, fields) };
}

/** The dump being analyzed and the bytes already claimed. */
class Workspace {
    constructor(dump, siblings, peers) {
        const { bytes, known, card } = dump;
        Object.assign(this, { dump, bytes, known, keyed: card.keyed, siblings, peers, size: unitSize(dump), count: unitCount(dump), fields: [], taken: new Uint8Array(bytes.length) });
        // Every dump of the card in order of time, with this one in the place of its own copy.
        const own = siblings.findIndex((other) => other === dump || other.bytes.every((byte, i) => byte === bytes[i]));
        this.all = own < 0 ? [...siblings, dump] : siblings.with(own, dump);
        this.uid = getUid(dump);
        // Areas for data: Classic blocks, or the user memory of an Ultralight in groups of four pages.
        this.chunks = dump.card.chunksOf(dump);
    }

    /** Claims the bytes of a field, unless something already did. User fields may hold unread bytes. */
    add(field, given = false) {
        const { start, end } = field;
        if (start < 0 || end > this.bytes.length || start >= end) return false;
        if (field.bits ? this.fields.some((other) => overlap(other, field)) : !this.isFree(start, end)) return false;
        if (!given && !isKnown(this.known, start, end)) return false;
        this.taken.fill(1, start, end);
        this.fields.push({ refs: [], trust: 'likely', source: 'auto', ...field });
        return true;
    }

    /** Applies the name and type the user gave to a field found on the same bytes. @returns {boolean} Whether there was one */
    redefine(given) {
        const field = this.fields.find(({ start, end, bits }) => start === given.start && end === given.end && !bits && !given.bits);
        if (!field || (field.source === 'spec' && given.source !== 'user')) return false;
        // These roles only say that nothing was known.
        const role = ['padding', 'unknown', 'number', 'dense'].includes(field.role) ? undefined : field.role;
        Object.assign(field, given, { role });
        return true;
    }

    isFree(start, end) {
        for (let i = start; i < end; i++) if (this.taken[i]) return false;
        return true;
    }

    /** Whether the analysis found nothing here yet. Fields given by the user or a template do not count. */
    isOpen(start, end) {
        return this.fields.every((field) => field.end <= start || field.start >= end || isGiven(field));
    }

    /** Chunks still to be explained that were read and hold something. */
    used() {
        return this.chunks.filter(({ start, end }) => this.isOpen(start, end) && isKnown(this.known, start, end) && !isEmpty(this.bytes, start, end));
    }

    /** Whether these bytes were read in every dump of the card. */
    knownEverywhere(start, end) {
        return this.all.every(({ known }) => isKnown(known, start, end));
    }
}

/** Fields fixed by the data sheets. */
const SPEC_TYPES = { counter: 'u16le', stCounter: 'u32le' };
const isBlank = (bytes, start, end) => bytes.subarray(start, end).every((byte) => byte === 0);
/** Never written: chips leave the factory with zeros or, like those of ST, with ones. */
const isEmpty = (bytes, start, end) => isBlank(bytes, start, end) || bytes.subarray(start, end).every((byte) => byte === 0xff);

function addSpecified(work) {
    const { dump } = work;
    for (let unit = 0; unit < work.count; unit++) {
        for (const { kind, start, end } of getFields(dump, unit)) {
            // Values are added later, as a whole block.
            if (kind === 'data' || kind.startsWith('value') || kind.startsWith('address')) continue;
            work.add({ start, end, type: SPEC_TYPES[kind] ?? 'hex', role: kind, source: 'spec', trust: 'certain' }, true);
        }
    }
    // Some cards split the UID, for example with a check byte.
    const [uid, ...rest] = work.fields.filter(({ role }) => role === 'uid');
    for (const { refs } of rest) refs.push({ kind: 'uid', start: uid.start, end: uid.end });
    if (!work.keyed) {
        return;
    }
    const seen = new Map();
    for (const { sector, keyA, keyB, keyBIsData } of getSectorKeys(dump)) {
        const at = (firstBlockOf(sector) + blocksIn(sector) - 1) * 16;
        for (const [key, start] of [[keyA, at], [keyBIsData ? null : keyB, at + 10]]) {
            if (!key) continue;
            const field = work.fields.find((candidate) => candidate.start === start && candidate.source === 'spec');
            if (seen.has(key)) field?.refs.push({ kind: 'sameKey', start: seen.get(key), end: seen.get(key) + 6 });
            else seen.set(key, start);
        }
    }
}

const sectorRange = (sector) => ({ start: firstBlockOf(sector) * 16, end: (firstBlockOf(sector) + blocksIn(sector) - 1) * 16 });

function addDirectory(work) {
    const mad = decodeMad(work.dump);
    if (!mad) return;
    work.mad = mad;
    MAD_AREAS.slice(0, mad.crcValid.length).forEach(({ start, end, first }, area) => {
        work.add({ start, end: start + 1, type: 'hex', role: 'madCrc', source: 'spec', trust: 'certain', refs: [{ kind: 'covers', start: start + 1, end, algorithm: 'crc8_mad', valid: mad.crcValid[area] }] });
        work.add({ start: start + 1, end: start + 2, type: 'u8', role: 'madPublisher', source: 'spec', trust: 'certain', refs: mad.publisher && area === 0 && mad.publisher < work.dump.card.sectors ? [{ kind: 'sector', ...sectorRange(mad.publisher) }] : [] });
        for (const entry of mad.sectors.filter((candidate) => candidate.sector >= first && candidate.sector < first + (end - start - 2) / 2)) {
            const at = start + 2 + (entry.sector - first) * 2;
            work.add({ start: at, end: at + 2, type: 'x16le', role: 'madEntry', sector: entry.sector, source: 'spec', trust: 'certain', refs: [{ kind: 'sector', ...sectorRange(entry.sector) }] });
        }
        // Entries for sectors the card does not have.
        for (let at = start + 2; at < end; at += 2) if (work.isFree(at, at + 2)) work.add({ start: at, end: at + 2, type: 'x16le', role: 'madUnused', source: 'spec', trust: 'certain' });
    });
    // Card holder details (AN10787, 3.5): a byte with kind and length, then the text.
    const names = ['surname', 'given_name', 'sex', 'holder_other'];
    for (const { sector } of mad.sectors.filter(({ status }) => status === 'cardHolder')) {
        const { start, end } = sectorRange(sector);
        for (let at = start; at < end && work.known[at];) {
            const length = work.bytes[at] & 0x3f;
            if (!length || at + 1 + length > end) break;
            work.add({ start: at, end: at + 1, type: 'u8', role: 'holderHeader', trust: 'certain' });
            work.add({ start: at + 1, end: at + 1 + length, type: 'text', role: 'holder', base: names[work.bytes[at] >> 6], trust: 'certain' });
            at += 1 + length;
        }
    }
}

function addNdef(work) {
    for (const { role, ranges, record, text } of locateNdef(work.dump)) {
        const base = { tlvType: 'tlv_type', tlvLength: 'tlv_length', header: `record_${record}_header`, uriPrefix: `record_${record}_prefix`, textHeader: `record_${record}_language`, payload: `record_${record}_payload`, terminator: 'tlv_end' }[role];
        for (const [start, end] of ranges) {
            work.add({ start, end, type: role === 'payload' && text ? 'text' : end - start === 1 ? 'u8' : 'hex', role: 'ndef', part: role, base, trust: 'certain' });
        }
    }
}

/** Value blocks: the number, then its two copies and the address. Equal neighbors are a backup. */
function addValues(work) {
    if (!work.keyed) return;
    for (const { start, unit } of work.chunks) {
        if (!getValue(work.dump, unit) || !work.isFree(start, start + 16)) continue;
        // Sixteen bytes that agree with each other cannot be a coincidence, unless they are nearly all alike.
        work.add({ start, end: start + 4, type: 'i32le', role: 'value', base: 'value', trust: 'certain' });
        work.add({ start: start + 4, end: start + 8, type: 'hex', role: 'valueInverted', base: 'value_inv', trust: 'certain', refs: [{ kind: 'copyOf', start, end: start + 4, inverted: true }] });
        work.add({ start: start + 8, end: start + 12, type: 'i32le', role: 'valueCopy', base: 'value_copy', trust: 'certain', refs: [{ kind: 'copyOf', start, end: start + 4 }] });
        work.add({ start: start + 12, end: start + 16, type: 'hex', role: 'valueAddress', base: 'address', trust: 'certain' });
    }
}

function addUidCopies(work) {
    const { uid, bytes } = work;
    if (!uid) return;
    const patterns = [[uid, false], [uid.toReversed(), true]];
    for (const { start, end } of work.used()) {
        for (const [pattern, reversed] of patterns) {
            for (let at = start; at + pattern.length <= end; at++) {
                if (pattern.every((byte, i) => bytes[at + i] === byte)) work.add({ start: at, end: at + pattern.length, type: 'hex', role: 'uidCopy', base: 'uid_copy', trust: 'certain', refs: [{ kind: 'uid', start: 0, end: 4, reversed }] });
            }
        }
    }
}

const isPrintable = (byte) => byte >= 0x20 && byte < 0x7f;
const MIN_TEXT = 4;

function addTexts(work) {
    const { bytes, known, keyed } = work;
    // Classic strings end with their block; on an Ultralight they run across pages.
    const areas = keyed || !work.chunks.length ? work.chunks : [{ start: work.chunks[0].start, end: work.chunks.at(-1).end }];
    for (const { start, end } of areas) {
        for (let at = start; at < end; at++) {
            let to = at;
            while (to < end && isPrintable(bytes[to]) && known[to] && !work.taken[to]) to++;
            const run = bytes.subarray(at, to);
            // Random bytes are printable one time in three: short runs need letters or digits only, and a clean end.
            const clean = run.length >= 8 || (to === end || bytes[to] === 0 || bytes[to] === 0xff || work.taken[to]);
            const words = run.filter((byte) => /[\w ]/.test(String.fromCharCode(byte))).length;
            if (run.length >= MIN_TEXT && clean && words / run.length >= 0.75 && new Set(run).size > 1) addText(work, at, to, start, end);
            at = Math.max(at, to);
        }
    }
}

/** Adds a string with its padding, or in parts when it holds a date. */
function addText(work, start, end, areaStart, areaEnd) {
    const text = new TextDecoder('latin1').decode(work.bytes.subarray(start, end));
    const written = /\d{4}-\d\d-\d\d|\d\d[/.]\d\d[/.]\d{4}/.exec(text);
    const trust = end - start >= 6 ? 'certain' : 'likely';
    if (written) {
        const [from, to] = [start + written.index, start + written.index + written[0].length];
        if (from > start) work.add({ start, end: from, type: 'text', role: 'text', base: 'text', trust });
        work.add({ start: from, end: to, type: 'text', role: 'date', base: 'date', trust });
        start = to;
    }
    let to = end;
    if (start === areaStart || work.keyed) while (to < areaEnd && work.bytes[to] === 0 && work.known[to] && !work.taken[to]) to++;
    if (start < to) work.add({ start, end: start < end ? to : end, type: 'text', role: 'text', base: 'text', trust });
}

/**
 * Checksums that hold in several different blocks or dumps. One match proves nothing: with this many algorithms
 * and places, some 8-bit one fits every twentieth block by chance.
 */
function addChecksums(work) {
    const { uid } = work;
    const samples = new Map(); // Layout -> contents -> places
    const free = new Set(work.used().map(({ start }) => start));
    const areas = [];
    for (const { start, end } of work.chunks) if (free.has(start)) areas.push(['block', start, end]);
    if (work.keyed) {
        for (const { sector } of getSections(work.dump)) {
            const { start, end } = sectorRange(sector);
            if (sector && work.isOpen(start, end) && isKnown(work.known, start, end)) areas.push(['sector', start, end]);
        }
    }
    for (const [area, start, end] of areas) {
        // This dump comes first: when others hold the same block, the match has to count for it.
        for (const sample of new Set([work.dump, ...work.all, ...work.peers])) {
            const { bytes, known } = sample;
            if (!isKnown(known, start, end)) continue;
            let last = end;
            while (last > start && bytes[last - 1] === 0) last--;
            for (const width of [1, 2]) {
                const places = [['end', end - width, start, end - width], ['start', start, start + width, end]];
                // A checksum right after the data, with only padding behind it
                if (last < end) places.push(['used', last - width, start, last - width]);
                for (const [place, at, from, to] of places) {
                    // A whole sector is always the same place, so less content is enough to tell.
                    if (to - from < 3 || bytes.subarray(from, to).filter(Boolean).length < (area === 'sector' ? 2 : 3)) continue;
                    const key = `${area}:${place}:${width}`;
                    if (!samples.has(key)) samples.set(key, new Map());
                    const content = bytes.subarray(start, end).join();
                    if (!samples.get(key).has(content)) samples.get(key).set(content, { bytes, at, from, to, uid: work.peers.includes(sample) ? getUid(sample) : uid });
                }
            }
        }
    }
    const found = [];
    for (const [key, contents] of samples) {
        const width = Number(key.at(-1));
        const list = [...contents.values()];
        for (const algorithm of CHECKSUMS.filter((entry) => entry.width === width && !entry.inBlock)) {
            for (const order of width === 1 ? ['le'] : ['le', 'be']) {
                for (const useUid of uid ? [false, true] : [false]) {
                    const hits = list.filter(({ bytes, at, from, to, uid: own }) => {
                        const stored = storedChecksum(bytes, at, width, order);
                        // Zero is also what an unused place holds.
                        if (!stored) return false;
                        const data = bytes.subarray(from, to);
                        return algorithm.compute(useUid ? Uint8Array.from([...(own ?? []), ...data]) : data) === stored;
                    });
                    if (!hits.length) continue;
                    // Bits of evidence: what the matches are worth, less the ways to pick them and the rules tried.
                    const evidence = hits.length * width * 8 - log2Choose(list.length, hits.length) - Math.log2(samples.size * CHECKSUMS.filter(({ inBlock }) => !inBlock).length * 2);
                    if (evidence >= MIN_EVIDENCE) found.push({ evidence, width, order, useUid, algorithm, hits });
                }
            }
        }
    }
    for (const { evidence, width, order, useUid, algorithm, hits } of found.sort((a, b) => b.evidence - a.evidence)) {
        for (const { bytes, at, from, to } of hits) {
            if (bytes !== work.bytes) continue;
            work.add({ start: at, end: at + width, type: width === 1 ? 'u8' : `u16${order}`, role: 'checksum', base: 'checksum', trust: evidence > 20 ? 'certain' : 'likely', refs: [{ kind: 'covers', start: from, end: to, algorithm: algorithm.id, withUid: useUid, valid: true }] });
        }
    }
}

/** Below this many bits of evidence a rule tried on every block of a card could hold by chance. */
const MIN_BLOCK_EVIDENCE = 16;

/**
 * Memories with small blocks often give up their first or last byte to check the other three. Many count the
 * number of the block in too, so that a block copied to another address no longer passes. Each rule is tried on
 * every block: one that holds in many of them is no coincidence. Blocks that hide their content another way do not
 * pass, and are left alone.
 */
function addAddressChecks(work) {
    const { bytes, size } = work;
    if (work.keyed || size !== 4) return;
    const units = work.chunks.flatMap(({ start, end }) => Array.from({ length: (end - start) / 4 }, (_, i) => start / 4 + i))
        .filter((unit) => work.isFree(unit * 4, unit * 4 + 4) && isKnown(work.known, unit * 4, unit * 4 + 4) && !isEmpty(bytes, unit * 4, unit * 4 + 4));
    const rules = CHECKSUMS.filter(({ width, addressable }) => width === 1 && addressable)
        .flatMap((rule) => (rule.id.startsWith('xor') ? [0, 1] : [0, 1, -1]).map((sign) => ({ rule, sign })));
    const places = [[0, 1, 4], [3, 0, 3]]; // Check byte, then the data it covers
    let best = null;
    for (const [check, from, to] of places) {
        for (const { rule, sign } of rules) {
            // Without the address, equal blocks are one piece of evidence; with it, every block is another.
            const seen = new Set();
            let tried = 0;
            let hits = 0;
            for (const unit of units) {
                const data = bytes.subarray(unit * 4 + from, unit * 4 + to);
                const key = sign ? unit : data.join();
                if (seen.has(key)) continue;
                seen.add(key);
                tried++;
                if (rule.compute(data, sign * unit) === bytes[unit * 4 + check]) hits++;
            }
            if (hits < 4) continue;
            const evidence = hits * 8 - log2Choose(tried, hits) - Math.log2(rules.length * places.length);
            if (evidence >= MIN_BLOCK_EVIDENCE && evidence > (best?.evidence ?? 0)) best = { evidence, rule, sign, check, from, to };
        }
    }
    if (!best) return;
    work.blockRule = best;
    const { rule, sign, check, from, to } = best;
    const contents = new Map(); // Data -> first block with it
    for (const unit of units) {
        const at = unit * 4;
        const data = bytes.subarray(at + from, at + to);
        if (rule.compute(data, sign * unit) !== bytes[at + check]) continue;
        work.add({ start: at + check, end: at + check + 1, type: 'hex', role: 'checksum', base: 'check', trust: 'certain', refs: [{ kind: 'covers', start: at + from, end: at + to, algorithm: rule.id, offset: sign * unit, valid: true }] });
        // The same data in another block, with its own check, is a backup.
        const key = data.join();
        const first = contents.get(key);
        if (first === undefined) contents.set(key, unit);
        else if (sign && new Set(data).size > 1) work.add({ start: at + from, end: at + to, type: 'hex', role: 'unknown', base: 'data', refs: [{ kind: 'copyOf', start: first * 4 + from, end: first * 4 + to }] });
    }
}

/**
 * Backups in memories with small blocks, where the first byte of each block is a check that also counts the address:
 * between the two copies, some groups of four blocks apart, the content is the same, and the check goes down by as much as the address goes up.
 */
function addBlockChecks(work) {
    const { bytes, size } = work;
    if (work.keyed || size !== 4) return;
    const units = work.chunks.flatMap(({ start, end }) => Array.from({ length: (end - start) / 4 }, (_, i) => start / 4 + i));
    const isUsed = (unit) => work.isFree(unit * 4, unit * 4 + 4) && isKnown(work.known, unit * 4, unit * 4 + 4) && !isEmpty(bytes, unit * 4 + 1, unit * 4 + 4);
    const isPair = (unit, distance) => units.includes(unit + distance) && isUsed(unit) && isUsed(unit + distance)
        && ((bytes[unit * 4] - bytes[(unit + distance) * 4]) & 0xff) === distance && [1, 2, 3].every((i) => bytes[unit * 4 + i] === bytes[(unit + distance) * 4 + i]);
    for (const distance of [4, 8, 12, 16]) {
        for (const first of units) {
            let length = 0;
            while (length < distance && isPair(first + length, distance)) length++;
            // Each block that agrees is worth 32 bits, but small numbers repeat: three in a row leave no doubt.
            if (length < 3) continue;
            for (let unit = first; unit < first + length; unit++) {
                for (const at of [unit * 4, (unit + distance) * 4]) {
                    work.add({ start: at, end: at + 1, type: 'hex', role: 'checksum', base: 'check' });
                    work.add({ start: at + 1, end: at + 4, type: 'hex', role: 'unknown', base: 'data', refs: at === unit * 4 ? [] : [{ kind: 'copyOf', start: unit * 4 + 1, end: unit * 4 + 4 }] });
                }
            }
        }
    }
}

function log2Choose(n, k) {
    let bits = 0;
    for (let i = 0; i < k; i++) bits += Math.log2((n - i) / (i + 1));
    return bits;
}

const plausibleYears = () => {
    const now = Date.now() / 1000;
    return [now - 15 * YEAR, now + 8 * YEAR];
};
const readDate = (bytes, at, type) => {
    const { size, number } = TYPES[type];
    const time = at + size <= bytes.length ? number(bytes.subarray(at, at + size)) : null;
    const [from, to] = plausibleYears();
    return time !== null && time >= from && time <= to ? time : null;
};
const DATE_TYPES = ['unixle', 'unixbe', 'ymd8', 'dmy8', 'dosle', 'dosbe', 'ymd6', 'dmy6'];
/** Dates in 16 bits fit two numbers in three: only a column of them, in a log, can tell. */
const SHORT_DATES = ['dosdatele', 'dosdatebe', 'dmy16le', 'dmy16be'];

/**
 * Logs: at least three blocks in a row with a date, or a number that grows by one, in the same place. In memories
 * with small blocks an entry is often a single block, so they are looked at one by one too.
 */
function addColumns(work) {
    const { bytes } = work;
    // Encrypted areas hold anything, dates included.
    const blocks = work.size === 4 ? work.chunks.filter(({ start, end }) => !isDense(bytes.subarray(start, end))).flatMap(({ start, end }) => Array.from({ length: (end - start) / 4 }, (_, i) => ({ start: start + i * 4, end: start + i * 4 + 4 }))) : [];
    for (const [rows, least] of [[blocks, 4], [work.chunks, 3]]) {
        const runs = [];
        let previous = null;
        for (const row of rows) {
            const partly = isKnown(work.known, row.start, row.end) && !isEmpty(bytes, row.start, row.end) && work.fields.every((field) => field.end <= row.start || field.start >= row.end || field.role === 'checksum' || isGiven(field));
            if (partly && previous) runs.at(-1).push(row);
            else if (partly) runs.push([row]);
            previous = partly;
        }
        for (const run of runs.filter(({ length }) => length >= least)) addColumnsOf(work, run, least);
    }
}

/**
 * The times of a log are spread over the whole of their low half: seconds, or the time of day after a date. When
 * that half is small in every entry, the high half is something else, such as a short date, and the low half a
 * number of its own.
 */
function isSmallTail(bytes, places, type) {
    if (!['unixle', 'unixbe', 'dosle', 'dosbe'].includes(type)) return false;
    return places.length > 2 && places.every((at) => bytes[type.endsWith('le') ? at + 1 : at + 2] < 0x10);
}

/** Places of the values that are not null, in groups that follow each other. */
function stretchesOf(values) {
    const stretches = [];
    values.forEach((value, i) => {
        if (value === null) return;
        if (i && values[i - 1] !== null) stretches.at(-1).push(i);
        else stretches.push([i]);
    });
    return stretches;
}

/** `least` is how many entries in a row make a log. */
function addColumnsOf(work, run, least) {
    const { bytes } = work;
    const length = run[0].end - run[0].start;
    for (const type of [...DATE_TYPES, ...SHORT_DATES]) {
        const { size } = TYPES[type];
        // Short dates are easy to meet by chance, so they need a longer log.
        const shortest = size < 3 ? Math.max(least, 4) : least;
        for (let column = 0; column + size <= length; column++) {
            const times = run.map(({ start }) => readDate(bytes, start + column, type));
            // A log can begin or end next to a block of another kind, such as the pointer to its newest entry.
            for (const stretch of stretchesOf(times)) {
                const found = stretch.map((i) => times[i]);
                // Only small blocks keep a log beside blocks of another kind, and then it needs one more entry.
                const isPart = stretch.length < run.length;
                if ((isPart && least < 4) || stretch.length < (isPart ? Math.max(shortest, 4) : shortest)) continue;
                // Equal bytes everywhere are a constant; dates in a log differ.
                if (new Set(found).size < 2 || Math.max(...found) - Math.min(...found) > 3 * YEAR || isSmallTail(bytes, stretch.map((i) => run[i].start + column), type)) continue;
                const added = stretch.filter((i) => work.add({ start: run[i].start + column, end: run[i].start + column + size, type, role: 'date', base: 'date' }));
                if (added.length === stretch.length) work.logs = [...(work.logs ?? []), { rows: stretch.map((i) => run[i].start), times: found, length }];
            }
        }
    }
    for (const type of ['u16le', 'u16be', 'u8']) {
        const { size, number } = TYPES[type];
        for (let column = 0; column + size <= length; column++) {
            if (run.length < Math.max(least, 3)) break;
            const values = run.map(({ start }) => number(bytes.subarray(start + column, start + column + size)));
            // A ring buffer jumps back once, where the newest entry meets the oldest.
            const jumps = values.slice(1).filter((value, i) => value !== values[i] + 1);
            const isRing = !jumps.length || (values.length > 3 && jumps.length === 1 && jumps[0] === Math.max(...values) - values.length + 1);
            if (isRing) for (const { start } of run) work.add({ start: start + column, end: start + column + size, type, role: 'counter', base: 'sequence' });
        }
    }
}

/** What changed between dumps of the same card: dates that move on, numbers that move a little. */
function addChanges(work) {
    if (work.all.length < 2) return;
    const { bytes } = work;
    for (const { start, end } of work.chunks) {
        const changed = [];
        for (let i = start; i < end; i++) if (!work.taken[i] && work.knownEverywhere(i, i + 1) && work.all.some((other) => other.bytes[i] !== bytes[i])) changed.push(i);
        for (const type of DATE_TYPES) {
            const { size } = TYPES[type];
            for (let at = start; at + size <= end; at++) {
                if (!work.isFree(at, at + size) || !work.knownEverywhere(at, at + size) || !changed.some((i) => i >= at && i < at + size)) continue;
                const times = work.all.map((other) => readDate(other.bytes, at, type));
                if (!times.includes(null) && Math.max(...times) - Math.min(...times) < 400 * DAY) work.add({ start: at, end: at + size, type, role: 'date', base: 'date' });
            }
        }
        const runs = [];
        for (const i of changed.filter((at) => !work.taken[at])) {
            if (runs.at(-1)?.[1] === i) runs.at(-1)[1]++;
            else runs.push([i, i + 1]);
        }
        for (const [from, to] of runs) {
            if (to - from > 4) continue;
            const isZero = (at) => at >= start && at < end && work.isFree(at, at + 1) && work.all.every((other) => other.bytes[at] === 0);
            // Try the exact bytes first, then with a zero next to them: the high byte of a small number.
            const options = [];
            for (const width of [1, 2, 3, 4]) {
                if (width < to - from) continue;
                for (const order of width === 1 ? ['u8'] : [`u${width * 8}le`, `u${width * 8}be`]) {
                    const at = order.endsWith('be') ? to - width : from;
                    const extra = Array.from({ length: width }, (_, i) => at + i).filter((i) => i < from || i >= to);
                    if (width > 2 && extra.length > 1) continue;
                    if (!extra.every(isZero)) continue;
                    const values = work.all.map((other) => TYPES[order].number(other.bytes.subarray(at, at + width)));
                    const step = Math.max(...values.slice(1).map((value, i) => Math.abs(value - values[i])));
                    if (step <= MAX_STEP) options.push({ step, at, width, order, extra: extra.length });
                }
            }
            options.sort((a, b) => a.step - b.step || (a.width === 1) - (b.width === 1) || a.width - b.width);
            const [best] = options;
            if (best) work.add({ start: best.at, end: best.at + best.width, type: best.order, role: 'counter', base: 'counter' });
        }
    }
}

/**
 * Dates in a single dump. A calendar date in BCD is telling. One number in ten looks like a Unix time of the last years,
 * so it needs others close in time in the same column of other blocks, or to start after an empty byte in a block with little else.
 */
function addDates(work) {
    const { bytes } = work;
    const isFree = (at, size) => work.isFree(at, at + size) && isKnown(work.known, at, at + size);
    const isEdge = (at) => work.taken[at] || bytes[at] === 0 || bytes[at] === 0xff;
    const areas = work.chunks.filter(({ start, end }) => !isDense(bytes.subarray(start, end)));
    for (const { start, end } of work.chunks) {
        for (const type of ['ymd8', 'dmy8']) for (let at = start; at + 4 <= end; at++) if (isFree(at, 4) && readDate(bytes, at, type) !== null) work.add({ start: at, end: at + 4, type, role: 'date', base: 'date' });
    }
    const latest = Date.now() / 1000 + YEAR; // What was written on a card already happened
    const columns = new Map(); // Type and column -> places
    for (const { start, end } of areas) {
        for (const type of ['unixle', 'unixbe']) for (let at = start; at + 4 <= end; at++) {
            const time = isFree(at, 4) ? readDate(bytes, at, type) : null;
            if (time === null || time > latest) continue;
            const key = `${type}${at - start}`;
            const isAlone = at === start || isEdge(at - 1);
            columns.set(key, [...(columns.get(key) ?? []), { at, start, end, type, time, isAlone }]);
        }
    }
    const places = [...columns.values()].flatMap((column) => column.map((place) => {
        const distances = column.map(({ time }) => Math.abs(time - place.time)).filter((distance) => distance && distance < YEAR);
        return { ...place, near: distances.length, spread: Math.max(0, ...distances) };
    }));
    // The closer the times, the less it can be chance: this also tells the right column from its neighbors.
    for (const { at, type, near } of places.toSorted((a, b) => b.near - a.near || a.spread - b.spread)) {
        if (near > 1) work.add({ start: at, end: at + 4, type, role: 'date', base: 'date' });
    }
    const repeats = (at) => areas.some(({ start, end }) => Array.from({ length: Math.max(0, end - start - 3) }, (_, i) => start + i).some((other) => bytes[other] !== bytes[at] && [1, 2, 3].every((i) => bytes[other + i] === bytes[at + i])));
    for (const { at, start, end, type, time, near, isAlone } of places) {
        const others = bytes.subarray(start, end).filter((byte, i) => (start + i < at || start + i >= at + 4) && byte !== 0 && byte !== 0xff);
        // Round numbers are more often something else, and the same number with another first byte is part of something longer.
        if (isAlone && time % 256 && (near || (end - start >= 16 && others.length <= 4 && !repeats(at)))) work.add({ start: at, end: at + 4, type, role: 'date', base: 'date', trust: 'guess' });
    }
    for (const { start, end } of areas) {
        for (let at = start; at + 3 <= end; at++) {
            // Only where something starts: at the edge of the block, of another field or after a zero.
            if (!(at === start || work.taken[at - 1] || bytes[at - 1] === 0) || !isFree(at, 3)) continue;
            const type = shortBcdDate(work, at);
            if (type) work.add({ start: at, end: at + 3, type, role: 'date', base: 'date', trust: 'guess' });
        }
    }
}

/** The 4-byte blocks of a memory with small blocks, outside encrypted areas. */
const smallBlocks = (work) => (work.size === 4 ? work.chunks.filter(({ start, end }) => !isDense(work.bytes.subarray(start, end))).flatMap(({ start, end }) => Array.from({ length: (end - start) / 4 }, (_, i) => start / 4 + i)) : []);
const isPlain = (work, unit) => work.isFree(unit * 4, unit * 4 + 4) && isKnown(work.known, unit * 4, unit * 4 + 4) && !isEmpty(work.bytes, unit * 4, unit * 4 + 4);
const toHexWord = (bytes) => `0x${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0').toUpperCase()).join('')}`;
/** Below this many bits of evidence a field read through a mask could be chance. */
const MIN_MASK_EVIDENCE = 12;

/**
 * Fields hidden by XOR with something else of the card, so that the same bytes mean nothing on another card: the
 * UID, or another block. Only what comes out tells: a small number, which random bytes seldom give, and a block
 * that then passes the check of the others. A block that is only near another one is a near copy, not a mask, so
 * other blocks count as masks only with that check.
 */
function addMasks(work) {
    const { bytes, uid } = work;
    const units = smallBlocks(work);
    if (!units.length) return;
    const masks = [];
    if (uid?.length >= 4) {
        for (const [from, reversed] of [[0, false], [uid.length - 4, false], [0, true]]) {
            const source = reversed ? uid.toReversed() : uid;
            const key = source.subarray(from, from + 4).join();
            if (!masks.some((mask) => mask.key === key)) masks.push({ key, bytes: source.subarray(from, from + 4), ref: { kind: 'uid', start: from, end: from + 4, reversed, xor: true } });
        }
    }
    const rule = work.blockRule;
    if (rule) {
        for (const unit of units) {
            const block = bytes.subarray(unit * 4, unit * 4 + 4);
            if (isKnown(work.known, unit * 4, unit * 4 + 4) && new Set(block).size > 2) masks.push({ unit, bytes: block, ref: { kind: 'xorWith', start: unit * 4, end: unit * 4 + 4 } });
        }
    }
    const candidates = units.filter((unit) => isPlain(work, unit));
    const trials = Math.log2(Math.max(1, candidates.length * masks.length));
    for (const unit of candidates) {
        const block = bytes.subarray(unit * 4, unit * 4 + 4);
        let best = null;
        for (const mask of masks) {
            if (mask.unit === unit) continue;
            const open = block.map((byte, i) => byte ^ mask.bytes[i]);
            if (open.every((byte) => byte === 0)) continue; // A copy
            const checked = rule && rule.rule.compute(open.subarray(rule.from, rule.to), rule.sign * unit) === open[rule.check];
            if (mask.unit !== undefined && !checked) continue;
            // The data: all of it, or the bytes the check covers.
            const data = checked ? open.subarray(rule.from, rule.to) : open;
            const zeros = data.filter((byte) => byte === 0).length;
            if (zeros < data.length - 1) continue;
            const evidence = zeros * 8 + (checked ? 8 : 0) - trials;
            if (evidence >= MIN_MASK_EVIDENCE && evidence > (best?.evidence ?? 0)) best = { evidence, mask, open };
        }
        if (best) work.add({ start: unit * 4, end: unit * 4 + 4, type: 'hex', role: 'masked', base: 'masked', trust: 'likely', refs: [best.mask.ref], opened: toHexWord(best.open) });
    }
}

/**
 * The pointer of a log that fills up in a ring: in a block next to it, the only number is the place of the newest
 * entry, or of the next one to write, counted from 0 or from 1. Also when it is masked.
 */
function addPointers(work) {
    for (const { rows, times, length } of work.logs ?? []) {
        if (rows.length < 4) continue;
        const newest = Math.max(...times);
        if (times.filter((time) => time === newest).length > 1) continue;
        const index = times.indexOf(newest);
        const places = new Set([index, index + 1, (index + 1) % rows.length]);
        const target = { kind: 'pointsTo', start: rows[index], end: rows[index] + length };
        for (const at of [rows[0] - length, rows.at(-1) + length]) {
            const masked = work.fields.find((field) => field.role === 'masked' && field.start === at);
            if (masked) {
                const value = parseInt(masked.opened.slice(2), 16);
                if (places.has(value) || places.has(value >>> 24)) Object.assign(masked, { role: 'pointer', refs: [...masked.refs, target] });
                continue;
            }
            if (at < 0 || !work.isFree(at, at + length) || !isKnown(work.known, at, at + length)) continue;
            const used = Array.from({ length }, (_, i) => at + i).filter((i) => work.bytes[i] !== 0 && work.bytes[i] !== 0xff);
            if (used.length === 1 && places.has(work.bytes[used[0]])) work.add({ start: used[0], end: used[0] + 1, type: 'u8', role: 'pointer', base: 'newest', refs: [target] });
        }
    }
}

const EPOCHS = [1970, 1980, 1990, 1995, 1997, 2000];
const isGuess = ({ source, trust }) => source === 'auto' && trust === 'guess';
const COUNTS = [['u16be', 2], ['u16le', 2], ['bcd', 2]];

/**
 * A date of the card counted again in days from an epoch, often beside other data of the same moment. Each place
 * and epoch tried could match by chance, so it counts only where the number repeats in another block too.
 */
function addDayCounts(work) {
    const dates = work.fields.filter(({ role, type }) => role === 'date' && TYPES[type]?.group === 'date' && !TYPES[type].hasTime);
    const lone = dates.filter((field) => !(work.logs ?? []).some(({ rows, length }) => rows.some((row) => field.start >= row && field.start < row + length)));
    if (!lone.length) return;
    const found = new Map(); // Value text -> places
    for (const date of lone) {
        const time = readDate(work.bytes, date.start, date.type);
        if (time === null) continue;
        for (const epoch of EPOCHS) {
            const days = Math.round((time - Date.UTC(epoch, 0, 1) / 1000) / DAY);
            if (days < 365 || days > 9999) continue;
            for (const { start, end } of work.chunks) {
                for (let at = start; at + 2 <= end; at += 2) {
                    if (!isKnown(work.known, at, at + 2) || work.fields.some((field) => field.start < at + 2 && field.end > at && !isGuess(field))) continue;
                    for (const [type] of COUNTS) {
                        if (TYPES[type].number(work.bytes.subarray(at, at + 2)) !== days) continue;
                        const key = `${type} ${epoch} ${date.start}`;
                        found.set(key, [...(found.get(key) ?? []), { at, type, epoch, date }]);
                    }
                }
            }
        }
    }
    for (const places of found.values()) {
        if (places.length < 2) continue;
        // A match that repeats says more than a lone guess on the same bytes.
        for (const { at } of places) {
            for (const field of work.fields.filter((other) => other.start < at + 2 && other.end > at && isGuess(other))) {
                work.fields.splice(work.fields.indexOf(field), 1);
                work.taken.fill(0, field.start, field.end);
            }
        }
        for (const { at, type, epoch, date } of places) work.add({ start: at, end: at + 2, type, role: 'days', base: 'days', trust: 'guess', refs: [{ kind: 'daysOf', start: date.start, end: date.end, epoch }] });
    }
}

/** In memories with small blocks, data is often kept twice or more, anywhere: each later block is a copy. */
function addBlockCopies(work) {
    const first = new Map();
    for (const unit of smallBlocks(work)) {
        if (!isPlain(work, unit)) continue;
        const block = work.bytes.subarray(unit * 4, unit * 4 + 4);
        // Small numbers and repeated bytes are equal by chance.
        if (new Set(block).size < 3) continue;
        const key = block.join();
        if (!first.has(key)) first.set(key, unit);
        else work.add({ start: unit * 4, end: unit * 4 + 4, type: 'hex', role: 'unknown', base: 'data', refs: [{ kind: 'copyOf', start: first.get(key) * 4, end: first.get(key) * 4 + 4 }] });
    }
}

/** The digits of a century, also with the halves of the byte the other way round. */
const CENTURIES = [0x19, 0x20, 0x91, 0x02];

/**
 * Three bytes of BCD can be a date either way round, year first or last. The year goes last when its century
 * follows; otherwise the reading closer to the other dates of the card wins, and year first when there are none.
 */
function shortBcdDate(work, at) {
    const { bytes } = work;
    const [first, last] = ['ymd6', 'dmy6'].map((type) => readDate(bytes, at, type));
    if (first === null || last === null) return first !== null ? 'ymd6' : last !== null ? 'dmy6' : null;
    if (at + 3 < bytes.length && CENTURIES.includes(bytes[at + 3]) && !work.taken[at + 3]) return 'dmy6';
    const others = work.fields.filter(({ role, type }) => role === 'date' && TYPES[type]?.group === 'date').map((field) => readDate(bytes, field.start, field.type)).filter((time) => time !== null);
    if (!others.length) return 'ymd6';
    const distance = (time) => Math.min(...others.map((other) => Math.abs(other - time)));
    return distance(last) < distance(first) ? 'dmy6' : 'ymd6';
}

/** Shannon entropy in bits per byte. */
export function entropy(data) {
    const counts = new Map();
    for (const byte of data) counts.set(byte, (counts.get(byte) ?? 0) + 1);
    let bits = 0;
    for (const count of counts.values()) bits -= (count / data.length) * Math.log2(count / data.length);
    return bits;
}
/** Whether bytes are as varied as random ones of the same length: encrypted, or compressed. */
export const isDense = (data) => data.length >= 16 && entropy(data) >= Math.log2(data.length) - 0.4;

function addDense(work) {
    const groups = new Map();
    for (const chunk of work.used()) {
        const group = work.keyed ? sectorOfBlock(chunk.unit) : chunk.start >> 6;
        groups.set(group, [...(groups.get(group) ?? []), chunk]);
    }
    for (const chunks of groups.values()) {
        const data = Uint8Array.from(chunks.flatMap(({ start, end }) => [...work.bytes.subarray(start, end)]));
        // Sixteen varied bytes happen; a whole sector of them does not.
        if (data.length >= 32 && isDense(data)) for (const { start, end } of chunks) work.add({ start, end, type: 'hex', role: 'dense', base: 'encrypted' });
    }
}

/** Whatever is left: zeros are padding, short numbers get a plain type, the rest stays undefined. */
function addRest(work) {
    const { bytes, known, taken } = work;
    for (const { start, end } of work.chunks) {
        for (let at = start; at < end;) {
            if (taken[at] || !known[at]) {
                at++;
                continue;
            }
            const filled = bytes[at] !== 0;
            let to = at;
            while (to < end && !taken[to] && known[to] && (bytes[to] !== 0) === filled) to++;
            // Bytes never written, on the chips that start from ones
            const ones = (from) => { let last = from; while (last < to && bytes[last] === 0xff) last++; return last - from; };
            if (filled) for (let i = at; i < to; i++) if (ones(i) >= 4) { to = i > at ? i : at + ones(at); break; }
            const isEdge = to === end || taken[to];
            if (!filled || (to - at >= 4 && ones(at) === to - at)) {
                work.add({ start: at, end: to, type: 'hex', role: 'padding', base: 'padding', trust: 'certain' });
            } else if (to - at === 1 && !isEdge && (at - start) % 2 === 0) {
                // A small number followed by its empty high byte
                work.add({ start: at, end: ++to, type: 'u16le', role: 'number', base: 'number', trust: 'guess' });
            } else {
                const type = to - at === 1 ? 'u8' : to - at === 2 ? 'u16le' : 'hex';
                work.add({ start: at, end: to, type, role: type === 'hex' ? 'unknown' : 'number', base: type === 'hex' ? 'data' : 'number', trust: 'guess' });
            }
            at = to;
        }
    }
}

const SPEC_NAMES = { keyA: 'key_a', keyB: 'key_b', userByte: 'gpb', loadMod: 'load_mod', madCrc: 'mad_crc', madPublisher: 'mad_info', madEntry: 'aid', madUnused: 'aid_unused', holderHeader: 'holder_header', stOtp: 'otp', stCounter: 'counter', stLock: 'lock', chipId: 'chip_id' };

/** Gives every field a name of its own: what it is, then its block. */
function nameFields(work) {
    const fields = work.fields.sort((a, b) => a.start - b.start || (a.bits?.[0] ?? 0) - (b.bits?.[0] ?? 0));
    const taken = new Set(fields.map(({ name }) => name).filter(Boolean));
    const bases = new Map();
    for (const field of fields) if (!field.name) {
        const unit = Math.floor(field.start / work.size);
        const base = field.base ?? SPEC_NAMES[field.role] ?? field.role ?? 'data';
        field.wish = field.role === 'madEntry' ? `aid_sector_${field.sector}` : `${base}_${work.dump.card.numberOf(work.dump, unit)}`;
        bases.set(field.wish, (bases.get(field.wish) ?? 0) + 1);
    }
    const used = new Map();
    return fields.map(({ wish, base, sector, ...field }) => {
        void base;
        void sector;
        if (field.name) return { ...field, id: fieldId(field) };
        let name;
        do {
            const turn = used.get(wish) ?? 0;
            used.set(wish, turn + 1);
            // The first is "date_8a" when there are more, so that none looks like the main one.
            name = bases.get(wish) > 1 || taken.has(wish) ? `${wish}${suffix(turn)}` : wish;
        } while (taken.has(name));
        taken.add(name);
        return { ...field, name, id: fieldId(field) };
    });
}
const suffix = (turn) => (turn < 26 ? String.fromCharCode(97 + turn) : `_${turn + 1}`);

/** Blocks with the same content: the later ones are copies, usually a backup. */
function linkCopies(work, fields) {
    const seen = new Map();
    for (const { start, end } of work.chunks) {
        if (!isKnown(work.known, start, end) || isEmpty(work.bytes, start, end) || isDense(work.bytes.subarray(start, end)) === false && new Set(work.bytes.subarray(start, end)).size < 3) continue;
        // Value blocks also store their address, which differs between copies.
        const isValue = work.keyed && getValue(work.dump, start / 16);
        const key = isValue ? `value ${isValue.value} ${sectorOfBlock(start / 16)}` : hexRange(work.dump, start, end);
        if (!seen.has(key)) {
            seen.set(key, start);
            continue;
        }
        const field = fields.find((candidate) => candidate.start === start && candidate.source !== 'spec');
        // An empty purse equals any other empty purse.
        if (field && !(isValue && isValue.value === 0)) field.refs = [...field.refs, { kind: 'copyOf', start: seen.get(key), end: seen.get(key) + (isValue ? 4 : end - start) }];
    }
}

/** Blocks with the same layout share a structure. */
function findRecords(work, fields) {
    const layouts = new Map();
    for (const { start, end, unit } of work.chunks) {
        const inside = fields.filter((field) => field.start < end && field.end > start);
        const own = inside.filter(({ role }) => role !== 'padding');
        if (own.length < 2 || own.some(({ role, source, start: from, end: to }) => role?.startsWith('value') || role === 'ndef' || role === 'dense' || role?.startsWith('holder') || source === 'spec' || from < start || to > end) || own.filter(({ trust }) => trust !== 'guess').length < 2) continue;
        const layout = own.map((field) => [field.start - start, field.end - start, field.type, field.bits]).join('|');
        layouts.set(layout, [...(layouts.get(layout) ?? []), unit]);
    }
    return [...layouts.values()].filter(({ length }) => length > 1).map((units, i) => ({ name: `record_${suffix(i)}`, units }));
}

const MAX_CREDIT = 1e8;
const readValue = (bytes, at) => new DataView(bytes.buffer, bytes.byteOffset + at, 4).getInt32(0, true);

/** Block 0 patterns from the Proxmark3 client (cmdhfmf.c). It confirms them with a login; a file can only show that they match. */
const CHIP_PATTERNS = [
    { name: 'Fudan / clone', test: (hex) => hex.slice(16) === '6263646566676869' },
    { name: 'Fudan FM11RF08S', test: (hex) => /^.{10}080400(0[345].{12}90|0[45].{12}98)$/.test(hex) },
    { name: 'Fudan FM11RF08', test: (hex) => /^.{10}080400(0[34].{12}91|0[123].{12}1D)$/.test(hex) },
    { name: 'Fudan FM11RF32N', test: (hex) => hex.slice(10) === '1802004644533730563031' },
];

/**
 * What the card is, from evidence in its bytes.
 * @returns {{chip: string|null, kinds: {id: string, at: number|null, cluster?: string, sectors?: number[]}[]}}
 *   `at` is a byte that shows it
 */
function describeCard(work, fields) {
    const { dump, keyed, bytes, known, mad } = work;
    const kinds = [];
    const first = (role) => fields.find((field) => field.role === role)?.start ?? null;
    const ndef = first('ndef');
    if (ndef !== null) kinds.push({ id: 'ndef', at: ndef });
    if (mad) {
        const clusters = new Map();
        for (const { sector, aid, status } of mad.sectors) if (!status && aid !== NDEF_AID) clusters.set(clusterKey(aid), [...(clusters.get(clusterKey(aid)) ?? []), sector]);
        for (const [cluster, sectors] of clusters) kinds.push({ id: 'application', cluster, sectors, at: sectorRange(sectors[0]).start });
        const holder = first('holder');
        if (holder !== null) kinds.push({ id: 'holder', at: holder });
    }
    if (keyed) {
        const purse = fields.find(({ role, start }) => {
            // Counters of what is left start near the highest number, which no credit reaches.
            if (role !== 'value' || Math.abs(readValue(bytes, start)) >= MAX_CREDIT) return false;
            const unit = start / 16;
            const sector = sectorOfBlock(unit);
            const access = getAccess(dump, sector);
            if (!access?.valid) return false;
            const group = Math.floor((unit - firstBlockOf(sector)) / ((blocksIn(sector) - 1) / 3));
            const rules = permissions(access.groups, group);
            // Credit that anyone may lower but only the issuer may raise
            return rules.decrement.includes('A') && !rules.increment.includes('A');
        });
        if (purse) kinds.push({ id: 'purse', at: purse.start });
        else if (first('value') !== null) kinds.push({ id: 'values', at: first('value') });
    } else {
        const otp = first('otp');
        // In an NFC tag, what follows the message is what an older one left.
        const counter = ndef === null && fields.find(({ role, start }) => role === 'counter' && start >= 160 && bytes[start]);
        // ST chips count down: a counter below its factory value was used.
        const down = fields.find(({ role, start }) => role === 'stCounter' && known[start + 3] && bytes[start + 3] !== 0xff);
        if ((otp !== null && isKnown(known, otp, otp + 4) && !isBlank(bytes, otp, otp + 4) && ndef === null) || counter || down || dump.meta.counters?.some(({ value }) => value)) kinds.push({ id: 'ticket', at: counter ? counter.start : down?.start ?? otp });
    }
    const records = fields.filter(({ base, role, name }) => role === 'counter' && (base ?? name)?.startsWith('sequence'));
    if (records.length) kinds.push({ id: 'log', at: records[0].start });
    if (first('dense') !== null) kinds.push({ id: 'encrypted', at: first('dense') });
    if (first('uidCopy') !== null) kinds.push({ id: 'uidBound', at: first('uidCopy') });
    if (!kinds.length) {
        const text = first('text');
        const used = work.chunks.find(({ start, end }) => !isEmpty(bytes, start, end));
        kinds.push(used ? { id: 'data', at: text ?? used.start } : { id: 'blank', at: null });
    }
    const block0 = keyed && isKnown(known, 0, 16) ? hexRange(dump, 0, 16, '') : '';
    return { chip: CHIP_PATTERNS.find(({ test }) => block0 && test(block0))?.name ?? null, kinds };
}

/** Fields that refer to a byte range. */
export const referrersOf = (fields, { start, end }) => fields.filter(({ refs }) => refs.some((ref) => ref.start < end && ref.end > start));

/** The value of a field as text, or null when it was not read or its type does not fit. */
export const valueOf = (dump, field) => readField(dump, field)?.text ?? null;
