import { findNumbers } from './finder';

/**
 * Finds bytes in several dumps. Bytes that were not read never match.
 * @param {'hex'|'text'|'number'|'regex'} kind Hex accepts "??" and single "?" digits; a regex sees each byte as one character
 * @returns {{dump: Object, start: number, end: number, type?: string}[]|null} Null when the query is not valid
 */
export function search(dumps, kind, query) {
    if (!query.trim()) return [];
    if (kind === 'number') {
        const number = Number(query.trim());
        if (!Number.isInteger(number) || Math.abs(number) > 0xffffffff) return null;
        return dumps.flatMap((dump) => findNumbers([dump], [number]).map((found) => ({ dump, ...found })));
    }
    const pattern = kind === 'hex' ? hexPattern(query) : kind === 'text' ? textPattern(query) : regexPattern(query);
    if (!pattern) return null;
    return dumps.flatMap((dump) => {
        // Every byte is one character, so places in the string are places in the dump. Unread bytes are a
        // character no byte can be.
        const text = Array.from(dump.bytes, (byte, i) => String.fromCharCode(dump.known[i] ? byte : 0xffff)).join('');
        const found = [];
        pattern.lastIndex = 0;
        for (let match = pattern.exec(text); match && found.length < MAX_MATCHES; match = pattern.exec(text)) {
            if (match[0] && !match[0].includes('\uffff')) found.push({ dump, start: match.index, end: match.index + match[0].length });
            // Matches may overlap.
            pattern.lastIndex = match.index + 1;
        }
        return found;
    });
}

export const MAX_MATCHES = 200;

function hexPattern(query) {
    const digits = query.replace(/0x|[\s:,-]/gi, '');
    if (!digits || digits.length % 2 || !/^[0-9a-f?]+$/i.test(digits)) return null;
    const source = digits.match(/../g).map((pair) => {
        if (!pair.includes('?')) return `\\x${pair}`;
        if (pair === '??') return '[\\x00-\\xff]';
        if (pair[1] === '?') return `[\\x${pair[0]}0-\\x${pair[0]}f]`;
        return `[${Array.from('0123456789abcdef', (high) => `\\x${high}${pair[1]}`).join('')}]`;
    });
    return new RegExp(source.join(''), 'g');
}

/** Text as UTF-8, in any case. */
function textPattern(query) {
    const bytes = String.fromCharCode(...new TextEncoder().encode(query));
    return new RegExp(bytes.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
}

function regexPattern(query) {
    try {
        return new RegExp(query, 'g');
    } catch {
        return null;
    }
}
