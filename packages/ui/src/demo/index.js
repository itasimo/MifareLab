import { cardById } from '@mifarelab/core/cards';
import { CONDITIONS, blocksIn, encodeAccess, encodeValue, firstBlockOf } from '@mifarelab/core/classic';
import { createClassic, createDump, createUltralight } from '@mifarelab/core/dump';
import { serializeDump } from '@mifarelab/core/formats';
import { MAD_AREAS, NDEF_AID, madCrc } from '@mifarelab/core/mad';

/**
 * Example files with invented data: together they cover every file format and every card.
 * They are built when opened, then read like any other file.
 */

const ascii = (text) => [...new TextEncoder().encode(text)];
const hex = (text) => text.match(/../g).map((pair) => parseInt(pair, 16));

const PUBLIC_MAD_KEY = 'A0A1A2A3A4A5';
const PUBLIC_NDEF_KEY = 'D3F7D3F7D3F7';
/** Key A reads, key B also writes; only key B changes the trailer. */
const READ_A_WRITE_B = ['100', '100', '100', '011'];
/** Like the one above, but blocks 1 and 2 are values that key A can only decrease. */
const PURSE = ['100', '110', '110', '011'];
const FACTORY = ['000', '000', '000', '001'];

/**
 * @param {string} id Card
 * @param {number[]} start First bytes of block 0
 * @param {Object<number, number[]>} blocks Content by block
 * @param {Object<number, {a?: string, b?: string, rules?: string[], gpb?: number}>} trailers By sector; the others are as from the factory
 */
function classic(id, start, blocks = {}, trailers = {}) {
    const card = cardById(id);
    const bytes = new Uint8Array(card.units * 16);
    bytes.set(start);
    for (const [block, data] of Object.entries(blocks)) bytes.set(data, block * 16);
    for (let sector = 0; sector < card.sectors; sector++) {
        const { a = 'FFFFFFFFFFFF', b = 'FFFFFFFFFFFF', rules = FACTORY, gpb = 0x69 } = trailers[sector] ?? {};
        bytes.set([...hex(a), ...encodeAccess(rules), gpb, ...hex(b)], (firstBlockOf(sector) + blocksIn(sector) - 1) * 16);
    }
    return createClassic(bytes, new Uint8Array(bytes.length).fill(1));
}

/** Block 0 of a card with a 4-byte ID. */
const shortId = (id, sak, atqa) => [...id, id.reduce((a, b) => a ^ b), sak, atqa, 0x00];

/** Blocks of the application directory. `aids` lists [sector, application]. */
function directory(aids, publisher, areas = 1) {
    const blocks = {};
    for (const { start, first, last } of MAD_AREAS.slice(0, areas)) {
        const data = [publisher, ...Array.from({ length: last - first + 1 }, (_, i) => {
            const aid = aids.find(([sector]) => sector === first + i)?.[1] ?? 0;
            return [aid & 255, aid >> 8];
        }).flat()];
        const all = [madCrc(data), ...data];
        for (let at = 0; at < all.length; at += 16) blocks[(start + at) / 16] = all.slice(at, at + 16);
    }
    return blocks;
}
const madTrailer = (version) => ({ a: PUBLIC_MAD_KEY, b: 'B0B1B2B3B4B5', rules: READ_A_WRITE_B, gpb: 0xc0 | version });

function ultralight(id, serial, pages = {}, meta = {}) {
    const card = cardById(id);
    const bytes = new Uint8Array((card.readable ?? card.units) * 4);
    const uid = [0x04, 0xde, 0xc0, 0xde, 0x00, 0x00, serial];
    bytes.set([...uid.slice(0, 3), 0x88 ^ uid[0] ^ uid[1] ^ uid[2], ...uid.slice(3), uid[3] ^ uid[4] ^ uid[5] ^ uid[6], 0x48]);
    const locks = card.blank[card.locks?.page];
    if (locks) bytes.set(locks, card.locks.page * 4);
    for (const [page, data] of Object.entries(pages)) bytes.set(data, page * 4);
    if (card.version) meta = { version: Uint8Array.from(card.version), ...meta };
    return createUltralight(bytes, new Uint8Array(bytes.length).fill(1), meta, card);
}

/** An ST chip with its first blocks as from the factory and block 255 at the end. The UID is not in its memory. */
function srix(id, uid, blocks) {
    const card = cardById(id);
    const bytes = new Uint8Array(card.units * 4).fill(0xff, 0, 7 * 4);
    bytes[5 * 4] = 0xfe;
    for (const [block, data] of Object.entries(blocks)) bytes.set(data, (block === '255' ? card.units - 1 : block) * 4);
    return createDump(card.family, bytes, new Uint8Array(bytes.length).fill(1), { uid: Uint8Array.from(hex(uid)) }, card);
}

