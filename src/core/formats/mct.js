import { DumpError, hexRange, parseHex } from '../bytes';
import { classicFromBlocks, getSections } from '../dump';
import { blocksIn, firstBlockOf } from '../classic';

/** MIFARE Classic Tool (Android): "+Sector: n" followed by its blocks, "--" for unknown bytes. */
export const mct = {
    id: 'mct',
    name: 'MIFARE Classic Tool',
    extensions: ['mct', 'txt'],
    keepsUnknown: () => true,
    supports: (dump) => dump.family === 'classic',
    detect: (text) => /^\+Sector:/m.test(text),
    parse(text) {
        const blocks = new Map();
        let sector = null;
        let offset = 0;
        for (const line of text.split(/\r?\n/).map((l) => l.trim())) {
            const header = line.match(/^\+Sector:\s*(\d+)$/);
            if (header) {
                sector = Number(header[1]);
                offset = 0;
                if (sector > 39) throw new DumpError('invalidBlock', line);
            } else if (line && !line.startsWith('*') && !line.startsWith('#')) {
                // An unreadable sector contains a message instead of blocks.
                if (!/^[0-9a-f-]{32}$/i.test(line)) continue;
                if (sector === null || offset >= blocksIn(sector)) throw new DumpError('invalidBlock', line);
                blocks.set(firstBlockOf(sector) + offset++, parseHex(line));
            }
        }
        return classicFromBlocks(blocks, {});
    },
    serialize(dump) {
        const lines = [];
        for (const { sector, first, count } of getSections(dump)) {
            lines.push(`+Sector: ${sector}`);
            for (let b = first; b < first + count; b++) lines.push(hexRange(dump, b * 16, b * 16 + 16, ''));
        }
        return `${lines.join('\n')}\n`;
    },
};
