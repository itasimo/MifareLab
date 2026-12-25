import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it } from 'vitest';
import { analyze } from '@mifarelab/core/structure';
import { decompile, codeText } from '@mifarelab/core/decompile';
import { crc } from '@mifarelab/core/checksums';
import { TYPES, readField, setDisplay } from '@mifarelab/core/decoders';
import { createClassic, createUltralight, getValue } from '@mifarelab/core/dump';
import { countEdits, setByte } from '@mifarelab/core/edit';
import { parseDump } from '@mifarelab/core/formats';
import { studyGroup } from '@mifarelab/core/group';
import { findHypotheses, parseFacts } from '@mifarelab/core/hypotheses';
import { LIBRARY } from '@mifarelab/core/library';
import { madCrc } from '@mifarelab/core/mad';
import { decodeNdef } from '@mifarelab/core/ndef';
import { TAGS, buildMessage, createTag, findProblem, findRoom, sizeOf, writeMessage } from '@mifarelab/core/ndefWrite';
import { EXAMPLES } from '../src/scripts';
import { cleanOpened, cleanReading, describeForPlugin, workerSource } from '@mifarelab/core/plugins';
import { startCard, operationsOf, runCommand } from '@mifarelab/core/simulate';
import { findTemplate } from '@mifarelab/core/templates';
import { commit, goTo, redo, setNote, undo, versionsOf } from '@mifarelab/core/versions';
import { editableText, encodeField, parseDate, writeField } from '@mifarelab/core/write';
import { DEMOS, demoFiles } from '../src/demo';

const demo = (id) => demoFiles(DEMOS.find((entry) => entry.id === id)).map(({ name, bytes }) => parseDump(name, bytes));
const field = (program, name) => program.fields.find((entry) => entry.name === name);
const ascii = (text) => [...new TextEncoder().encode(text)];
const FF = new Array(6).fill(0xff);

afterEach(() => setDisplay({ dates: 'iso', localTime: false, decimal: '.' }));

