import { hexRange, isKnown } from './bytes';
import { CHECKSUMS, storedChecksum } from './checksums';
import { blocksIn, firstBlockOf } from './classic';
import { TYPES, readField } from './decoders';
import { getAccess, getCardKey, getUid, unitNumber, unitSize } from './dump';
import { isComparable } from './diff';
import { getSectorKeys } from './keys';
import { decodeMad } from './mad';
import { analyze, overlap } from './structure';

/** Studies many cards of one system: what they share becomes a template, what a card does alone becomes a finding. */

/** Share of the cards that makes something the rule. */
const MAJORITY = 0.8;
/** Below this many cards nobody can be called odd. */
export const MIN_CARDS = 3;
const MAX_PEERS = 12;
const WEIGHTS = { checksum: 5, cloned: 5, access: 4, keys: 3, fixed: 3, range: 2, unusual: 1 };

/** The most common item, and how many times it occurs. */
function mostCommon(items) {
    const counts = new Map();
    for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
}
const isMajority = (count, total) => count < total && count >= Math.max(2, Math.ceil(total * MAJORITY));

/** Joins neighboring places. */
function runsOf(places) {
    const runs = [];
    for (const at of places) {
        if (runs.at(-1)?.[1] === at) runs.at(-1)[1]++;
        else runs.push([at, at + 1]);
    }
    return runs;
}

/**
 * @param {Object[]} dumps Oldest first; only those like the most common kind are used
 * @returns {{cards: {key: string, dump: Object, findings: Object[], score: number}[], skipped: number, fields: Object[],
 *   template: Object|null}|null} Oddest card first; null with fewer than MIN_CARDS cards. A finding is
 *   `{id, start?, end?, sector?, vars}`, with its text under `group.odd`.
 */
export function studyGroup(dumps, name = 'group') {
    const [kind] = mostCommon(dumps.map(({ family, bytes }) => `${family}:${bytes.length}`));
    const sample = dumps.find(({ family, bytes }) => `${family}:${bytes.length}` === kind);
    const usable = dumps.filter((dump) => isComparable(sample, dump));
    const byCard = new Map();
    for (const dump of usable) byCard.set(getCardKey(dump), [...(byCard.get(getCardKey(dump)) ?? []), dump]);
    if (byCard.size < MIN_CARDS) return null;
    // The latest dump speaks for its card.
    const cards = [...byCard].map(([key, all]) => ({ key, all, dump: all.at(-1), findings: [] }));
    // A checksum shows itself by holding on many cards.
    const programs = cards.map((card) => analyze(card.dump, { siblings: card.all, peers: cards.filter((other) => other !== card).slice(0, MAX_PEERS).map(({ dump }) => dump) }));
    const fields = commonFields(cards, programs);
    findFixed(cards);
    findTrailers(cards);
    findChecksums(cards, fields);
    findRanges(cards, fields);
    findClones(cards);
    const studied = cards.map(({ key, dump, findings }) => ({ key, dump, findings, score: findings.reduce((sum, { id }) => sum + WEIGHTS[id], 0) }));
    return { cards: studied.sort((a, b) => b.score - a.score), skipped: dumps.length - usable.length, fields, template: makeTemplate(name, cards, fields) };
}

/** Fields that most cards agree on. Data sheets already describe the others. */
function commonFields(cards, programs) {
    const votes = new Map();
    for (const { fields } of programs) {
        for (const field of fields) {
            if (field.source === 'spec' || ['padding', 'dense', 'unknown', 'ndef', 'valueInverted', 'valueCopy', 'valueAddress'].includes(field.role) || field.trust === 'guess') continue;
            const key = `${field.start}:${field.end}:${field.type}`;
            const vote = votes.get(key) ?? { field, count: 0, names: [] };
            votes.set(key, { ...vote, count: vote.count + 1, names: [...vote.names, field.name] });
        }
    }
    const kept = [];
    for (const { field, count, names } of [...votes.values()].sort((a, b) => b.count - a.count || (b.field.end - b.field.start) - (a.field.end - a.field.start))) {
        if (count * 2 < cards.length || kept.some((other) => overlap(other, field))) continue;
        kept.push({ start: field.start, end: field.end, type: field.type, name: mostCommon(names)[0], role: field.role, refs: field.refs, share: count / cards.length });
    }
    return kept.sort((a, b) => a.start - b.start);
}

