const reflect = (value, width) => {
    let out = 0;
    for (let i = 0; i < width; i++) if (value & (1 << i)) out |= 1 << (width - 1 - i);
    return out;
};

/**
 * CRC of 8 or 16 bits with any parameters.
 * @param {{width: 8|16, poly: number, init?: number, reflected?: boolean, xorout?: number}} options `poly` is written
 *   the usual way, highest power first, also for reflected CRCs. `init` is the register before the first byte.
 */
export function crc({ width, poly, init = 0, reflected = false, xorout = 0 }) {
    const mask = width === 8 ? 0xff : 0xffff;
    const top = 1 << (width - 1);
    const low = reflect(poly, width);
    return (data) => {
        let value = init;
        for (const byte of data) {
            if (reflected) {
                value ^= byte;
                for (let i = 0; i < 8; i++) value = value & 1 ? (value >> 1) ^ low : value >> 1;
            } else {
                value ^= byte << (width - 8);
                for (let i = 0; i < 8; i++) value = value & top ? ((value << 1) ^ poly) & mask : (value << 1) & mask;
            }
        }
        return value ^ xorout;
    };
}

const sum = (data) => data.reduce((a, b) => a + b, 0);
const xor = (data) => data.reduce((a, b) => a ^ b, 0);
/** The two halves of every byte added up: small memories often keep their check in what is left of a block. */
const nibbles = (data) => data.reduce((a, b) => a + (b >> 4) + (b & 15), 0);

/**
 * Well-known checksums. `id` is the function name in the decompiled view. Those that are `addressable` also take a
 * number to count in, usually the address of the block: then a block copied to another place no longer passes.
 * Those `inBlock` are only met in the byte left over in a small block, so they are not tried on longer data.
 */
export const CHECKSUMS = [
    { id: 'xor8', name: 'XOR', width: 1, addressable: true, compute: (data, offset = 0) => (xor(data) ^ offset) & 0xff },
    { id: 'xor8_inv', name: 'XOR (inverted)', width: 1, addressable: true, compute: (data, offset = 0) => (xor(data) ^ offset ^ 0xff) & 0xff },
    { id: 'sum8', name: 'Sum', width: 1, addressable: true, compute: (data, offset = 0) => (sum(data) + offset) & 0xff },
    { id: 'sum8_inv', name: 'Sum (inverted)', width: 1, addressable: true, compute: (data, offset = 0) => ((sum(data) + offset) & 0xff) ^ 0xff },
    { id: 'sum8_neg', name: 'Sum (negated)', width: 1, addressable: true, compute: (data, offset = 0) => -(sum(data) + offset) & 0xff },
    { id: 'nibbles8', name: 'Sum of nibbles', width: 1, addressable: true, inBlock: true, compute: (data, offset = 0) => (nibbles(data) + offset) & 0xff },
    { id: 'nibbles8_inv', name: 'Sum of nibbles (inverted)', width: 1, addressable: true, inBlock: true, compute: (data, offset = 0) => ((nibbles(data) + offset) & 0xff) ^ 0xff },
    { id: 'nibbles8_neg', name: 'Sum of nibbles (negated)', width: 1, addressable: true, inBlock: true, compute: (data, offset = 0) => -(nibbles(data) + offset) & 0xff },
    { id: 'crc8', name: 'CRC-8', width: 1, crc: { width: 8, poly: 0x07 }, compute: crc({ width: 8, poly: 0x07 }) },
    { id: 'crc8_mad', name: 'CRC-8 MAD', width: 1, crc: { width: 8, poly: 0x1d, init: 0xc7 }, compute: crc({ width: 8, poly: 0x1d, init: 0xc7 }) },
    { id: 'crc8_maxim', name: 'CRC-8 Maxim', width: 1, crc: { width: 8, poly: 0x31, reflected: true }, compute: crc({ width: 8, poly: 0x31, reflected: true }) },
    { id: 'crc16_ccitt', name: 'CRC-16 CCITT', width: 2, crc: { width: 16, poly: 0x1021, init: 0xffff }, compute: crc({ width: 16, poly: 0x1021, init: 0xffff }) },
    { id: 'crc16_xmodem', name: 'CRC-16 XMODEM', width: 2, crc: { width: 16, poly: 0x1021 }, compute: crc({ width: 16, poly: 0x1021 }) },
    { id: 'crc_a', name: 'CRC-A', width: 2, crc: { width: 16, poly: 0x1021, init: 0x6363, reflected: true }, compute: crc({ width: 16, poly: 0x1021, init: 0x6363, reflected: true }) },
    { id: 'crc_b', name: 'CRC-B', width: 2, crc: { width: 16, poly: 0x1021, init: 0xffff, reflected: true, xorout: 0xffff }, compute: crc({ width: 16, poly: 0x1021, init: 0xffff, reflected: true, xorout: 0xffff }) },
    { id: 'crc16_modbus', name: 'CRC-16 Modbus', width: 2, crc: { width: 16, poly: 0x8005, init: 0xffff, reflected: true }, compute: crc({ width: 16, poly: 0x8005, init: 0xffff, reflected: true }) },
    { id: 'crc16_arc', name: 'CRC-16 ARC', width: 2, crc: { width: 16, poly: 0x8005, reflected: true }, compute: crc({ width: 16, poly: 0x8005, reflected: true }) },
];

