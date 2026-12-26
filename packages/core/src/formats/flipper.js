import { DumpError, hexList, hexRange, parseHex, toHex } from '../bytes';
import { CARDS } from '../cards';
import { classicFromBlocks, createDump, createUltralight, getSummary, mergeUnits, unitCount } from '../dump';
import { blocksIn, firstBlockOf } from '../classic';

/** Flipper Zero .nfc files (Classic, Ultralight/NTAG and ST25TB). */
export const flipper = {
    id: 'flipper',
    name: 'Flipper Zero',
    extensions: ['nfc'],
    // Ultralight files only store how many pages were read, not which ones.
    keepsUnknown: (dump) => dump.card.keyed,
    supports: (dump) => Boolean(dump.card.flipper) && (dump.card.family !== 'st25tb' || dump.bytes.length === dump.card.units * 4),
    detect: (text) => /^Filetype: Flipper NFC device/m.test(text),
    parse(text) {
        const fields = new Map();
        for (const line of text.split(/\r?\n/)) {
            const at = line.indexOf(':');
            if (at > 0 && !line.startsWith('#')) fields.set(line.slice(0, at).trim(), line.slice(at + 1).trim());
        }
        const meta = readMeta(fields);
        if (fields.has('Mifare Classic type')) {
            const blocks = readUnits(fields, 'Block');
            if (fields.get('Data format version') === '1') hideMissingKeys(fields, blocks);
            const type = fields.get('Mifare Classic type').toUpperCase();
            return classicFromBlocks(blocks, meta, CARDS.find((card) => card.keyed && card.flipper === type));
        }
        if (fields.get('Device type') === 'ST25TB') return parseSt25tb(fields, meta);
        const pages = readUnits(fields, 'Page');
        if (!pages.size) throw new DumpError('unsupportedDevice', fields.get('Device type'));
        // Format version 1 stored the chip name in "Device type".
        const type = fields.get('NTAG/Ultralight type') ?? fields.get('Device type');
        const total = Math.max(Number(fields.get('Pages total')) || 0, Math.max(...pages.keys()) + 1);
        if (total > 1024) throw new DumpError('unsupportedSize', `${total * 4}`);
        const { bytes, known } = mergeUnits(pages, total, 4);
        const pagesRead = Number(fields.get('Pages read'));
        // Flipper fills pages it could not read with zeros.
        if (pagesRead) known.fill(0, pagesRead * 4);
        return createUltralight(bytes, known, meta, CARDS.find((card) => !card.keyed && card.flipper === type), type);
    },
    serialize(dump) {
        const { uid, atqa, sak } = getSummary(dump);
        if (!uid) throw new DumpError('missingUid');
        if (dump.card.family === 'st25tb') return serializeSt25tb(dump, uid);
        const classic = dump.card.keyed;
        const lines = [
            'Filetype: Flipper NFC device',
            'Version: 4',
            `Device type: ${classic ? 'Mifare Classic' : 'NTAG/Ultralight'}`,
            `UID: ${hexList(uid)}`,
            `ATQA: ${hexList(atqa ?? [0x00, 0x44])}`,
            `SAK: ${toHex(sak ?? 0)}`,
        ];
        const count = unitCount(dump);
        if (classic) {
            lines.push(`Mifare Classic type: ${dump.card.flipper}`, 'Data format version: 2');
            for (let i = 0; i < count; i++) lines.push(`Block ${i}: ${hexRange(dump, i * 16, i * 16 + 16, ' ', '??')}`);
        } else {
            const { signature = new Uint8Array(32), version = new Uint8Array(8), counters = [] } = dump.meta;
            const firstUnknown = dump.known.indexOf(0);
            lines.push(
                'Data format version: 2',
                `NTAG/Ultralight type: ${dump.card.flipper}`,
                `Signature: ${hexList(signature)}`,
                `Mifare version: ${hexList(version)}`,
            );
            for (let i = 0; i < 3; i++) lines.push(`Counter ${i}: ${counters[i]?.value ?? 0}`, `Tearing ${i}: ${toHex(counters[i]?.tearing ?? 0)}`);
            lines.push(`Pages total: ${dump.card.units}`, `Pages read: ${firstUnknown < 0 ? count : firstUnknown >> 2}`);
            for (let i = 0; i < dump.card.units; i++) lines.push(`Page ${i}: ${i < count ? hexRange(dump, i * 4, i * 4 + 4, ' ', '00') : '00 00 00 00'}`);
            lines.push('Failed authentication attempts: 0');
        }
        return `${lines.join('\n')}\n`;
    },
};