/** Places outside the UID and the trailers. */
const isData = (dump, at) => dump.card.isUserByte(dump, at);

function findFixed(cards) {
    const [{ dump: first }] = cards;
    const size = unitSize(first);
    const odd = cards.map(() => []);
    const expected = new Uint8Array(first.bytes.length);
    for (let at = 0; at < first.bytes.length; at++) {
        if (!isData(first, at)) continue;
        const readers = cards.filter(({ dump }) => dump.known[at]);
        const [value, count] = mostCommon(readers.map(({ dump }) => dump.bytes[at]));
        if (!isMajority(count, readers.length)) continue;
        expected[at] = value;
        cards.forEach(({ dump }, i) => { if (dump.known[at] && dump.bytes[at] !== value) odd[i].push(at); });
    }
    cards.forEach(({ dump, findings }, i) => {
        for (const [start, end] of runsOf(odd[i])) {
            // Where the others are empty this card just stores more.
            const isExtra = expected.subarray(start, end).every((byte) => byte === 0);
            const shared = { bytes: expected, known: expected.map(() => 1) };
            findings.push({ id: isExtra ? 'unusual' : 'fixed', start, end, vars: { unit: unitNumber(dump, Math.floor(start / size)), found: hexRange(dump, start, Math.min(end, start + 8)), expected: hexRange(shared, start, Math.min(end, start + 8)) } });
        }
    });
}

function findTrailers(cards) {
    const [{ dump: first }] = cards;
    if (!first.card.keyed) return;
    const keys = cards.map(({ dump }) => getSectorKeys(dump));
    for (let sector = 0; sector < first.card.sectors; sector++) {
        const trailer = (firstBlockOf(sector) + blocksIn(sector) - 1) * 16;
        for (const [name, start] of [['keyA', trailer], ['keyB', trailer + 10]]) {
            const readers = keys.map((list) => list[sector][name]).filter(Boolean);
            const [usual, count] = mostCommon(readers);
            if (!isMajority(count, readers.length)) continue;
            cards.forEach(({ findings }, i) => { if (keys[i][sector][name] && keys[i][sector][name] !== usual) findings.push({ id: 'keys', sector, start, end: start + 6, vars: { sector, key: name === 'keyA' ? 'A' : 'B' } }); });
        }
        const rules = cards.map(({ dump }) => { const access = getAccess(dump, sector); return access && (access.valid ? access.groups.join(' ') : '–'); });
        const readers = rules.filter(Boolean);
        const [usual, count] = mostCommon(readers);
        if (isMajority(count, readers.length)) cards.forEach(({ findings }, i) => { if (rules[i] && rules[i] !== usual) findings.push({ id: 'access', sector, start: trailer + 6, end: trailer + 9, vars: { sector, found: rules[i], expected: usual } }); });
    }
}

