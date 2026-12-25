import { DumpError, hexRange, parseHex, toHex } from '../bytes';
import { classicFromBlocks, createDump, createUltralight, getSections, getSummary, mergeUnits, unitCount, unitSize } from '../dump';
import { fromMemory } from './binary';

const compact = (bytes) => Array.from(bytes, toHex).join('');

/** Proxmark3 JSON dumps ("mfcard", "mfc v2", "mfc v3", "mfu" and "14b v2"). */
export const proxmarkJson = {
    id: 'pm3json',
    name: 'Proxmark3 JSON',
    extensions: ['json'],
    keepsUnknown: () => false,
    supports: (dump) => Boolean(dump.card.proxmark),
    detect: (text) => text.trimStart().startsWith('{'),
    parse(text, _bytes, name) {
        let json;
        try {
            json = JSON.parse(text);
        } catch {
            throw new DumpError('invalidJson');
        }
        if (json.FileType && !/^(mfc|mfu$|14b v2$)/.test(json.FileType)) throw new DumpError('unsupportedDevice', String(json.FileType));
        if (!json.blocks || typeof json.blocks !== 'object') throw new DumpError('noData');
        const units = new Map(Object.entries(json.blocks).map(([index, hex]) => {
            if (!/^\d+$/.test(index) || Number(index) > 1023) throw new DumpError('invalidBlock', index);
            return [Number(index), parseHex(String(hex))];
        }));
        if (!units.size) throw new DumpError('noData');
        const meta = readMeta(json.Card ?? {});
        if (json.FileType === 'mfu') {
            const { bytes, known } = mergeUnits(units, Math.max(...units.keys()) + 1, 4);
            return createUltralight(bytes, known, meta);
        }
        if (json.FileType === '14b v2') {
            // Blocks of an ST chip and nothing else: the last one is block 255.
            const { bytes, known } = mergeUnits(units, Math.max(...units.keys()) + 1, 4);
            return withUid(fromMemory(bytes, known, name), meta);
        }
        if (!json.FileType) throw new DumpError('unsupportedDevice', '');
        return classicFromBlocks(units, meta);
    },
    serialize(dump) {
        const size = unitSize(dump);
        const { uid, atqa, sak } = getSummary(dump);
        const classic = dump.card.keyed;
        const isTypeB = dump.card.family === 'st25tb';
        const Card = { UID: uid ? compact(uid) : '' };
        const json = { Created: 'MifareLab', FileType: dump.card.proxmark, Card, blocks: {} };
        for (let i = 0; i < unitCount(dump); i++) json.blocks[i] = hexRange(dump, i * size, (i + 1) * size, '', '00');
        if (isTypeB) {
            // Proxmark3 leaves the UID to the file name; here it is kept anyway.
            if (!uid) delete json.Card;
        } else if (classic) {
            // Proxmark3 keeps ATQA in transmission order, least significant byte first.
            Card.ATQA = atqa ? compact([atqa[1], atqa[0]]) : '';
            Card.SAK = sak === null ? '' : toHex(sak);
            json.SectorKeys = {};
            for (const { sector, first, count } of getSections(dump)) {
                const at = (first + count - 1) * 16;
                json.SectorKeys[sector] = {
                    KeyA: hexRange(dump, at, at + 6, '', '00'),
                    KeyB: hexRange(dump, at + 10, at + 16, '', '00'),
                    AccessConditions: hexRange(dump, at + 6, at + 10, '', '00'),
                };
            }
        } else {
            const { version = new Uint8Array(8), signature = new Uint8Array(32), counters = [] } = dump.meta;
            Object.assign(Card, { Version: compact(version), TBO_0: '0000', TBO_1: '00', Signature: compact(signature) });
            for (let i = 0; i < 3; i++) {
                const { value = 0, tearing = 0 } = counters[i] ?? {};
                Card[`Counter${i}`] = compact([value & 255, (value >> 8) & 255, (value >> 16) & 255]);
                Card[`Tearing${i}`] = toHex(tearing);
            }
        }
        return `${JSON.stringify(json, null, 2)}\n`;
    },
};

const withUid = (dump, { uid }) => (uid && !dump.meta.uid ? createDump(dump.family, dump.bytes, dump.known, { ...dump.meta, uid }) : dump);

function readMeta(card) {
    const read = (key) => (typeof card[key] === 'string' && card[key] ? parseHex(card[key]).bytes : null);
    const meta = {};
    const uid = read('UID');
    if (uid?.some(Boolean)) meta.uid = uid;
    const atqa = read('ATQA');
    if (atqa?.length === 2) meta.atqa = [atqa[1], atqa[0]];
    const sak = read('SAK');
    if (sak?.length) meta.sak = sak[0];
    const version = read('Version');
    if (version?.some(Boolean)) meta.version = version;
    const signature = read('Signature') ?? read('SIGNATURE');
    if (signature?.some(Boolean)) meta.signature = signature;
    if (card.Counter0) {
        meta.counters = [0, 1, 2].map((i) => {
            const [a = 0, b = 0, c = 0] = read(`Counter${i}`) ?? [];
            return { value: a | (b << 8) | (c << 16), tearing: read(`Tearing${i}`)?.[0] ?? 0 };
        });
    }
    return meta;
}