describe('writing values', () => {
    const [before, after] = demo('transit');
    const program = analyze(after, { siblings: [before, after] });

    it('writes what it reads, for every type that can read the bytes', () => {
        const dump = createClassic(new Uint8Array(1024), new Uint8Array(1024).fill(1));
        const samples = [[0x12, 0x07, 0x26, 0x20], [0x20, 0x26, 0x12, 0x03], [0x01, 0x02, 0x03, 0x04], [0x68, 0xf0, 0x1c, 0x5b], [0x5b, 0x1c, 0xf0, 0x68], [0x26, 0x12, 0x03, 0], [0, 0, 0xe0, 0x3f], [0x3f, 0xe0, 0, 0], [0xff, 0xff, 0xff, 0xfe], [1, 0, 0, 0], [0x59, 0x4c, 0x59, 0x4c]];
        const tried = new Set();
        for (const [type, { size }] of Object.entries(TYPES)) {
            for (const sample of samples) {
                dump.bytes.set(sample, 64);
                const target = { start: 64, end: 64 + (size ?? 4), type };
                const read = readField(dump, target);
                if (!read) continue;
                const written = encodeField(dump, target, read.text);
                expect([type, written && [...written]]).toEqual([type, type.startsWith('dos') || type === 'text' ? written && [...written] : sample.slice(0, size ?? 4)]);
                // A FAT time has steps of two seconds and text may hold escapes: the reading must still be the same.
                dump.bytes.set(written, 64);
                expect(readField(dump, target).text).toBe(read.text);
                tried.add(type);
            }
        }
        expect(Object.keys(TYPES).filter((type) => !tried.has(type))).toEqual([]);
    });

    it('refuses what does not fit', () => {
        const target = { start: 64, end: 66, type: 'u16le' };
        for (const text of ['65536', '-1', 'abc', '', '1.5']) expect(encodeField(after, target, text)).toBeNull();
        expect(encodeField(after, target, '0xFFFF')).toEqual([255, 255]);
        expect(encodeField(after, { ...target, scale: 100, unit: '€' }, '12,50 €')).toEqual([0xe2, 0x04]);
        expect(encodeField(after, { ...target, values: { 7: 'adult' } }, 'adult')).toEqual([7, 0]);
        expect(() => writeField(after, target, 'x', program)).toThrow('invalidValue');
    });

    it('changes only its bits', () => {
        const dump = createClassic(new Uint8Array(1024).fill(0xff), new Uint8Array(1024).fill(1));
        expect(encodeField(dump, { start: 64, end: 66, type: 'u16le', bits: [5, 6] }, '0')).toEqual([0xf8, 0x1f]);
        expect(encodeField(dump, { start: 64, end: 66, type: 'u16le', bits: [5, 6], lsb: true }, '0')).toEqual([0x1f, 0xf8]);
        expect(encodeField(dump, { start: 64, end: 66, type: 'u16le', bits: [5, 6] }, '64')).toBeNull();
    });

    it('brings along copies and backup of a value', () => {
        const { dump, copies } = writeField(after, field(program, 'value_5'), '2000', program);
        expect(getValue(dump, 5)).toEqual({ value: 2000, address: 5 });
        expect(getValue(dump, 6)).toEqual({ value: 2000, address: 6 });
        expect(copies).toEqual([96]);
        expect(dump.previous).toBe(after);
        const alone = writeField(after, field(program, 'value_5'), '2000', program, { follow: false });
        expect(countEdits(alone.dump)).toBeLessThanOrEqual(4);
        expect(getValue(alone.dump, 5)).toBeNull();
        // From the backup to the original too
        expect(getValue(writeField(after, field(program, 'value_6'), '7', program).dump, 5).value).toBe(7);
    });

    it('computes the checksums it knows', () => {
        const dumps = [3, 4, 5, 6].map((n) => {
            const bytes = new Uint8Array(1024);
            bytes.set([1, 2, 3, 4, 4]);
            const data = [0x20, n, 0x11, n * 7, 0x42, 9, n + 1, 0, 5, 6, 7, 8, 9, 10];
            const sum = crc({ width: 16, poly: 0x1021, init: 0xffff })(data);
            bytes.set([...data, sum >> 8, sum & 255], 128);
            return createClassic(bytes, new Uint8Array(1024).fill(1));
        });
        const own = analyze(dumps[3], { siblings: dumps, user: [{ start: 129, end: 130, type: 'u8', name: 'rides' }] });
        const { dump, checksums } = writeField(dumps[3], field(own, 'rides'), '99', own);
        expect(checksums).toHaveLength(1);
        const sum = crc({ width: 16, poly: 0x1021, init: 0xffff })(dump.bytes.subarray(128, 142));
        expect([dump.bytes[142], dump.bytes[143]]).toEqual([sum >> 8, sum & 255]);
    });

    it('keeps the application directory right', () => {
        const [city] = demo('city');
        const own = analyze(city);
        const { dump, checksums } = writeField(city, field(own, 'aid_sector_5'), '0x4001', own);
        expect(madCrc(dump.bytes.subarray(17, 48))).toBe(dump.bytes[16]);
        expect(checksums).toHaveLength(1);
    });

    it('reads dates as the settings write them', () => {
        expect(parseDate('2026-12-03 17:40')).toBe(Date.UTC(2026, 11, 3, 17, 40) / 1000);
        expect(parseDate('31/12/2026')).toBe(Date.UTC(2026, 11, 31) / 1000);
        expect(parseDate('31/02/2026')).toBeNull();
        setDisplay({ dates: 'mdy' });
        expect(parseDate('12/31/2026')).toBe(Date.UTC(2026, 11, 31) / 1000);
        setDisplay({ dates: 'dmy', decimal: ',' });
        const dump = createClassic(new Uint8Array(1024), new Uint8Array(1024).fill(1));
        dump.bytes.set([0xe2, 0x04, 0x20, 0x26, 0x12, 0x03], 64);
        expect(readField(dump, { start: 64, end: 66, type: 'u16le', scale: 100 }).text).toBe('12,50');
        expect(readField(dump, { start: 66, end: 70, type: 'ymd8' }).text).toBe('03/12/2026');
        expect(encodeField(dump, { start: 66, end: 70, type: 'ymd8' }, '04/12/2026')).toEqual([0x20, 0x26, 0x12, 0x04]);
        expect(editableText(dump, { start: 64, end: 66, type: 'u16le', scale: 100, unit: '€' })).toBe('12,50');
    });
});

