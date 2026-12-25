import { DumpError } from '../bytes';
import { recognizeMemory } from '../cards';
import { createDump } from '../dump';

/** Identifies raw card memory: each family of cards says whether a file is its own. */
export function fromMemory(bytes, known = new Uint8Array(bytes.length).fill(1), name = '') {
    const found = recognizeMemory(bytes, known, name);
    if (!found) throw new DumpError('unsupportedSize', `${bytes.length}`);
    return createDump(found.family, found.bytes, found.known, found.meta, found.card);
}

export const binary = {
    id: 'bin',
    name: 'Binary',
    extensions: ['bin', 'mfd', 'dump'],
    keepsUnknown: () => false,
    supports: () => true,
    parse: (_text, bytes, name) => fromMemory(bytes, undefined, name),
    serialize: (dump) => dump.bytes.slice(),
};
