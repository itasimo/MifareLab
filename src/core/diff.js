import { DumpError } from './bytes';

export const MAX_DIFF = 4;

/**
 * Compares dumps byte by byte. Unknown bytes are never counted as differences.
 * @param {import('./dump').Dump[]} dumps Dumps of the same card type
 * @returns {{groups: (Int8Array|null)[], count: number}} For each differing byte, the value
 *   group of every dump (equal numbers mean equal bytes, -1 means unknown); null elsewhere.
 */
export function diffDumps(dumps) {
    const [first] = dumps;
    if (dumps.some((dump) => !isComparable(first, dump))) throw new DumpError('typeMismatch');
    const groups = new Array(first.bytes.length).fill(null);
    let count = 0;
    for (let i = 0; i < groups.length; i++) {
        const seen = [];
        const row = new Int8Array(dumps.length);
        dumps.forEach(({ bytes, known }, d) => {
            if (!known[i]) return void (row[d] = -1);
            let group = seen.indexOf(bytes[i]);
            if (group < 0) group = seen.push(bytes[i]) - 1;
            row[d] = group;
        });
        if (seen.length > 1) {
            groups[i] = row;
            count++;
        }
    }
    return { groups, count };
}

export const isComparable = (a, b) => a.family === b.family && a.bytes.length === b.bytes.length;