describe('versions', () => {
    const [start] = demo('badge');
    const edit = (dump, at, value) => commit(setByte(dump, at, value), { kind: 'bytes' });

    it('goes back, forward and to any point', () => {
        const last = edit(edit(edit(start, 64, 1), 65, 2), 66, 3);
        expect(versionsOf(last)).toHaveLength(4);
        const back = undo(undo(last));
        expect([...back.bytes.slice(64, 67)]).toEqual([1, start.bytes[65], start.bytes[66]]);
        expect(versionsOf(back).map(({ current, undone }) => [current, undone])).toEqual([[false, false], [true, false], [false, true], [false, true]]);
        expect(redo(redo(back)).bytes).toEqual(last.bytes);
        expect(goTo(back, 3).bytes).toEqual(last.bytes);
        expect(goTo(back, 0).previous).toBeUndefined();
        expect(undo(start).bytes).toEqual(start.bytes);
        expect(redo(last).bytes).toEqual(last.bytes);
    });

    it('drops what was undone after a new edit, and keeps notes', () => {
        const two = edit(edit(start, 64, 1), 65, 2);
        const noted = setNote(two, 1, ' first ');
        expect(versionsOf(undo(noted))[1].note).toBe('first');
        const other = edit(undo(noted), 70, 9);
        expect(versionsOf(other)).toHaveLength(3);
        expect(versionsOf(other)[1].note).toBe('first');
        expect(versionsOf(other)[2]).toMatchObject({ note: undefined, ranges: [[70, 71]], current: true });
        expect(countEdits(other)).toBe(2);
    });
});

describe('simulated Classic', () => {
    const [transit] = demo('transit');
    const run = (state, ...commands) => commands.reduce(({ state: now }, command) => runCommand(now, command), { state });
    const key = (text) => text.match(/../g).map((pair) => parseInt(pair, 16));
    const A1 = { op: 'auth', unit: 5, key: 'A', secret: key('DEC0DE0000A1') };
    const B1 = { op: 'auth', unit: 5, key: 'B', secret: key('DEC0DE0000B1') };

    it('asks for a login and the right key', () => {
        const card = startCard(transit);
        expect(runCommand(card, { op: 'read', unit: 5 })).toMatchObject({ ok: false, reason: { id: 'noLogin' } });
        expect(runCommand(card, { ...A1, secret: FF })).toMatchObject({ ok: false, reason: { id: 'wrongKey' } });
        expect(run(card, A1, { op: 'read', unit: 8 })).toMatchObject({ ok: false, reason: { id: 'otherSector' } });
        expect(run(card, A1, { op: 'read', unit: 5 })).toMatchObject({ ok: true, sent: '30 05' });
    });

    it('lets key A only spend', () => {
        const card = startCard(transit);
        expect(run(card, A1, { op: 'increment', unit: 5, amount: 1 })).toMatchObject({ ok: false, reason: { id: 'needsKey' } });
        expect(run(card, A1, { op: 'write', unit: 5, data: new Array(16).fill(0) })).toMatchObject({ ok: false });
        const spent = run(card, A1, { op: 'decrement', unit: 5, amount: 150 });
        expect(getValue(spent.state.dump, 5).value).toBe(1250);
        expect(getValue(runCommand(spent.state, { op: 'transfer', unit: 5 }).state.dump, 5).value).toBe(1100);
        expect(getValue(run(card, B1, { op: 'increment', unit: 5, amount: 50 }, { op: 'transfer', unit: 5 }).state.dump, 5).value).toBe(1300);
        expect(getValue(transit, 5).value).toBe(1250);
    });

    it('drops the login after a refusal', () => {
        const refused = run(startCard(transit), A1, { op: 'increment', unit: 5, amount: 1 });
        expect(refused.state.login).toBeNull();
        expect(runCommand(startCard(transit), { op: 'transfer', unit: 5 }).ok).toBe(false);
    });

    it('protects block 0 and hides keys in a trailer', () => {
        const [rules] = demo('rules');
        const login = { op: 'auth', unit: 0, key: 'A', secret: FF };
        expect(run(startCard(rules), login, { op: 'write', unit: 0, data: new Array(16).fill(0) })).toMatchObject({ ok: false, reason: { id: 'manufacturer' } });
        const trailer = run(startCard(rules), login, { op: 'read', unit: 3 });
        expect(trailer.answer.startsWith('00 00 00 00 00 00 FF 07 80')).toBe(true);
        expect(trailer.answer.endsWith('FF FF FF FF FF FF')).toBe(true);
        // A readable key B logs in, then gets nothing.
        expect(run(startCard(rules), { ...login, key: 'B' })).toMatchObject({ ok: true, notes: [{ id: 'keyBReadable' }] });
        expect(run(startCard(rules), { ...login, key: 'B' }, { op: 'read', unit: 1 })).toMatchObject({ ok: false, reason: { id: 'keyBUseless' } });
        const lost = run(startCard(rules), login, { op: 'write', unit: 3, data: new Array(16).fill(0) });
        expect(lost.notes.map(({ id }) => id)).toContain('sectorLost');
        expect(run(lost.state, { ...login, secret: new Array(6).fill(0) }, { op: 'read', unit: 1 })).toMatchObject({ ok: false, reason: { id: 'accessInvalid' } });
    });
});