const counters = (...values) => values.map((value) => ({ value, tearing: 0xbd }));

/** NDEF message, wrapped for a tag. Records are [type, payload, type name format]. */
function message(records) {
    return records.flatMap(([type, payload, format = 1], i) => {
        const long = payload.length > 255;
        const flags = (i ? 0 : 0x80) | (i === records.length - 1 ? 0x40 : 0) | (long ? 0 : 0x10) | format;
        return [flags, type.length, ...(long ? [0, 0] : []), ...(long ? [payload.length >> 8] : []), payload.length & 255, ...ascii(type), ...payload];
    });
}
function ndef(...records) {
    const data = message(records);
    return [0x03, ...(data.length < 255 ? [data.length] : [0xff, data.length >> 8, data.length & 255]), ...data, 0xfe];
}
const link = (prefix, rest) => ['U', [prefix, ...ascii(rest)]];
const text = (language, content) => ['T', [language.length, ...ascii(language), ...ascii(content)]];
const HTTPS = 4;
const TEL = 5;

function wifi(ssid, key) {
    const attribute = (id, data) => [id >> 8, id & 255, data.length >> 8, data.length & 255, ...data];
    const WPA2 = [0x00, 0x20];
    const AES = [0x00, 0x08];
    return ['application/vnd.wfa.wsc', attribute(0x100e, [
        ...attribute(0x1026, [1]), ...attribute(0x1045, ascii(ssid)), ...attribute(0x1003, WPA2), ...attribute(0x100f, AES),
        ...attribute(0x1027, ascii(key)), ...attribute(0x1020, [255, 255, 255, 255, 255, 255]),
    ]), 2];
}

/** The same transport card before and after a ride: 1.50 less, one ride more. */
function transit(credit, rides, time) {
    const seconds = Date.parse(time) / 1000;
    const trip = [rides & 255, rides >> 8, ...[0, 8, 16, 24].map((shift) => (seconds >> shift) & 255), 0x42, 0x07, 0, 0, 0, 0, 0, 0, 0];
    return classic('1k', [...shortId([0xde, 0xc0, 0xde, 0x01], 0x88, 0x04), ...hex('C08E1CD751262026')], {
        4: ascii('DEMO TRANSIT'), 5: encodeValue(credit, 5), 6: encodeValue(credit, 6),
        8: [...trip, madCrc(trip)], 9: ascii('VALID 2027-06-30'),
    }, {
        1: { a: 'DEC0DE0000A1', b: 'DEC0DE0000B1', rules: PURSE },
        2: { a: 'DEC0DE0000A2', b: 'DEC0DE0000B2', rules: READ_A_WRITE_B },
    });
}

/** Sectors 1-8 show one data condition each, sectors 9-16 one trailer condition each. */
function accessRules() {
    const trailers = {};
    const blocks = { 1: ascii('ACCESS BITS DEMO') };
    CONDITIONS.forEach((condition, i) => {
        trailers[1 + i] = { rules: [condition, condition, condition, '011'] };
        trailers[9 + i] = { rules: ['000', '000', '000', condition] };
        blocks[firstBlockOf(1 + i)] = ascii(`DATA RULE ${condition}`);
        blocks[firstBlockOf(9 + i)] = ascii(`TRAILER RULE ${condition}`);
    });
    return classic('1k-ev1', [...shortId([0xde, 0xc0, 0xde, 0x02], 0x88, 0x04), 0xc8, 0x20, 0x00, 0x20, 0, 0, 0, 0x26], blocks, trailers);
}

/** A badge whose sector 3 could not be read, and whose key B is unknown in sector 1. */
function badge() {
    const dump = classic('mini', shortId([0xde, 0xc0, 0xde, 0x03], 0x09, 0x04), {
        4: ascii('DEMO BADGE'), 5: ascii('MARIO ROSSI'), 6: ascii('OFFICE 12'),
    }, { 1: { a: 'DEC0DE0000A3', rules: READ_A_WRITE_B } });
    dump.known.fill(0, 7 * 16 + 10, 7 * 16 + 16);
    dump.known.fill(0, firstBlockOf(3) * 16, firstBlockOf(4) * 16);
    return dump;
}

