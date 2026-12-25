import { hexRange, isKnown } from './bytes';
import { isTrailer } from './classic';
import { getSections, unitCount, unitSize } from './dump';
import { entropy, isDense } from './structure';

/**
 * What each block or page looks like, for the map of the card.
 * @returns {{kinds: string[], duplicates: number[][], sections: {sector: number|null, entropy: number|null}[]}} Kinds are
 *   unread, empty, fixed (one repeated byte), text, plain, dense (as varied as random bytes) and trailer.
 *   Entropy goes from 0 to 1, where 1 is what random bytes of the same length reach.
 */
export function mapDump(dump) {
    const { bytes, known, card: { keyed, userStart } } = dump;
    const size = unitSize(dump);
    const groups = new Map();
    const sections = getSections(dump);
    const dense = new Set();
    const stats = sections.map(({ sector, first, count }) => {
        const start = Math.max(first, userStart) * size;
        const end = (keyed ? first + count - 1 : count) * size;
        const data = bytes.subarray(start, end).filter((_, i) => known[start + i]);
        if (!data.length || !data.some(Boolean)) return { sector, entropy: null };
        if (keyed && isDense(data)) for (let unit = first; unit < first + count - 1; unit++) dense.add(unit);
        // Random bytes stay a little below the maximum for their number.
        return { sector, entropy: Math.min(1, entropy(data) / (Math.log2(Math.min(256, data.length)) - 0.1)) };
    });
    const kinds = Array.from({ length: unitCount(dump) }, (_, unit) => {
        const [start, end] = [unit * size, (unit + 1) * size];
        if (keyed && isTrailer(unit)) return 'trailer';
        if (!isKnown(known, start, end)) return 'unread';
        const data = bytes.subarray(start, end);
        if (new Set(data).size === 1) return data[0] ? 'fixed' : 'empty';
        const key = hexRange(dump, start, end);
        if (keyed || unit >= userStart) groups.set(key, [...(groups.get(key) ?? []), unit]);
        if (dense.has(unit)) return 'dense';
        const used = data.filter(Boolean);
        return used.length >= 4 && used.every((byte) => byte >= 0x20 && byte < 0x7f) ? 'text' : 'plain';
    });
    return { kinds, duplicates: [...groups.values()].filter(({ length }) => length > 1), sections: stats };
}