describe('simulated Ultralight', () => {
    it('reads four pages and rolls over', () => {
        const [ticket] = demo('ticket');
        const card = startCard(ticket);
        const answer = runCommand(card, { op: 'read', unit: 14 });
        expect(answer.notes.map(({ id }) => id)).toContain('rollOver');
        expect(answer.answer.split(' ')).toHaveLength(16);
        expect(runCommand(card, { op: 'read', unit: 16 }).ok).toBe(false);
    });

    it('only adds bits to OTP and locks, and respects locks', () => {
        const [ticket] = demo('ticket');
        const card = startCard(ticket);
        const otp = runCommand(card, { op: 'write', unit: 3, data: [0x20, 0, 0, 0] });
        expect(otp.state.dump.bytes[12]).toBe(0x3f);
        expect(runCommand(card, { op: 'write', unit: 4, data: [1, 2, 3, 4] })).toMatchObject({ ok: false, reason: { id: 'pageLocked' } });
        expect(runCommand(card, { op: 'write', unit: 5, data: [1, 2, 3, 4] }).ok).toBe(true);
        // Page 5 shares the frozen lock bits of pages 4-9; page 10 does not.
        const locks = runCommand(card, { op: 'write', unit: 2, data: [0, 0, 0x20, 0x04] }).state.dump.bytes;
        expect([locks[10], locks[11]]).toEqual([0x12, 0x04]);
        expect(runCommand(card, { op: 'write', unit: 0, data: [0, 0, 0, 0] }).ok).toBe(false);
    });

    it('asks for the password where it is set, and counts', () => {
        const [rides] = demo('rides');
        const card = startCard(rides);
        expect(operationsOf(rides)).toContain('incrementCounter');
        expect(runCommand(card, { op: 'write', unit: 8, data: [1, 2, 3, 4] })).toMatchObject({ ok: false, reason: { id: 'needsPassword' } });
        const logged = runCommand(card, { op: 'login', secret: [1, 2, 3, 4] });
        expect(logged).toMatchObject({ ok: true, notes: [{ id: 'secretAssumed' }] });
        expect(runCommand(logged.state, { op: 'write', unit: 8, data: [1, 2, 3, 4] }).ok).toBe(true);
        expect(runCommand(card, { op: 'incrementCounter', unit: 0, amount: 3 }).state.dump.meta.counters[0].value).toBe(15);
        expect(runCommand(card, { op: 'incrementCounter', unit: 0, amount: 0xffffff }).ok).toBe(false);
        const [loyalty] = demo('loyalty');
        expect(runCommand({ ...startCard(loyalty), login: { password: true } }, { op: 'write', unit: 41, data: [1, 0, 0, 0] }).state.dump.bytes[164]).toBe(8);
        expect(runCommand({ ...startCard(loyalty), login: { password: true } }, { op: 'write', unit: 41, data: [16, 0, 0, 0] }).ok).toBe(false);
    });
});

