import { getFields, getSections, unitSize } from './dump';
import { URI_PREFIXES } from './ndef';
import { locateParts } from './parts';

const isPrintable = (byte) => byte >= 0x20 && byte < 0x7f;
const WORDS = /[a-z0-9 .:/_-]/gi;
/** What comes before and after a text that is not next to other data. */
const isEdge = (byte) => byte === undefined || byte === 0 || byte === 0xff || byte === 0xfe;

/** Whether readable bytes are a text and not data that looks like one. A short one must stand alone. */
function isText(text, alone) {
    if (new Set(text).size < 3 || (text.match(WORDS)?.length ?? 0) < text.length * 0.7) return false;
    return text.length >= (alone ? 4 : 7);
}

/**
 * Texts in the data of a card, also those that go on over several pages or blocks. A link of an NDEF record
 * has its whole address, with the part that the card keeps as a code.
 * @param {Object[]} [parts] What locateParts found, when it is there already
 * @returns {{text: string, ndef: boolean, start: number, end: number, ranges: number[][]}[]} In order. `ndef` tells the content of a record from
 *   what an older one left behind. `ranges` are its places in the
 *   dump, several when a trailer lies in between; `start` and `end` go from the first to the last
 */
export function findTexts(dump, parts = locateParts(dump)) {
    const { bytes, known } = dump;
    const texts = [];
    const add = (text, ranges, ndef = false) => texts.push({ text, ndef, start: ranges[0][0], end: ranges.at(-1)[1], ranges });

    const taken = new Set();
    let prefix = null;
    for (const { kind, role, ranges, text } of parts) {
        for (const [start, end] of ranges) for (let at = start; at < end; at++) taken.add(at);
        if (kind === 'holder' && text) add(text, ranges);
        if (kind !== 'ndef') continue;
        if (role === 'uriPrefix') prefix = { ranges, text: URI_PREFIXES[bytes[ranges[0][0]]] ?? '' };
        else if (role === 'payload' && text) {
            const content = Uint8Array.from(ranges.flatMap(([start, end]) => [...bytes.subarray(start, end)]));
            add((prefix?.text ?? '') + new TextDecoder().decode(content), prefix ? join([...prefix.ranges, ...ranges]) : ranges, true);
            prefix = null;
        } else prefix = null;
    }

    const size = unitSize(dump);
    const units = getSections(dump).flatMap(({ first, count }) => Array.from({ length: count }, (_, i) => first + i));
    const places = units.filter((unit) => unit * size < bytes.length).flatMap((unit) => getFields(dump, unit)).filter(({ kind }) => kind === 'data')
        .flatMap(({ start, end }) => Array.from({ length: end - start }, (_, i) => start + i)).filter((at) => !taken.has(at));
    const byteAt = (i) => (i in places && known[places[i]] ? bytes[places[i]] : undefined);
    for (let from = 0; from < places.length; from++) {
        let to = from;
        while (isPrintable(byteAt(to))) to++;
        if (to === from) continue;
        const text = String.fromCharCode(...places.slice(from, to).map((at) => bytes[at]));
        if (isText(text, isEdge(byteAt(from - 1)) && isEdge(byteAt(to)))) add(text, join(places.slice(from, to).map((at) => [at, at + 1])));
        from = to;
    }
    return texts.sort((a, b) => a.start - b.start);
}

/** Joins ranges that touch. */
function join(ranges) {
    const joined = [];
    for (const [start, end] of ranges) {
        if (joined.at(-1)?.[1] === start) joined.at(-1)[1] = end;
        else joined.push([start, end]);
    }
    return joined;
}

/** The text that has a byte of a range, or null. */
export const textAt = (texts, from, to = from + 1) => texts.find(({ ranges }) => ranges.some(([start, end]) => start < to && end > from)) ?? null;
