import { DumpError } from '../bytes';
import { classicBySize, findUltralight } from '../cards';
import { createClassic, createUltralight, ultralightBccValid } from '../dump';

/** Proxmark3 puts a header before Ultralight pages: 56 bytes now, 48 in old versions. */
const PM3_HEADER = 56;
const PM3_OLD_HEADER = 48;

/** Identifies raw card memory, with or without a Proxmark3 Ultralight header. */
export function fromMemory(bytes, known = new Uint8Array(bytes.length).fill(1)) {
    if (classicBySize(bytes.length)) return createClassic(bytes, known);
    if (bytes.length < 16 || bytes.length % 4) throw new DumpError('unsupportedSize', `${bytes.length}`);

    // The UID checksums show where page 0 really starts.
    const start = [0, PM3_HEADER, PM3_OLD_HEADER].find((at) => bytes.length >= at + 16 && ultralightBccValid(bytes, at));
    if (start) {
        const meta = { version: bytes.slice(0, 8), signature: start === PM3_HEADER ? bytes.slice(12, 44) : bytes.slice(16, 48) };
        if (!meta.version.some(Boolean)) delete meta.version;
        if (!meta.signature.some(Boolean)) delete meta.signature;
        if (start === PM3_HEADER) {
            meta.counters = [0, 1, 2].map((i) => {
                const at = 44 + i * 4;
                return { value: bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16), tearing: bytes[at + 3] };
            });
        }
        // Byte 11 is the highest page number; some files are padded beyond it.
        const pages = start === PM3_HEADER && bytes[11] >= 15 ? bytes[11] + 1 : Infinity;
        const end = Math.min(bytes.length, start + pages * 4);
        return createUltralight(bytes.slice(start, end), known.slice(start, end), meta);
    }
    // Without valid checksums, only accept sizes of real cards.
    if (start === undefined && !findUltralight(bytes.length / 4)) throw new DumpError('unsupportedSize', `${bytes.length}`);
    return createUltralight(bytes, known);
}

export const binary = {
    id: 'bin',
    name: 'Binary',
    extensions: ['bin', 'mfd', 'dump'],
    keepsUnknown: () => false,
    supports: () => true,
    parse: (_text, bytes) => fromMemory(bytes),
    serialize: (dump) => dump.bytes.slice(),
};