describe('NDEF writer', () => {
    const forms = [
        { kind: 'link', url: 'example.com/a' }, { kind: 'text', text: 'Però ✓', language: 'it' }, { kind: 'wifi', ssid: 'Rete', security: 'wpa2', password: 'segreta123' },
        { kind: 'contact', name: 'Maria Rossi', phone: '+39 000', email: 'm@example.com', address: 'Via A, 1' }, { kind: 'phone', number: '+39 000 11' }, { kind: 'sms', number: '123', text: 'ciao a te' },
        { kind: 'email', to: 'a@b.c', subject: 'x y' }, { kind: 'place', latitude: '45,46', longitude: '9.19' }, { kind: 'app', package: 'com.example.app' },
    ];

    it('makes tags that the reader understands, on every card', () => {
        for (const { id, room } of TAGS) {
            for (const form of forms) {
                expect(findProblem(form)).toBeNull();
                if (sizeOf([form]) > room) {
                    expect(() => createTag(id, [form])).toThrow('ndefTooLong');
                    continue;
                }
                const dump = createTag(id, [form]);
                const { problem, records, state } = decodeNdef(dump);
                expect([id, form.kind, problem, state, records.length]).toEqual([id, form.kind, null, 'readWrite', 1]);
                expect(findRoom(dump).room).toBeGreaterThanOrEqual(sizeOf([form]));
            }
        }
    });

    it('writes what was asked', () => {
        const { records } = decodeNdef(createTag('ntag216', forms));
        expect(records.map(({ kind }) => kind)).toEqual(['uri', 'text', 'wifi', 'mime', 'uri', 'uri', 'uri', 'uri', 'app']);
        expect(records[0].text).toBe('https://example.com/a');
        expect(records[1]).toMatchObject({ text: 'Però ✓', language: 'it' });
        expect(records[2].networks[0]).toMatchObject({ ssid: 'Rete', key: 'segreta123', authentication: 'WPA2-Personal' });
        expect(records[3].text).toContain('N:Rossi;Maria;;;');
        expect(records[3].text).toContain('Via A\\, 1');
        expect(records[7].text).toBe('geo:45.46,9.19');
    });

    it('fills a tag to the last byte', () => {
        const { room } = TAGS.find(({ id }) => id === 'ntag213');
        const full = [{ kind: 'text', language: 'en', text: 'x'.repeat(room - 2 - 4 - 3) }];
        expect(sizeOf(full)).toBe(room);
        expect(decodeNdef(createTag('ntag213', full)).problem).toBeNull();
        const long = [{ kind: 'text', language: 'en', text: 'x'.repeat(400) }];
        expect(decodeNdef(createTag('1k', long)).records[0].text).toHaveLength(400);
        expect(decodeNdef(createTag('4k', [{ kind: 'text', language: 'en', text: 'y'.repeat(2500) }])).records[0].text).toHaveLength(2500);
    });

    it('replaces the message of an open dump and nothing else', () => {
        for (const id of ['wifi', 'link']) {
            const [dump] = demo(id);
            const next = writeMessage(dump, [forms[0]]);
            expect(decodeNdef(next).records).toEqual([{ kind: 'uri', text: 'https://example.com/a' }]);
            expect(next.previous).toBe(dump);
            const places = findRoom(dump);
            next.bytes.forEach((byte, at) => { if (byte !== dump.bytes[at]) expect(places.area.offsets ? places.area.offsets.includes(at) : at >= 16 && at < 16 + places.area.bytes.length).toBe(true); });
        }
        expect(() => writeMessage(demo('transit')[0], [forms[0]])).toThrow('ndefNotReady');
        // Lock control blocks stay in front.
        const [wifi] = demo('wifi');
        wifi.bytes.set([0x01, 0x03, 0xa0, 0x0c, 0x34, 0x03, 0x00, 0xfe], 16);
        const kept = writeMessage(wifi, [forms[0]]);
        expect([...kept.bytes.slice(16, 22)]).toEqual([0x01, 0x03, 0xa0, 0x0c, 0x34, 0x03]);
        expect(decodeNdef(kept).records).toHaveLength(1);
    });

    it('finds mistakes in the forms', () => {
        expect(findProblem({ kind: 'link', url: ' ' })).toBe('url');
        expect(findProblem({ kind: 'wifi', ssid: 'a', security: 'wpa2', password: 'short' })).toBe('password');
        expect(findProblem({ kind: 'wifi', ssid: 'a', security: 'open' })).toBeNull();
        expect(findProblem({ kind: 'place', latitude: '95', longitude: '0' })).toBe('latitude');
        expect(findProblem({ kind: 'app', package: 'nope' })).toBe('package');
        expect(buildMessage([forms[0]])[0]).toBe(0xd1);
    });
});