/** A checksum that holds on the other cards but not on one: a bad copy, or data changed by hand. */
function findChecksums(cards, fields) {
    for (const field of fields.filter(({ role }) => role === 'checksum')) {
        const { algorithm, start, end, withUid, offset } = field.refs.find(({ kind }) => kind === 'covers');
        const rule = CHECKSUMS.find(({ id }) => id === algorithm);
        const results = cards.map(({ dump }) => {
            const uid = withUid ? getUid(dump) : null;
            if (!isKnown(dump.known, start, end) || !isKnown(dump.known, field.start, field.end) || (withUid && !uid)) return null;
            const data = dump.bytes.subarray(start, end);
            if (!data.some(Boolean)) return null;
            return rule.compute(uid ? Uint8Array.from([...uid, ...data]) : data, offset) === storedChecksum(dump.bytes, field.start, rule.width, field.type.endsWith('le') ? 'le' : 'be');
        });
        const readers = results.filter((result) => result !== null);
        if (isMajority(readers.filter(Boolean).length, readers.length)) cards.forEach(({ findings }, i) => { if (results[i] === false) findings.push({ id: 'checksum', start: field.start, end: field.end, vars: { name: field.name } }); });
    }
}

/** Numbers and dates far from all the others, measured by how spread these are. */
function findRanges(cards, fields) {
    const median = (list) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)];
    for (const field of fields.filter(({ type, role }) => ['number', 'date'].includes(TYPES[type].group) && role !== 'checksum')) {
        const values = cards.map(({ dump }) => readField(dump, field)?.number ?? null);
        const readers = values.filter((value) => value !== null);
        if (readers.length < 6) continue;
        const middle = median(readers);
        const spread = median(readers.map((value) => Math.abs(value - middle)));
        if (!spread) continue;
        cards.forEach(({ dump, findings }, i) => { if (values[i] !== null && Math.abs(values[i] - middle) > 10 * spread) findings.push({ id: 'range', start: field.start, end: field.end, vars: { name: field.name, found: readField(dump, field).text } }); });
    }
}

/** Two cards with different UIDs and the same personal data. */
function findClones(cards) {
    const [{ dump: first }] = cards;
    const varying = Array.from(first.bytes, (_, at) => at).filter((at) => isData(first, at) && new Set(cards.filter(({ dump }) => dump.known[at]).map(({ dump }) => dump.bytes[at])).size > 1);
    // With little that varies, equal cards are just new ones.
    if (varying.length < 6) return;
    const groups = new Map();
    for (const card of cards) {
        const data = varying.map((at) => card.dump.bytes[at]);
        if (data.filter(Boolean).length < 4) continue;
        groups.set(data.join(), [...(groups.get(data.join()) ?? []), card]);
    }
    for (const same of groups.values()) if (same.length > 1) for (const card of same) card.findings.push({ id: 'cloned', vars: { other: same.filter((other) => other !== card).map(({ dump }) => dump.name).join(', ') } });
}

/** Rules to recognize the system: its applications in the directory, or bytes that all cards share. */
function makeTemplate(name, cards, fields) {
    if (!fields.length) return null;
    const [{ dump: first }] = cards;
    const size = unitSize(first);
    const applications = cards.map(({ dump }) => (decodeMad(dump)?.sectors ?? []).filter(({ status }) => !status).map(({ sector, aid }) => `${sector}:${aid.toString(16).toUpperCase().padStart(4, '0')}`));
    let match = [...new Set(applications.flat())].filter((entry) => applications.every((list) => list.includes(entry))).map((entry) => ({ sector: Number(entry.split(':')[0]), aid: entry.split(':')[1] }));
    if (!match.length) {
        const shared = Array.from(first.bytes, (_, at) => at).filter((at) => isData(first, at) && at >= 16 && first.bytes[at] && cards.every(({ dump }) => dump.known[at] && dump.bytes[at] === first.bytes[at]));
        match = runsOf(shared).flatMap(([start, end]) => (Math.floor(start / size) === Math.floor((end - 1) / size) ? [[start, end]] : [[start, (Math.floor(start / size) + 1) * size]])).filter(([start, end]) => end - start >= 3)
            .sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).slice(0, 3).map(([start, end]) => ({ block: Math.floor(start / size), offset: start % size, hex: hexRange(first, start, end, '') }));
    }
    return { name, family: first.family, match, fields: fields.map(({ start, end, type, name: label }) => ({ start, end, type, name: label })) };
}