function classicTag() {
    const data = ndef(link(HTTPS, 'example.com/demo'), text('en', 'NDEF on MIFARE Classic'));
    const blocks = Object.fromEntries(Array.from({ length: Math.ceil(data.length / 16) }, (_, i) => [firstBlockOf(1 + Math.floor(i / 3)) + (i % 3), data.slice(i * 16, i * 16 + 16)]));
    // Both keys read and write: the usual setting for tags that can be rewritten.
    const sector = { a: PUBLIC_NDEF_KEY, rules: ['000', '000', '000', '011'], gpb: 0x40 };
    return classic('1k', shortId([0xde, 0xc0, 0xde, 0x04], 0x88, 0x04), { ...directory([[1, NDEF_AID], [2, NDEF_AID]], 0), ...blocks }, { 0: madTrailer(1), 1: sector, 2: sector });
}

function city() {
    const holder = [[0, 'Rossi'], [1, 'Maria'], [2, 'f']].flatMap(([kind, value]) => [(kind << 6) | (value.length + 1), ...ascii(value), 0]);
    return classic('4k', [0x04, 0xde, 0xc0, 0xde, 0x00, 0x00, 0x05, 0x98, 0x42, 0x00], {
        ...directory([[1, 0x4001], [2, 0x0004], [3, 0x1801], [4, 0x5801], [5, 0x0001], [32, 0x7101], [33, 0x7101]], 1, 2),
        4: ascii('DEMO CITY CARD'), 8: holder, 12: ascii('SUBSCRIPTION 12M'), 16: ascii('LIBRARY 000123'),
        [firstBlockOf(32)]: ascii('LOYALTY POINTS'), [firstBlockOf(32) + 5]: encodeValue(320, 133),
    }, { 0: madTrailer(2), 16: madTrailer(2), 1: { a: 'DEC0DE0000A5', b: 'DEC0DE0000B5', rules: READ_A_WRITE_B }, 32: { a: 'DEC0DE0000A6', b: 'DEC0DE0000B6', rules: PURSE } });
}

const hotel = () => classic('2k', shortId([0xde, 0xc0, 0xde, 0x06], 0x19, 0x04), {
    ...directory([[1, 0x7001], [2, 0x7001], [3, 0x6001], [17, 0x7101], ...Array.from({ length: 8 }, (_, i) => [32 + i, 0x0005])], 1, 2),
    4: ascii('DEMO HOTEL'), 5: ascii('ROOM 204'), 8: ascii('CHECKOUT 261231'), 12: ascii('BREAKFAST'), 68: ascii('GOLD MEMBER'),
}, { 0: madTrailer(2), 16: madTrailer(2), 1: { a: 'DEC0DE0000A7', b: 'DEC0DE0000B7', rules: READ_A_WRITE_B } });

const CC = { ntag203: 0x12, ntag213: 0x12, ntag215: 0x3e, ntag216: 0x6d };
const tag = (id, serial, records, pages = {}, meta) => ultralight(id, serial, { 3: [0xe1, 0x10, CC[id], 0x00], 4: ndef(...records), ...pages }, meta);
/** Configuration without password protection: AUTH0 lies beyond the last page. */
const OPEN = [0x04, 0x00, 0x00, 0xff];