describe('hypotheses', () => {
    const now = new Date(2026, 11, 4, 12).getTime();

    it('reads facts in three languages', () => {
        const read = (text) => parseFacts(text, now).map(({ kind, value, change }) => [kind, value, ...(change ? [change] : [])]);
        const day = Date.UTC(2026, 11, 3) / 86400000;
        expect(read('ho pagato 1,50 € alle 8:15')).toEqual(expect.arrayContaining([['amount', 150, -1], ['time', 495]]));
        expect(read('I topped up €20 on 2026-12-03')).toEqual(expect.arrayContaining([['amount', 2000, 1], ['date', day]]));
        expect(read('gestern 3 Fahrten')).toEqual(expect.arrayContaining([['date', day], ['number', 3]]));
        expect(read('il 3/12/2026 "Duomo"')).toEqual(expect.arrayContaining([['date', day], ['text', 'Duomo']]));
        expect(read('no')).toEqual([]);
        expect(read('Duomo')).toEqual([['text', 'Duomo']]);
        expect(read('il link')).toEqual([['link', 'link']]);
        expect(read('link http://92.4.160.222, pagato 3.12.2026')).toEqual([['text', 'http://92.4.160.222'], ['date', day]]);
        expect(read('www.example.com/a')).toEqual([['text', 'www.example.com/a']]);
        expect(read('ho pagato 1.50 il 3.12.26')).toEqual(expect.arrayContaining([['amount', 150, -1], ['date', day]]));
    });

    it('finds links, named or not, also when the tag shortens their start', () => {
        const tag = (text) => {
            const bytes = new Uint8Array(180);
            const uri = [text.startsWith('https://') ? 4 : 0, ...new TextEncoder().encode(text.replace('https://', ''))];
            bytes.set([4, 1, 2, 0x8f, 3, 4, 5, 6, 4, 0x48, 0, 0, 0xe1, 0x10, 0x12, 0, 3, uri.length + 4, 0xd1, 1, uri.length, 0x55, ...uri, 0xfe]);
            return createUltralight(bytes, new Uint8Array(180).fill(1));
        };
        for (const link of ['http://92.4.160.222', 'https://example.com']) {
            const dump = tag(link);
            const start = 23;
            const end = start + link.replace('https://', '').length;
            for (const sentence of [link, 'link', `"${link}"`]) expect(findHypotheses(dump, [], parseFacts(sentence, now))[0], sentence).toMatchObject({ start, end, type: 'text', strength: 'strong' });
        }
    });

    it('finds the purse from what was paid, and the ride from its time', () => {
        const dumps = demo('transit');
        const found = findHypotheses(dumps[1], dumps, parseFacts('ho pagato 1,50 € il 3/12/2026 alle 17:40', now), { offset: 0 });
        const paid = found.find(({ fact }) => fact.kind === 'amount');
        expect(paid).toMatchObject({ start: 80, why: 'delta', before: 1250, after: 1100, strength: 'strong', scale: 100 });
        expect(found.find(({ fact }) => fact.kind === 'date')).toMatchObject({ start: 130, end: 134, type: 'unixle', why: 'dateTime', strength: 'strong' });
        expect(findHypotheses(dumps[1], dumps, parseFacts('alle 17:40', now), { offset: 0 })[0]).toMatchObject({ start: 130, why: 'timeOfDay' });
        expect(findHypotheses(dumps[1], dumps, parseFacts('"transit"', now))[0]).toMatchObject({ start: 69, end: 76, type: 'text' });
    });

    it('says little about random bytes', () => {
        let seed = 7;
        const bytes = Uint8Array.from({ length: 1024 }, () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16 & 255);
        const found = findHypotheses(createClassic(bytes, new Uint8Array(1024).fill(1)), [], parseFacts('12,50 € alle 8:15 il 3/12/2026', now), { offset: 60 });
        expect(found.filter(({ strength }) => strength === 'strong')).toEqual([]);
    });

    it('reads packed transit dates', () => {
        const bytes = new Uint8Array(64);
        const days = (Date.UTC(2026, 11, 3) - Date.UTC(1997, 0, 1)) / 86400000;
        const bits = '101' + days.toString(2).padStart(14, '0') + (495).toString(2).padStart(11, '0') + '0000';
        bytes.set(bits.match(/.{8}/g).map((byte) => parseInt(byte, 2)), 20);
        const [best] = findHypotheses(createUltralight(bytes, new Uint8Array(64).fill(1)), [], parseFacts('3/12/2026 8:15', now));
        expect(best).toMatchObject({ start: 20, type: 'days1997', bits: [3, 14], why: 'packed', strength: 'strong' });
    });
});

