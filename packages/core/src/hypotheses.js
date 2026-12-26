import { isKnown } from './bytes';
import { isTrailer } from './classic';
import { TYPES, readBits } from './decoders';
import { getValue } from './dump';
import { URI_PREFIXES, locateNdef } from './ndef';
import { isDense } from './structure';

/**
 * Turns what the user remembers ("paid 1.50 at 8:15 on 3 December") into fields that could hold it. Nothing here
 * is certain: every result has a score in bits, less what trying so many places would give by chance.
 */

const DAY = 86400;
const DECREASE = /\b(pag\w*|spes\w*|spend\w*|paid|pay|spent|cost\w*|bezahl\w*|ausgegeben|scalat\w*)\b/i;
const INCREASE = /\b(ricaric\w*|caric\w*|versat\w*|top(ped)?[ -]?up|recharg\w*|added|aufgeladen|eingezahlt)\b/i;
/** What a number measures, when it is not money. */
const MEASURES = '(?:°|%|[cmk]?m|k?g|m?l|h|min|s|[mk]?[VWA]|Hz)(?![a-z])';
const LINK_WORDS = /\b(links?|url|sit[oi]|web ?sites?|webseiten?|collegament[oi])\b/i;
/** Addresses: with a scheme, an email, an IP address or a plain domain. */
const ADDRESS = /(?:\b(?:[a-z][a-z\d+.-]*:\/\/|mailto:|tel:)[^\s"“”«»]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\b(?:\d{1,3}(?:\.\d{1,3}){3}|(?:[a-z\d-]+\.)+[a-z]{2,})(?![\w.]*\w)(?::\d+)?(?:\/[^\s"“”«»]*)?)/gi;

/**
 * Reads facts out of a sentence in Italian, English or German.
 * @param {number} [now] Milliseconds, for "today" and "yesterday"
 * @returns {{kind: 'amount'|'time'|'date'|'number'|'text'|'link', raw: string, value: number|string, change?: -1|1}[]} Amounts in
 *   hundredths, times in minutes, dates in days since 1970. A `link` is any link, when the user
 *   does not say which. Words with nothing else to look for are a text
 */
export function parseFacts(sentence, now = Date.now()) {
    const facts = [];
    let rest = sentence;
    const take = (pattern, read) => {
        rest = rest.replace(pattern, (raw, ...groups) => {
            const fact = read(...groups);
            if (!fact) return raw;
            facts.push({ raw: raw.trim(), ...fact });
            return ' | ';
        });
    };
    const amount = (whole, decimals = '') => ({ kind: 'amount', value: Number(whole) * 100 + Number(decimals.padEnd(2, '0') || 0), ...(DECREASE.test(sentence) ? { change: -1 } : INCREASE.test(sentence) && { change: 1 }) });
    const date = (year, month, day) => {
        const time = Date.UTC(year, month - 1, day);
        return new Date(time).getUTCDate() === day && month > 0 && month < 13 ? { kind: 'date', value: time / 1000 / DAY } : null;
    };
    take(/["“”«»]([^"“”«»]+)["“”«»]/g, (text) => ({ kind: 'text', value: text.trim() }));
    rest = rest.replace(ADDRESS, (raw) => {
        const value = raw.replace(/[.,;:!?)]+$/, '');
        facts.push({ raw: value, kind: 'text', value });
        return ' | ';
    });
    take(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g, (year, month, day) => date(Number(year), Number(month), Number(day)));
    take(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4}|\d\d)\b/g, (day, month, year) => date(Number(year) + (year.length === 2 ? 2000 : 0), Number(month), Number(day)));
    const today = new Date(now);
    const days = (back) => ({ kind: 'date', value: Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() - back) / 1000 / DAY });
    take(/\b(oggi|today|heute)\b/gi, () => days(0));
    take(/\b(ieri|yesterday|gestern)\b/gi, () => days(1));
    take(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g, (hours, minutes) => ({ kind: 'time', value: Number(hours) * 60 + Number(minutes) }));
    take(new RegExp(`(?<![\\d.,])(\\d{1,6})[.,](\\d{1,3})(?=\\s*${MEASURES})`, 'gi'), (whole, decimals) => ({ kind: 'number', value: Number(`${whole}.${decimals}`) }));
    take(/(?:€|\$|£|\beuro?s?\b|\beur\b)\s*(\d{1,6})(?:[.,](\d{1,2}))?(?![\d.,])/gi, amount);
    take(/(?<![\d.,])(\d{1,6})(?:[.,](\d{1,2}))?\s*(?:€|\$|£|euro?s?\b|eur\b)/gi, amount);
    take(/(?<![\d.,])(\d{1,6})[.,](\d{2})(?![\d.,])/g, amount);
    take(/(?<![\w.,])(\d{1,10})(?![\w.,]*\d)/g, (digits) => (Number(digits) <= 0xffffffff ? { kind: 'number', value: Number(digits) } : null));
    take(/(?<![\w.,])(\d{1,6})[.,](\d|\d{3})(?![\w.,]*\d)/g, (whole, decimals) => ({ kind: 'number', value: Number(`${whole}.${decimals}`) }));
    const word = !facts.length && LINK_WORDS.exec(sentence);
    if (word) facts.push({ raw: word[0], kind: 'link', value: word[0] });
    const text = sentence.trim();
    if (!facts.length && text.length > 2) facts.push({ raw: text, kind: 'text', value: text });
    return facts;
}