/** `page` is where the example is most interesting, `text` its description under `demo` in the language files. */
export const DEMOS = [
    { id: 'transit', format: 'bin', card: '1k', icon: 'compare', page: 'diff', files: {
        'transit-before.mfd': () => transit(1250, 17, '2026-12-01T08:15:00Z'),
        'transit-after.mfd': () => transit(1100, 18, '2026-12-03T17:40:00Z'),
    } },
    { id: 'rules', format: 'bin', card: '1k-ev1', icon: 'lock', page: 'analyze', files: { 'access-rules-ev1.bin': accessRules } },
    { id: 'loyalty', format: 'bin', card: 'ulc', icon: 'key', page: 'content', files: {
        // Page 41 is the counter; AUTH0 = 16 and AUTH1 = 1 ask for a login to write from page 16 on.
        'loyalty-ultralight-c.bin': () => ultralight('ulc', 0x11, { 4: ascii('DEMO LOYALTY'), 16: ascii('STAMPS: 7 OF 10'), 41: [7, 0, 0, 0], 42: [16, 0, 0, 0], 43: [1, 0, 0, 0] }),
    } },
    { id: 'poster', format: 'bin', card: 'ntag215', icon: 'bookmark', page: 'content', files: {
        'poster-ntag215.bin': () => tag('ntag215', 0x12, [['Sp', message([link(HTTPS, 'example.com/museum'), text('it', 'Museo demo'), text('en', 'Demo museum'), ['act', [0]]])]], { 131: OPEN }),
    } },
    { id: 'canteen', format: 'bin', card: 'srix4k', icon: 'hash', page: 'analyze', files: {
        // Five meals used and 37 left; the lowest lock bit protects blocks 7 and 8.
        'hf-14b-D0020CDEC0DE0001-dump.bin': () => srix('srix4k', 'D0020CDEC0DE0001', { 0: [0xe0, 0xff, 0xff, 0xff], 5: [37, 0, 0, 0], 7: ascii('CANTEEN '), 9: ascii('DEMO MEALS  '), 16: ascii('LAST 2026-12-01 '), 255: [0xff, 0xff, 0xff, 0xfe] }),
    } },
    { id: 'hotel', format: 'eml', card: '2k', icon: 'rows', page: 'content', files: { 'hotel-2k.eml': hotel } },
    { id: 'ticket', format: 'eml', card: 'ul', icon: 'tag', page: 'analyze', files: {
        // Five rides used, one bit each. Page 4 is locked, and so is the lock itself for pages 4-9 (page 2, from byte 2).
        'ticket-ultralight.eml': () => ultralight('ul', 0x13, { 2.5: [0x12, 0x00], 3: [0x1f, 0, 0, 0], 4: ascii('DEMO TICKET 10X') }),
    } },
    { id: 'phone', format: 'eml', card: 'ntag203', icon: 'phone', page: 'content', files: { 'phone-ntag203.eml': () => tag('ntag203', 0x14, [link(TEL, '+390000000000')], { 41: [3, 0, 0, 0] }) } },
    { id: 'badge', format: 'mct', card: 'mini', icon: 'card', page: 'view', files: { 'badge-mini.mct': badge } },
    { id: 'link', format: 'flipper', card: '1k', icon: 'link', page: 'content', files: { 'link-classic-1k.nfc': classicTag } },
    { id: 'gate', format: 'flipper', card: 'sri512', icon: 'lock', page: 'content', files: {
        // Three passages used, 97 left; blocks 7-9 are locked.
        'gate-sri512.nfc': () => srix('sri512', 'D0021BDEC0DE0002', { 0: [0xf8, 0xff, 0xff, 0xff], 5: [97, 0, 0, 0], 7: ascii('DEMO GATE  B'), 10: ascii('ZONE 4  '), 255: [0xff, 0xff, 0x7f, 0xfc] }),
    } },
    { id: 'rides', format: 'flipper', card: 'ul11', icon: 'hash', page: 'content', files: {
        // Login needed to write from page 8 on, 3 attempts.
        'rides-ultralight-ev1.nfc': () => ultralight('ul11', 0x15, { 4: ascii('DEMO RIDES'), 16: [0x00, 0x00, 0x00, 0x08], 17: [0x03, 0x05, 0x00, 0x00] }, { counters: counters(12, 3, 0) }),
    } },
    { id: 'wifi', format: 'flipper', card: 'ntag213', icon: 'wifi', page: 'content', files: { 'wifi-ntag213.nfc': () => tag('ntag213', 0x16, [wifi('Demo-WiFi', 'demo-password')], { 41: OPEN }) } },
    { id: 'city', format: 'pm3json', card: '4k', icon: 'grid', page: 'content', files: { 'city-card-4k.json': city } },
    { id: 'event', format: 'pm3json', card: 'ul21', icon: 'lock', page: 'content', files: {
        'event-ultralight-ev1.json': () => ultralight('ul21', 0x17, { 4: ascii('DEMO EVENT PASS GATE B SEAT 14'), 36: [0x01, 0x00, 0x00, 0xbd], 37: [0x00, 0x00, 0x00, 0x10], 38: [0x80, 0x05, 0x00, 0x00] }, { counters: counters(1, 0, 0) }),
    } },
    { id: 'secure', format: 'pm3json', card: 'ulaes', icon: 'key', page: 'content', files: {
        // Page 41 byte 3 is AUTH0; page 42 allows counter 2 without a login and sets a limit of 10 attempts.
        'secure-ultralight-aes.json': () => ultralight('ulaes', 0x18, { 4: ascii('DEMO SECURE'), 41: [0x00, 0x00, 0x00, 0x10], 42: [0x8c, 0x05, 0x0a, 0x00] }, { counters: counters(5, 0, 2) }),
    } },
    { id: 'contact', format: 'pm3json', card: 'ntag216', icon: 'text', page: 'content', files: {
        'contact-ntag216.json': () => tag('ntag216', 0x19, [
            ['text/vcard', ascii('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Maria Rossi\r\nORG:Demo\r\nEMAIL:maria@example.com\r\nEND:VCARD\r\n'), 2],
            text('it', 'Ciao!'), text('en', 'Hello!'), text('de', 'Hallo!'),
        ], { 227: OPEN }),
    } },
];

/** @returns {{name: string, bytes: Uint8Array}[]} Files of an example, as if read from disk */
export const demoFiles = ({ format, files }) => Object.entries(files).map(([name, build]) => ({ name, bytes: serializeDump(build(), format) }));
