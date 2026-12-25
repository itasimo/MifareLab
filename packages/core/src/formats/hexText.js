import { hexRange, parseHex } from '../bytes';
import { unitCount, unitSize } from '../dump';
import { fromMemory } from './binary';

/** Proxmark3 emulator files, and any plain hex text: one block or page per line. */
export const hexText = {
    id: 'eml',
    name: 'Proxmark3 emulator / hex text',
    extensions: ['eml', 'txt', 'hex'],
    keepsUnknown: () => false,
    supports: () => true,
    detect: (text) => /^(?:[0-9a-f]{2}|--|\?\?|\s)+$/i.test(text),
    parse(text, _bytes, name) {
        const { bytes, known } = parseHex(text);
        return fromMemory(bytes, known, name);
    },
    serialize(dump) {
        const size = unitSize(dump);
        const lines = Array.from({ length: unitCount(dump) }, (_, i) => hexRange(dump, i * size, (i + 1) * size, '', '00'));
        return `${lines.join('\n')}\n`;
    },
};
