import { describe, expect, it } from 'vitest';
import { audit } from '@mifarelab/core/audit';
import { encodeAccess, encodeValue } from '@mifarelab/core/classic';
import { codeText, decompile } from '@mifarelab/core/decompile';
import { createClassic } from '@mifarelab/core/dump';
import { describeAnalysis, sha256, toCsv } from '@mifarelab/core/export';
import { parseDump } from '@mifarelab/core/formats';
import { compareCards, timeline } from '@mifarelab/core/history';
import { packDump, parseProject, serializeProject, timeInName, unpackDump } from '@mifarelab/core/project';
import { search } from '@mifarelab/core/search';
import { canModify, rulesOf } from '@mifarelab/core/rules';
import { mapDump } from '@mifarelab/core/stats';
import { analyze, overlap } from '@mifarelab/core/structure';
import { createTemplate, findTemplate, parseTemplate, serializeTemplate } from '@mifarelab/core/templates';
import { CHECKSUMS } from '@mifarelab/core/checksums';
import { DEMOS, demoFiles } from '../src/demo';

const open = (id) => demoFiles(DEMOS.find((demo) => demo.id === id)).map(({ name, bytes }) => parseDump(name, bytes));
const code = (dump, options) => codeText(decompile(dump, analyze(dump, options)));

let seed = 11;
const random = (limit = 256) => (seed = (seed * 48271) % 2147483647) % limit;
/** A Classic 1K with the given blocks. */
function card(blocks = {}, uid = [0xde, 0xc0, 0xde, 9]) {
    const bytes = new Uint8Array(1024);
    bytes.set([...uid, uid.reduce((a, b) => a ^ b), 0x88, 4, 0]);
    for (let sector = 0; sector < 16; sector++) bytes.set([255, 255, 255, 255, 255, 255, ...encodeAccess(['000', '000', '000', '001']), 0x69, 255, 255, 255, 255, 255, 255], sector * 64 + 48);
    for (const [block, data] of Object.entries(blocks)) bytes.set(data, block * 16);
    return { ...createClassic(bytes, new Uint8Array(1024).fill(1)), name: 'card.bin', format: 'bin' };
}
const ascii = (text) => [...new TextEncoder().encode(text)];
const unix = (text) => { const n = Date.parse(text) / 1000; return [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255]; };
const recent = (days) => new Date(Date.now() - days * 86400000).toISOString();