/** Reads a stored checksum. */
export const storedChecksum = (bytes, at, width, order) => (width === 1 ? bytes[at] : order === 'le' ? bytes[at] | (bytes[at + 1] << 8) : (bytes[at] << 8) | bytes[at + 1]);

const log2 = Math.log2;
/** Bits that a range costs by its place in the list. The usual ranges come first, so they need less proof than odd ones. */
const rangeCost = (rank) => 1 + 2 * log2(rank + 1);
/** Below this many bits of evidence a match is as good as chance. */
export const MIN_EVIDENCE = 9;

/**
 * Looks for the rule behind a checksum the user points at.
 *
 * It tries every known algorithm, then any CRC, on every range that ends before the checksum or starts after it,
 * with and without the UID in front. Two messages of equal length XORed together cancel the start and end
 * values of a CRC, so the polynomial can be searched alone; the rest becomes one constant for that length.
 *
 * @param {{bytes: Uint8Array, uid: Uint8Array|null}[]} samples Same area of different dumps, whose content differs
 * @param {{at: number, width: 1|2, ranges: number[][]}} target `ranges` go from the most to the least likely
 * @returns {{name: string, order: string, start: number, end: number, uid: boolean, evidence: number, constant?: number}[]}
 *   Best first. `evidence` is in bits: each one halves the odds that the match is a coincidence.
 */
export function solveChecksum(samples, { at, width, ranges }) {
    const orders = width === 1 ? ['be'] : ['be', 'le'];
    const withUid = samples.every(({ uid }) => uid) ? [false, true] : [false];
    const algorithms = CHECKSUMS.filter((algorithm) => algorithm.width === width && !algorithm.inBlock);
    const cases = ranges.flatMap(([start, end], rank) => withUid.map((uid) => {
        const seen = new Map();
        for (const sample of samples) {
            const data = uid ? Uint8Array.from([...sample.uid, ...sample.bytes.subarray(start, end)]) : sample.bytes.subarray(start, end);
            const key = data.join();
            if (!seen.has(key)) seen.set(key, { data, bytes: sample.bytes });
        }
        return { start, end, uid, cost: rangeCost(rank), messages: [...seen.values()] };
    // A message with one byte in use is a copy, not a checksum.
    })).filter(({ messages }) => messages.some(({ data }) => data.filter(Boolean).length > 1));

    const found = [];
    const rules = algorithms.length * orders.length * withUid.length;
    for (const { messages, cost, ...where } of cases) {
        for (const { name, compute } of algorithms) {
            for (const order of orders) {
                if (!messages.every(({ data, bytes }) => compute(data) === storedChecksum(bytes, at, width, order))) continue;
                found.push({ name, order, ...where, evidence: messages.length * width * 8 - log2(rules) - cost });
            }
        }
    }
    if (!found.some(({ evidence }) => evidence >= MIN_EVIDENCE)) found.push(...solveCrc(cases, at, width, orders));
    return found.filter(({ evidence }) => evidence >= MIN_EVIDENCE).sort((a, b) => b.evidence - a.evidence || (a.end - a.start) - (b.end - b.start));
}

/** Above this many ranges a 16-bit search would freeze the window. */
const MAX_CRC_CASES = 6;

function solveCrc(cases, at, width, orders) {
    const bits = width * 8;
    const usable = cases.filter(({ messages }) => messages.length > 2);
    const tried = width === 2 ? usable.slice(0, MAX_CRC_CASES) : usable;
    const count = 2 ** bits;
    const found = [];
    for (const { messages, cost, ...where } of tried) {
        const [first, ...others] = messages;
        for (const order of orders) {
            const differences = others.map(({ data, bytes }) => ({
                data: data.map((byte, i) => byte ^ first.data[i]),
                sum: storedChecksum(bytes, at, width, order) ^ storedChecksum(first.bytes, at, width, order),
            }));
            // Every CRC polynomial in use has its last term, so its lowest bit is 1.
            for (let poly = 1; poly < count; poly += 2) {
                for (const reflected of [false, true]) {
                    const compute = crc({ width: bits, poly, reflected });
                    if (!differences.every(({ data, sum }) => compute(data) === sum)) continue;
                    const evidence = differences.length * bits - log2(orders.length * 2 * count) - cost;
                    const constant = compute(first.data) ^ storedChecksum(first.bytes, at, width, order);
                    found.push({ name: `CRC-${bits} poly ${poly.toString(16).toUpperCase().padStart(width * 2, '0')}${reflected ? ' (reflected)' : ''}`, order, ...where, evidence, constant });
                }
            }
        }
    }
    return found;
}