describe('group', () => {
    const cards = (count, change = () => {}) => Array.from({ length: count }, (_, i) => {
        const [dump] = demo('transit');
        const uid = [0xa0, i * 3 + 1, i * 7 + 2, i * 5 + 3];
        dump.bytes.set([...uid, uid.reduce((a, b) => a ^ b)]);
        dump.bytes.set([i + 1, 0, i * 31 & 255, i * 17 & 255, 3, 0x69], 128);
        dump.bytes[143] = madCrc(dump.bytes.subarray(128, 143));
        dump.bytes.set([(i * 13 + 5) & 255, (i * 29 + 1) & 255, i + 40], 160);
        dump.name = `card-${i}`;
        change(dump, i);
        return dump;
    });

    it('makes a template and finds nothing odd in equal cards', () => {
        const { cards: studied, template } = studyGroup(cards(12), 'transit');
        expect(studied.every(({ findings }) => findings.length === 0)).toBe(true);
        expect(template.fields.map(({ start }) => start)).toEqual(expect.arrayContaining([64, 80, 143]));
        expect(findTemplate(cards(1)[0], [template])).toBe(template);
    });

    it('points at the odd ones', () => {
        const odd = cards(12, (dump, i) => {
            if (i === 3) dump.bytes[130] ^= 0x55; // Checksum no longer right
            if (i === 5) dump.bytes[7 * 16] ^= 1; // Another key A
            if (i === 7) dump.bytes[64] = 0x58; // Another text
        });
        odd[9].bytes.set(odd[2].bytes.subarray(16), 16); // A copy with its own UID
        const { cards: studied } = studyGroup(odd);
        const ids = (name) => studied.find(({ dump }) => dump.name === name).findings.map(({ id }) => id);
        expect(ids('card-3')).toContain('checksum');
        expect(ids('card-5')).toContain('keys');
        expect(ids('card-7')).toContain('fixed');
        expect(ids('card-9')).toEqual(['cloned']);
        expect(ids('card-1')).toEqual([]);
        expect(studied.slice(0, 2).map(({ findings }) => findings.length > 0)).toEqual([true, true]);
    });

    it('needs three cards', () => expect(studyGroup(cards(2))).toBeNull());
});