describe('automatic analysis', () => {
    it.each(DEMOS.map(({ id }) => id))('%s: every byte belongs to one field with a name of its own', (id) => {
        for (const dump of open(id)) {
            const { fields } = analyze(dump);
            const owners = new Uint8Array(dump.bytes.length);
            for (const { start, end } of fields) for (let i = start; i < end; i++) owners[i]++;
            expect(Array.from(owners).every((count, i) => count === 1 || (count === 0 && !dump.known[i]))).toBe(true);
            expect(new Set(fields.map(({ name }) => name)).size).toBe(fields.length);
            expect(fields.every(({ name }) => /^[a-z_][a-z0-9_]*$/.test(name))).toBe(true);
            expect(code(dump)).not.toMatch(/undefined |NaN|\[object|null/);
        }
    });

    it('understands the transport card', () => {
        const [before, after] = open('transit');
        const text = code(after, { siblings: [before, after] });
        expect(text).toContain('value_t value_5 = 1100;');
        expect(text).toContain('value_t value_6 = value_5;');
        expect(text).toContain('uint16_t counter_8 = 18;');
        expect(text).toContain('time_t date_8 = 2026-12-03 17:40:00;');
        expect(text).toContain('checksum_8 = crc8_mad(&counter_8, 15);');
        expect(analyze(after).profile.kinds[0]).toMatchObject({ id: 'purse', at: 80 });
        // From one dump alone an 8-bit checksum is not proven, so nothing is claimed.
        expect(analyze(after).fields.some(({ role }) => role === 'checksum')).toBe(false);
    });

    it('recognizes what cards are', () => {
        const kinds = (id) => analyze(open(id)[0]).profile.kinds.map(({ id: kind, cluster }) => cluster ?? kind);
        expect(kinds('link')).toEqual(['ndef']);
        expect(kinds('city')).toEqual(expect.arrayContaining(['c40', 'c18', 'c58', 'c71', 'holder']));
        expect(kinds('ticket')).toEqual(['ticket']);
        expect(kinds('hotel')).toContain('c70');
        expect(analyze(card()).profile.kinds).toEqual([{ id: 'blank', at: null }]);
        const clone = card();
        clone.bytes.set([0x62, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69], 8);
        expect(analyze(clone).profile.chip).toBe('Fudan / clone');
        expect(analyze(open('transit')[0]).profile.chip).toBe(null);
    });

    it('finds a log: dates, sequence numbers, checksums and one structure for all entries', () => {
        const crc = CHECKSUMS.find(({ id }) => id === 'crc16_ccitt').compute;
        const entry = (n) => {
            const data = [n, 1, ...unix(recent(40 - n)), 0x42, n * 7, 0x10 + n * 3, 0x99, 0, 0, 0, 0];
            const sum = crc(Uint8Array.from(data));
            return [...data, sum >> 8, sum & 255];
        };
        const dump = card({ 8: entry(5), 9: entry(6), 10: entry(3), 12: entry(4) });
        // The newest entry follows the oldest one, as in a ring buffer: 5, 6 | 3, 4
        const { fields, records, profile } = analyze(dump);
        const at = (start) => fields.find((field) => field.start === start);
        expect(at(128)).toMatchObject({ role: 'counter', type: 'u16le' });
        expect(at(130)).toMatchObject({ role: 'date', type: 'unixle', trust: 'likely' });
        expect(at(142)).toMatchObject({ role: 'checksum', type: 'u16be', refs: [{ algorithm: 'crc16_ccitt', start: 128, end: 142 }] });
        expect(records).toEqual([{ name: 'record_a', units: [8, 9, 10, 12] }]);
        expect(profile.kinds.map(({ id }) => id)).toContain('log');
        expect(code(dump)).toContain('record_a entry_12 = { ');
    });

    it('finds the UID, backups, calendar dates and encrypted sectors', () => {
        const noise = Array.from({ length: 48 }, (_, i) => (i * 73 + 41) & 255);
        const dump = card({ 4: [1, 2, 0xde, 0xc0, 0xde, 9, 0x20, 0x27, 0x06, 0x30], 5: [9, 0xde, 0xc0, 0xde], 8: [7, 1, 9, 3, 7, 5], 12: [7, 1, 9, 3, 7, 5], 16: noise });
        const { fields } = analyze(dump);
        const at = (start) => fields.find((field) => field.start === start);
        expect(at(66)).toMatchObject({ role: 'uidCopy' });
        expect(at(70)).toMatchObject({ role: 'date', type: 'ymd8' });
        expect(at(80).refs[0]).toMatchObject({ kind: 'uid', reversed: true });
        expect(at(192).refs).toEqual([{ kind: 'copyOf', start: 128, end: 144 }]);
        expect([256, 272, 288].map((start) => at(start).role)).toEqual(['dense', 'dense', 'dense']);
    });

    it('rarely sees a checksum, a date or a text in random bytes', () => {
        let wrong = 0;
        for (let round = 0; round < 60; round++) {
            const blocks = Object.fromEntries([4, 8, 9, 12, 13, 14, 20, 24].map((block) => [block, Array.from({ length: 16 }, () => random())]));
            wrong += analyze(card(blocks)).fields.filter(({ source, trust, role }) => source === 'auto' && trust !== 'guess' && !['padding', 'dense'].includes(role)).length;
        }
        expect(wrong).toBeLessThanOrEqual(6);
    });

    it('lets the user redefine fields, also as bits', () => {
        const [dump] = open('transit');
        const user = [{ start: 80, end: 84, name: 'credit', type: 'i32le', scale: 100, unit: '€' }, { start: 134, end: 136, name: 'zone', type: 'u16be', bits: [0, 6] }, { start: 134, end: 136, name: 'stop', type: 'u16be', bits: [6, 10] }];
        const { fields } = analyze(dump, { user });
        expect(fields.filter(({ source }) => source === 'user').map(({ id, name }) => [id, name])).toEqual([['80', 'credit'], ['134.0', 'zone'], ['134.6', 'stop']]);
        const text = code(dump, { user });
        expect(text).toContain('credit = 12.50 €');
        expect(text).toContain('uint16_t zone : 6 = 16;');
        expect(text).toContain('uint16_t stop : 10 = 519;');
        // Naming some bytes does not hide what the rest of the block is.
        expect(code(dump, { user, siblings: open('transit') })).toContain('checksum_8 = crc8_mad(&counter_8, 15);');
        // It is still a value block, with its copies, its rules and its backup.
        expect(text).toContain('[[read: A|B, write: B, inc: B, dec: A|B]]\n    value_t credit = 12.50 €;\n    value_t value_6 = credit;');
        expect(overlap(user[1], user[2])).toBe(false);
        expect(overlap({ ...user[1], lsb: true }, user[2])).toBe(true);
    });
});

describe('rules in the decompiled view', () => {
    it('belong to each block when they differ, and to the sector when they do not', () => {
        const text = code(open('transit')[1]);
        expect(text).toContain('struct sector_1 {\n    [[read: A|B, write: B]]\n    char text_4[16] = "DEMO TRANSIT";\n    [[read: A|B, write: B, inc: B, dec: A|B]]\n    value_t value_5 = 1100;\n    value_t value_6');
        expect(text).toContain('[[read: A|B, write: B]]\nstruct sector_2 {\n    ');
        expect(text).toContain('    [[key A write: B, access read: A|B, access write: B, key B read: never, key B write: B]]\n    trailer_t trailer');
        // Block 0 can never be written; the readable key B of a factory sector opens nothing.
        expect(text).toContain('struct sector_0 {\n    [[read: A, write: never]]\n    byte ');
        expect(text).toContain('[[read: A, write: A]]\n    // 32 zero bytes');
    });
    it('warn about invalid or missing access bits', () => {
        const dump = card({ 4: [1], 8: [1] });
        dump.bytes[64 + 54] ^= 1;
        dump.known[128 + 55] = 0;
        expect(code(dump)).toContain('[[invalid access bits]]\nstruct sector_1 {');
        expect(code(dump)).toContain('[[access: not read]]\nstruct sector_2 {');
    });
    it('show passwords and lock bits on Ultralight and NTAG', () => {
        const rides = open('rides')[0]; // Password to write from page 8
        expect([rulesOf(rides, 7), rulesOf(rides, 8)].map(({ ops }) => ops.write)).toEqual([['any'], ['password']]);
        const event = open('event')[0]; // Password for everything from page 16, pages 16 and 17 locked
        expect([15, 16, 18].map((page) => rulesOf(event, page).ops)).toEqual([{ read: ['any'], write: ['any'] }, { read: ['password'], write: [] }, { read: ['password'], write: ['password'] }]);
        expect(rulesOf(open('ticket')[0], 4).ops.write).toEqual([]);
        expect(code(open('ticket')[0])).toContain('[[read: any, write: never]]  // page 4\n    [[read: any, write: any]]  // pages 5-15');
    });
    it('tell what each key can change', () => {
        const [dump] = open('transit');
        const { fields } = analyze(dump);
        const names = (actor) => fields.filter((field) => field.start < 192 && field.start >= 64 && canModify(dump, field, actor)).map(({ name }) => name);
        expect(names('A')).toEqual(expect.arrayContaining(['value_5', 'value_6']));
        expect(names('A').some((name) => name.startsWith('text') || name.startsWith('key'))).toBe(false);
        expect(names('B')).toEqual(expect.arrayContaining(['text_4', 'value_5', 'key_a_7', 'key_b_7']));
    });
});

describe('templates', () => {
    const dumps = open('transit');
    const user = [{ start: 80, end: 84, name: 'credit', type: 'i32le', scale: 100, unit: '€' }];
    const template = createTemplate('Demo transit', dumps[0], analyze(dumps[0], { siblings: dumps, user }), dumps);

    it('survive a trip through a file and recognize the same kind of card', () => {
        const read = parseTemplate(serializeTemplate(template));
        expect(read).toEqual(template);
        expect(findTemplate(dumps[1], [read])).toBe(read);
        expect(findTemplate(open('badge')[0], [read])).toBe(null);
        expect(code(dumps[1], { template: read })).toContain('credit = 11.00 €');
        const city = open('city')[0];
        expect(createTemplate('City', city, analyze(city)).match).toContainEqual({ sector: 1, aid: '4001' });
    });

    it('refuse damaged files', () => {
        const change = (edit) => { const raw = JSON.parse(serializeTemplate(template)); edit(raw); return () => parseTemplate(JSON.stringify(raw)); };
        for (const edit of [
            (raw) => { raw.kind = 'x'; }, (raw) => { raw.version = 9; }, (raw) => { raw.fields = []; }, (raw) => { raw.fields[0].type = 'constructor'; }, (raw) => { raw.fields[0].length = 5000; },
            (raw) => { raw.fields[0].block = -1; }, (raw) => { raw.fields[0].name = '!!'; }, (raw) => { raw.fields.push(raw.fields[0]); }, (raw) => { raw.fields[0].bits = [9, 1]; }, (raw) => { raw.match = [{}]; }, (raw) => { raw.fields[0] = null; },
        ]) expect(change(edit)).toThrowError('invalidTemplate');
        expect(() => parseTemplate('{')).toThrowError('invalidTemplate');
    });
});

describe('search', () => {
    const [dump] = open('transit');
    const places = (kind, query) => search([dump], kind, query)?.map(({ start, end }) => [start, end]);
    it('finds bytes with wildcards, text, numbers and patterns', () => {
        expect(places('hex', 'E2 ?? 00')).toEqual([[80, 83], [88, 91], [96, 99], [104, 107]]);
        expect(places('hex', '4?454D')).toEqual([[64, 67]]);
        expect(places('hex', '?445 4D')).toEqual([[64, 67]]);
        expect(places('text', 'transit')).toEqual([[69, 76]]);
        expect(places('number', '1250').length).toBe(4);
        expect(places('regex', '\\d{4}-\\d\\d')).toEqual([[150, 157]]);
        expect(places('hex', '')).toEqual([]);
        expect([['hex', 'E'], ['hex', 'XY'], ['regex', '('], ['number', '1.5']].map(([kind, query]) => search([dump], kind, query))).toEqual([null, null, null, null]);
    });
    it('skips bytes that were not read', () => {
        const [badge] = open('badge');
        expect(search([badge], 'regex', '[^]{70}').every(({ start, end }) => badge.known.subarray(start, end).every(Boolean))).toBe(true);
    });
});

it('maps a card', () => {
    const noise = Array.from({ length: 48 }, (_, i) => (i * 73 + 41) & 255);
    const { kinds, duplicates, sections } = mapDump(card({ 4: ascii('HELLO WORLD'), 5: [1, 2, 3], 6: [1, 2, 3], 8: noise, 12: new Array(16).fill(255) }));
    expect([4, 5, 7, 8, 9, 12, 13].map((unit) => kinds[unit])).toEqual(['text', 'plain', 'trailer', 'dense', 'dense', 'fixed', 'empty']);
    expect(duplicates).toEqual([[5, 6]]);
    expect(sections[2].entropy).toBe(1);
    expect(sections[5].entropy).toBe(null);
});

describe('history', () => {
    it('follows the fields of a card', () => {
        const { rows, changes } = timeline(open('transit'));
        expect(changes).toEqual([null, 11]);
        expect(rows.map(({ field, values }) => [field.name, ...values])).toEqual([['value_5', '1250', '1100'], ['counter_8', '17', '18'], ['date_8', '2026-12-01 08:15:00', '2026-12-03 17:40:00'], ['checksum_8', expect.anything(), expect.anything()]]);
    });

    it('tells fixed bytes from those of each card', () => {
        const make = (n, credit) => card({ 4: ascii('SAME TEXT'), 5: encodeValue(credit, 5), 6: [n, 1, 2, 3, 200 - n] }, [0x10, 0x20, 0x30, n]);
        const { kinds, counts, cards } = compareCards([make(1, 10), make(1, 12), make(2, 12), make(3, 12)]);
        expect(cards).toBe(3);
        expect([64, 80, 96, 97, 100].map((at) => kinds[at])).toEqual(['fixed', 'varying', 'uid', 'fixed', 'card']);
        expect(Object.values(counts).reduce((a, b) => a + b)).toBe(1024);
    });
});

describe('projects', () => {
    it.each(DEMOS.map(({ id }) => id))('%s survives being stored', (id) => {
        for (const dump of open(id)) {
            const text = serializeProject([{ id: 'x', time: 5, note: 'n', dump: packDump(dump) }]);
            const [entry] = parseProject(text);
            const { file: _FILE, ...rest } = dump;
            expect(unpackDump(entry.dump)).toEqual(rest);
        }
    });
    it('refuses damaged files and reads dates in names', () => {
        for (const text of ['', '{}', '{"kind":"mifarelab-project","entries":[{}]}', '{"kind":"mifarelab-project","entries":[{"dump":{"family":"classic","card":"1k","data":"zz"}}]}']) expect(() => parseProject(text)).toThrowError('invalidProject');
        expect(timeInName('card_2026-12-01_0815.bin')).toBe(new Date(2026, 11, 1, 8, 15).getTime());
        expect(timeInName('hf-mf-DEC0DE01-dump.bin')).toBe(null);
    });
});

describe('audit', () => {
    const ids = (dump) => audit(dump).map(({ id }) => id);
    it('reports what is wrong and nothing else', () => {
        expect(audit(open('transit')[0]).filter(({ severity }) => severity !== 'low' && severity !== 'info')).toEqual([]);
        const factory = audit(card({ 4: ascii('SECRET') }));
        expect(factory.find(({ id }) => id === 'publicKey')).toMatchObject({ severity: 'high', sectors: [1] });
        expect(factory.map(({ id }) => id)).toEqual(expect.arrayContaining(['trailerByA', 'keyBReadable', 'publicKeyEmpty', 'crypto1']));
        expect(factory.map(({ severity }) => ['high', 'medium', 'low', 'info'].indexOf(severity))).toEqual(factory.map(({ severity }) => ['high', 'medium', 'low', 'info'].indexOf(severity)).sort());
        expect(ids(open('city')[0])).toContain('personalData');
        // The keys of a public tag are fine in its data, but not the one that writes the directory.
        expect(audit(open('link')[0]).find(({ id }) => id === 'publicKey').sectors).toEqual([0]);
        expect(ids(open('link')[0])).toContain('ndefWritable');
        expect(ids(open('wifi')[0])).toContain('ndefWritable');
        expect(ids(open('rides')[0])).not.toContain('noLimit');
        expect(ids(open('badge')[0])).toContain('incomplete');
    });
    it('sees invalid access bits, wrong check bytes and shared keys', () => {
        const dump = card({ 4: [1], 8: [1] });
        dump.bytes[4] ^= 1;
        dump.bytes[1 * 64 + 54] ^= 1;
        for (const sector of [2, 3]) dump.bytes.set([1, 2, 3, 4, 5, 6], sector * 64 + 48);
        expect(ids(dump)).toEqual(expect.arrayContaining(['bcc', 'accessInvalid', 'keyReused']));
        expect(audit(dump).find(({ id }) => id === 'keyReused').sectors).toEqual([2, 3]);
    });
});

it('exports data that spreadsheets and scripts can read', async () => {
    const [dump] = open('transit');
    const data = describeAnalysis(dump, analyze(dump));
    expect(data.fields.find(({ name }) => name === 'value_5')).toMatchObject({ block: 5, offset: 0, length: 4, value: '1250' });
    expect(toCsv([['a"b', 'c,d', '=1+1', '-5', null]])).toBe('"a""b","c,d",\'=1+1,-5,\r\n');
    expect(await sha256(new TextEncoder().encode('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