const INTEGERS = ['u8', 'u16le', 'u16be', 'u24le', 'u24be', 'u32le', 'u32be', 'bcd'];
/** How sure a score makes a result. */
export const strengthOf = (score) => (score >= 12 ? 'strong' : score >= 5 ? 'fair' : 'weak');
const MAX_RESULTS = 40;
/** With more places than these for the same small number, showing them helps nobody. */
const MAX_ALIKE = 6;

/** Bits a match is worth. Zeros are common on cards, so an empty high byte proves little. */
const worth = (bytes) => bytes.reduce((bits, byte) => bits + (byte ? 7 : 1), 0);

/**
 * @param {Object[]} siblings Dumps of the same card, oldest first; the one before `dump` shows what changed
 * @param {{offset?: number}} [options] Minutes to add to UTC for the user's clock
 * @returns {{fact: Object, start: number, end: number, type: string, bits?: number[], scale?: number, unit?: string,
 *   before?: number, after: number, why: string, score: number, strength: string}[]} Best first. `why` is a text under
 *   `hypo.why`
 */
export function findHypotheses(dump, siblings, facts, { offset = -new Date().getTimezoneOffset() } = {}) {
    const { bytes, known, card } = dump;
    const position = siblings.findIndex((other) => other === dump || other.bytes.every((byte, i) => byte === bytes[i]));
    const previous = position > 0 ? siblings[position - 1] : position < 0 ? siblings.at(-1) ?? null : null;
    const isUsable = (start, end) => {
        if (start < card.userStart * card.unitSize || end > bytes.length || !isKnown(known, start, end)) return false;
        // Values do not cross blocks on a Classic, and trailers hold keys.
        if (!card.keyed) return true;
        // Of a value block only the first copy counts: the others would say the same thing again.
        return start >> 4 === (end - 1) >> 4 && !isTrailer(start >> 4) && ((start % 16 === 0 && end - start === 4) || !getValue(dump, start >> 4));
    };
    const chance = Math.log2(bytes.length);
    const found = [];
    const add = (fact, where, score, why, extra = {}) => {
        const { start, end } = where;
        const total = score - chance + (previous && isKnown(previous.known, start, end) && why !== 'delta' && fact.kind !== 'text' ? changeBonus(previous, start, end) : 0);
        if (total > 0) found.push({ fact, ...where, why, exact: total, score: Math.max(1, Math.round(total)), ...extra });
    };
    const changeBonus = (other, start, end) => (bytes.subarray(start, end).some((byte, i) => byte !== other.bytes[start + i]) ? 5 : -3);
    const read = (source, type, start, end) => TYPES[type].number(source.bytes.subarray(start, end));

    const dates = facts.filter(({ kind }) => kind === 'date');
    const times = facts.filter(({ kind }) => kind === 'time');
    for (const fact of facts) {
        if (fact.kind === 'text') {
            const value = fact.value.toLowerCase();
            text(fact, value);
            // A tag keeps the start of a link, such as https://, as one byte before the rest.
            URI_PREFIXES.forEach((prefix, code) => prefix && value.startsWith(prefix) && text(fact, value.slice(prefix.length), code));
        }
        if (fact.kind === 'link') links(fact);
        if (fact.kind === 'number' || fact.kind === 'amount') numbers(fact);
        if (fact.kind === 'date') daysOf(fact);
        if (fact.kind === 'time') clock(fact);
    }

    function text(fact, value, before) {
        const wanted = [...new TextEncoder().encode(value)];
        for (let start = before === undefined ? 0 : 1; wanted.length > 1 && start + wanted.length <= bytes.length; start++) {
            if (before !== undefined && !(known[start - 1] && bytes[start - 1] === before)) continue;
            const matches = wanted.every((char, i) => known[start + i] && (bytes[start + i] | (bytes[start + i] >= 65 && bytes[start + i] <= 90 ? 32 : 0)) === char);
            if (matches) add(fact, { start, end: start + wanted.length, type: 'text' }, wanted.length * 7, 'equal');
        }
    }

    function links(fact) {
        const parts = locateNdef(dump);
        for (const { role, record, ranges } of parts) {
            if (role !== 'payload' || !parts.some((part) => part.role === 'uriPrefix' && part.record === record)) continue;
            for (const [start, end] of ranges) add(fact, { start, end, type: 'text' }, chance + 20, 'link');
        }
        // Links written as plain text, outside a message or in what an older one left
        const memory = Array.from(bytes, (byte, i) => (known[i] ? String.fromCharCode(byte) : '\0')).join('');
        for (const { 0: raw, index } of memory.matchAll(/(?:https?:\/\/|www\.)[\x21-\x7e]{3,}/gi)) add(fact, { start: index, end: index + raw.length, type: 'text' }, chance + 15, 'link');
    }

    function numbers(fact) {
        // An amount can be stored in hundredths, tenths, thousandths or whole units.
        const decimals = [1, 10, 100, 1000].filter((scale) => Number.isInteger(Number((fact.value * scale).toFixed(6))));
        const targets = fact.kind === 'number' ? decimals.map((scale) => [Math.round(fact.value * scale), scale]).slice(0, Number.isInteger(fact.value) ? 1 : 3) : [[fact.value, 100], ...(fact.value % 10 ? [] : [[fact.value / 10, 10]]), [fact.value * 10, 1000], ...(fact.value % 100 ? [] : [[fact.value / 100, 1]])];
        for (const [target, scale] of targets) {
            const penalty = scale === 100 || fact.kind === 'number' ? 0 : 2;
            const extra = { ...(scale > 1 && { scale }), ...(fact.kind === 'amount' && { unit: '€' }) };
            for (const type of INTEGERS) {
                for (const size of type === 'bcd' ? [1, 2, 3, 4] : [TYPES[type].size]) {
                    if (type === 'bcd' && target < 10) continue;
                    const equal = [];
                    for (let start = 16; start + size <= bytes.length; start++) {
                        const end = start + size;
                        if (!isUsable(start, end)) continue;
                        const after = read(dump, type, start, end);
                        if (after === null) continue;
                        const data = [...bytes.subarray(start, end)];
                        if (after === target && target > 0) equal.push({ start, end, score: worth(data) - penalty, after });
                        if (!previous || !isKnown(previous.known, start, end) || fact.kind !== 'amount' || !target) continue;
                        const before = read(previous, type, start, end);
                        const change = before === null ? 0 : after - before;
                        if (Math.abs(change) !== target) continue;
                        // The right difference in bytes that changed is far better proof than an equal number.
                        const isExpected = !fact.change || Math.sign(change) === fact.change;
                        add(fact, { start, end, type }, Math.min(8 * size, 16) + 6 - penalty + (isExpected ? 2 : -8), 'delta', { ...extra, before, after });
                    }
                    addEqual(fact, equal, type, extra);
                }
            }
        }
        // Not every card counts in whole numbers: some keep 1.75 as a float.
        const value = Math.fround(fact.kind === 'amount' ? fact.value / 100 : fact.value);
        const bonus = Number.isInteger(value) ? -4 : 4;
        for (const type of value ? ['f32le', 'f32be'] : []) {
            for (let start = 16; start + 4 <= bytes.length; start++) {
                if (isUsable(start, start + 4) && read(dump, type, start, start + 4) === value) add(fact, { start, end: start + 4, type }, worth([...bytes.subarray(start, start + 4)]) + bonus, 'equal', { ...(fact.kind === 'amount' && { unit: '€' }), after: value });
            }
        }
    }

    /** A small number is in many places by chance. It is still worth showing when only a few of them make sense. */
    function addEqual(fact, places, type, extra) {
        const sensible = places.map((place) => {
            const { start, end } = place;
            const size = end - start;
            const block = start & ~15;
            const isRandom = isDense(bytes.subarray(block, block + 16));
            return { ...place, isRandom, score: place.score + (start % size === 0 ? 1 : -2) - (isRandom ? 4 : 0) };
        });
        const clear = sensible.filter(({ isRandom }) => !isRandom).length;
        for (const { start, end, after, score, isRandom } of sensible) {
            const isFew = !isRandom && clear <= MAX_ALIKE;
            add(fact, { start, end, type }, isFew ? Math.max(score - Math.log2(clear), chance + 0.1 * score) : score, 'equal', { ...extra, after });
        }
    }

    function daysOf(fact) {
        const wanted = fact.value * DAY;
        for (const type of Object.keys(TYPES).filter((id) => TYPES[id].group === 'date' && id !== 'minutes')) {
            const { size, zoned, hasTime } = TYPES[type];
            for (let start = 16; start + size <= bytes.length; start++) {
                if (!isUsable(start, start + size)) continue;
                const seconds = read(dump, type, start, start + size);
                if (seconds === null) continue;
                const local = zoned ? seconds + offset * 60 : seconds;
                if (Math.floor(local / DAY) * DAY !== wanted) continue;
                const minutes = Math.floor((local % DAY) / 60);
                // One time of day out of 1440 that also fits is ten more bits.
                const time = hasTime ? times.find(({ value }) => Math.abs(value - minutes) <= 1) : null;
                const base = hasTime ? 15 : size * 8 - 1;
                add(fact, { start, end: start + size, type }, base + (time ? 9 : 0), time ? 'dateTime' : 'date', { after: seconds });
            }
        }
        // Days since 1997 in 14 bits with the minutes in the next 11, at any bit: the way of European transit cards.
        const target = fact.value - Date.UTC(1997, 0, 1) / 1000 / DAY;
        if (target < 0 || target >= 2 ** 14) return;
        for (let bit = 128; bit + 25 <= bytes.length * 8; bit++) {
            const start = bit >> 3;
            const end = Math.ceil((bit + 14) / 8);
            if (readBits(bytes, bit, 14) !== target || !isUsable(start, end)) continue;
            const minutes = readBits(bytes, bit + 14, 11);
            const time = times.find(({ value }) => value === minutes);
            add(fact, { start, end, type: 'days1997', bits: [bit & 7, 14] }, 11 + (time ? 11 : 0), time ? 'packed' : 'date', { after: target });
        }
    }

    function clock(fact) {
        const [hours, minutes] = [Math.floor(fact.value / 60), fact.value % 60];
        const isBcd = (byte, value) => byte === Math.floor(value / 10) * 16 + (value % 10);
        for (let start = 16; start + 2 <= bytes.length; start++) {
            if (!isUsable(start, start + 2)) continue;
            const [first, second] = bytes.subarray(start, start + 2);
            const both = worth([first, second]);
            if (read(dump, 'minutes', start, start + 2) === fact.value) add(fact, { start, end: start + 2, type: 'minutes' }, both, 'minutes', { after: fact.value });
            if (isBcd(first, hours) && isBcd(second, minutes)) add(fact, { start, end: start + 2, type: 'bcd' }, both, 'clockBcd', { after: hours * 100 + minutes });
            else if (first === hours && second === minutes) add(fact, { start, end: start + 2, type: 'hex' }, both - 1, 'clock', {});
        }
        if (dates.length) return; // Already looked for together with the date
        for (const type of ['unixle', 'unixbe', 'dosle', 'dosbe']) {
            for (let start = 16; start + 4 <= bytes.length; start++) {
                if (!isUsable(start, start + 4)) continue;
                const seconds = read(dump, type, start, start + 4);
                // Only recent years: any four bytes are some moment.
                if (seconds === null || seconds < Date.UTC(2015, 0, 1) / 1000 || seconds > Date.UTC(2035, 0, 1) / 1000) continue;
                const local = TYPES[type].zoned ? seconds + offset * 60 : seconds;
                if (Math.abs(Math.floor((local % DAY) / 60) - fact.value) <= 1) add(fact, { start, end: start + 4, type }, 13, 'timeOfDay', { after: seconds });
            }
        }
    }

    // The same bytes fit several widths and types: keep the best reading of each place and fact.
    const kept = [];
    for (const result of found.sort((a, b) => b.exact - a.exact || (a.end - a.start) - (b.end - b.start))) {
        if (!kept.some((other) => other.fact === result.fact && result.start < other.end && other.start < result.end)) kept.push(result);
        if (kept.length === MAX_RESULTS) break;
    }
    for (const result of kept) {
        delete result.exact;
        result.strength = strengthOf(result.score);
    }
    return kept;
}