/** Blocks in the order they come over the air, then block 255. The UID starts with its most significant byte. */
function parseSt25tb(fields, meta) {
    const blocks = readUnits(fields, 'Block');
    if (!blocks.size) throw new DumpError('noData');
    const count = Math.max(...blocks.keys()) + 1;
    if (count > 255) throw new DumpError('unsupportedSize', `${count * 4}`);
    if (fields.has('System OTP Block')) blocks.set(count, parseHex(fields.get('System OTP Block')));
    const { bytes, known } = mergeUnits(blocks, blocks.has(count) ? count + 1 : count, 4);
    return createDump('st25tb', bytes, known, meta, meta.uid ? undefined : CARDS.find((card) => card.family === 'st25tb' && card.flipper === fields.get('ST25TB Type')));
}

function serializeSt25tb(dump, uid) {
    const last = unitCount(dump) - 1;
    const block = (unit) => hexRange(dump, unit * 4, unit * 4 + 4, ' ', '00');
    return `${[
        'Filetype: Flipper NFC device', 'Version: 4', 'Device type: ST25TB', `UID: ${hexList(uid)}`, `ST25TB Type: ${dump.card.flipper}`,
        ...Array.from({ length: last }, (_, unit) => `Block ${unit}: ${block(unit)}`), `System OTP Block: ${block(last)}`,
    ].join('\n')}\n`;
}

function readUnits(fields, label) {
    const units = new Map();
    for (const [key, value] of fields) {
        const match = key.match(/^(Block|Page) (\d+)$/);
        if (match && match[1] === label) units.set(Number(match[2]), parseHex(repair(value)));
    }
    return units;
}

/** Some shared files lost a digit at the end of a line: only that byte is unknown, not the whole card. */
const repair = (line) => line.replace(/(?<=^|\s)[0-9a-f](?=\s|$)/gi, '??');

function readMeta(fields) {
    const meta = {};
    const read = (key) => (fields.has(key) ? parseHex(fields.get(key)).bytes : null);
    const uid = read('UID');
    if (uid?.length) meta.uid = uid;
    const atqa = read('ATQA');
    // Files older than version 3 store ATQA least significant byte first.
    if (atqa?.length === 2) meta.atqa = Number(fields.get('Version')) < 3 ? [atqa[1], atqa[0]] : [...atqa];
    const sak = read('SAK');
    if (sak?.length) meta.sak = sak[0];
    const version = read('Mifare version');
    if (version?.some(Boolean)) meta.version = version;
    const signature = read('Signature');
    if (signature?.some(Boolean)) meta.signature = signature;
    if (fields.has('Counter 0')) {
        meta.counters = [0, 1, 2].map((i) => ({ value: Number(fields.get(`Counter ${i}`)) || 0, tearing: read(`Tearing ${i}`)?.[0] ?? 0 }));
    }
    return meta;
}

/** Version 1 files list the keys that were found in two bit maps, one bit per sector. */
function hideMissingKeys(fields, blocks) {
    for (const [label, offset] of [['Key A map', 0], ['Key B map', 10]]) {
        if (!/^[0-9a-f]{1,16}$/i.test(fields.get(label) ?? '')) continue;
        const map = BigInt(`0x${fields.get(label)}`);
        for (let sector = 0; sector < 40; sector++) {
            const trailer = blocks.get(firstBlockOf(sector) + blocksIn(sector) - 1);
            if (trailer && !((map >> BigInt(sector)) & 1n)) trailer.known.fill(0, offset, offset + 6);
        }
    }
}