describe('library', () => {
    it('is made of valid templates with a source', () => {
        expect(LIBRARY.length).toBeGreaterThan(8);
        for (const { source, match, fields } of LIBRARY) {
            expect(source).toMatch(/^https?:\/\//);
            expect(match.length && fields.length).toBeTruthy();
        }
        expect(new Set(LIBRARY.map(({ name }) => name)).size).toBe(LIBRARY.length);
    });

    it('recognizes a tag from its signature and none of the examples', () => {
        for (const template of LIBRARY) {
            const card = template.name.startsWith('Nintendo') ? 135 : 45;
            const bytes = new Uint8Array(template.family === 'classic' ? 1024 : template.name.startsWith('Compass') ? 64 : card * 4);
            for (const { block, offset, hex } of template.match) bytes.set(hex.match(/../g).map((pair) => parseInt(pair, 16)), block * (template.family === 'classic' ? 16 : 4) + offset);
            const known = new Uint8Array(bytes.length).fill(1);
            const dump = template.family === 'classic' ? createClassic(bytes, known) : createUltralight(bytes, known);
            expect(findTemplate(dump, LIBRARY)).toBe(template);
            const { fields } = analyze({ ...dump, name: 'x' }, { template });
            expect(fields.filter(({ source }) => source === 'template').length).toBeGreaterThan(2);
        }
        for (const { id } of DEMOS) for (const dump of demo(id)) expect(findTemplate(dump, LIBRARY)).toBeNull();
    });
});

describe('scripts', () => {
    /** Runs the program of the worker the way a worker would, without one. */
    const run = (script, task, input) => {
        let answer;
        const context = { postMessage: (value) => { answer = value; }, fetch: () => 'network', Uint8Array, TextDecoder };
        context.self = context;
        runInNewContext(workerSource(script), context);
        context.onmessage({ data: { task, input } });
        return { ...answer, result: answer.result && JSON.parse(answer.result) };
    };
    const [, dump] = demo('transit');

    it('adds fields and checks', () => {
        const script = `plugin({
            name: 'Demo', match: (card) => card.text(64, 12) === 'DEMO TRANSIT',
            fields: (card) => [{ block: 8, offset: 0, length: 2, name: 'rides', type: 'u16le', text: card.u16le(128) + ' rides' }, { block: 99, length: 1, name: 'x', type: 'nope' }],
            checks: (card) => [{ title: 'Low credit', severity: 'medium', at: 80 }, {}],
        }) // no line break at the end`;
        const { about, result } = run(script, 'read', describeForPlugin(dump));
        expect(about).toMatchObject({ name: 'Demo', can: ['fields', 'checks'] });
        const { fields, checks, rejected } = cleanReading(dump, result, 'Demo');
        expect(rejected).toBe(2);
        expect(checks).toEqual([{ plugin: 'Demo', title: 'Low credit', text: '', severity: 'medium', at: 80 }]);
        const program = analyze(dump, { plugins: fields });
        expect(field(program, 'rides')).toMatchObject({ source: 'plugin', start: 128 });
        expect(codeText(decompile(dump, program))).toContain('18 rides');
    });

    it('opens files of other formats, and only as card memory', () => {
        const { result } = run(`plugin({ name: 'X', open: (file) => file.text.startsWith('XX') ? { family: 'ultralight', hex: file.text.slice(2) } : null })`, 'open', { name: 'a.xx', bytes: new Uint8Array(ascii(`XX${'00'.repeat(64)}`)) });
        expect(cleanOpened(result)).toMatchObject({ family: 'ultralight', card: { id: 'ul' } });
        expect(cleanOpened(null)).toBeNull();
        expect(() => cleanOpened({ bytes: [1, 'x'] })).toThrow('pluginResult');
        expect(() => cleanOpened({ family: 'classic', hex: '00' })).toThrow('unsupportedSize');
    });

    it('has examples that work on cards of every kind', () => {
        const find = (card) => {
            const { fields, rejected } = cleanReading(card, run(EXAMPLES.counter, 'read', describeForPlugin(card)).result, 'x');
            expect(rejected).toBe(0);
            return fields.map((entry) => readField(card, entry).text);
        };
        expect(find(dump)).toContain('DEMO TRANSIT');
        const tag = new Uint8Array(180);
        tag.set(ascii('http://example.com'), 23);
        tag.set(ascii('old'), 60);
        expect(find(createUltralight(tag, new Uint8Array(180).fill(1)))).toEqual(['http://example.com']);
        expect(run(EXAMPLES.transit, 'read', describeForPlugin(dump)).result).toMatchObject({ applies: true });
    });

    it('has no network and reports its errors', () => {
        expect(run(`plugin({ name: 'N', fields: () => { console.log(typeof fetch, typeof importScripts); return []; } })`, 'read', describeForPlugin(dump)).logs).toEqual(['undefined undefined']);
        expect(run(`plugin({ name: 'N', fields() { throw new Error('bad'); } })`, 'read', describeForPlugin(dump)).error).toBe('bad');
        expect(run('1', 'read', describeForPlugin(dump)).error).toContain('plugin');
    });
});
