/** Checks against the ST data sheets of SRIX4K, SRIX512, SRI512, SRI2K, ST25TB04K, ST25TB02K, ST25TB512-AC and ST25TB512-AT. */
import { describe, expect, it } from 'vitest';
import { audit } from '../src/audit';
import { parseHex, toHex } from '../src/bytes';
import { cardById } from '../src/cards';
import { decompile, codeText } from '../src/decompile';
import { describeField } from '../src/details';
import { createDump, getFields, getUid, unitByNumber, unitNumber } from '../src/dump';
import { parseDump, serializeDump } from '../src/formats';
import { rulesOf } from '../src/rules';
import { runCommand, startCard } from '../src/simulate';
import { analyze } from '../src/structure';

const hex = (bytes) => Array.from(bytes, toHex).join('');
const encode = (text) => new TextEncoder().encode(text);
const UIDS = { srix4k: 'D0020C0000000001', srix512: 'D002100000000001', sri512: 'D002180000000001', sri4k: 'D0021C0000000001', srt512: 'D002300000000001', sri2k: 'D0023C0000000001' };

/** A chip with its factory counters. Blocks are written as the data sheets do, most significant byte first. */
function chip(id, blocks = {}) {
    const card = cardById(id);
    const bytes = new Uint8Array(card.units * 4).fill(0xff);
    for (const [block, word] of Object.entries({ 5: 'FFFFFFFE', ...blocks })) bytes.set(parseHex(word).bytes.toReversed(), (block === '255' ? card.units - 1 : block) * 4);
    return createDump('st25tb', bytes, new Uint8Array(bytes.length).fill(1), { uid: parseHex(UIDS[id]).bytes });
}
const word = ({ bytes }, unit) => hex(bytes.slice(unit * 4, unit * 4 + 4).reverse());
const write = (state, block, value) => runCommand(state, { op: 'write', unit: unitByNumber(state.dump, block), data: [...parseHex(value).bytes.reverse()] });
const system = (dump) => describeField(dump, unitByNumber(dump, 255), 'stLock');
const isLocked = (dump, block) => rulesOf(dump, block)?.ops.write.length === 0;

describe('memory maps', () => {
    it.each([
        ['srix4k', 'D0020C'], ['srix512', 'D00210'], ['sri512', 'D00218'], ['sri2k', 'D0023C'],
        // The product codes of the ST25TB chips are 8 bits long and start with the 6 bits of the chip they replace.
        ['sri512', 'D0021B'], ['srt512', 'D00233'], ['sri2k', 'D0023F'], ['sri4k', 'D0021F'],
    ])('%s is told by its UID %s', (id, start) => {
        const { units } = cardById(id);
        const dump = createDump('st25tb', new Uint8Array(units * 4), new Uint8Array(units * 4), { uid: parseHex(`${start}0000000001`).bytes });
        expect(dump.card.id).toBe(id);
    });

    it('has OTP blocks, two counters, data and block 255', () => {
        const kinds = (dump, block) => getFields(dump, unitByNumber(dump, block)).map(({ kind }) => kind);
        const big = chip('srix4k');
        expect([0, 4, 5, 6, 7, 127].map((block) => kinds(big, block)[0])).toEqual(['stOtp', 'stOtp', 'stCounter', 'stCounter', 'data', 'data']);
        expect(kinds(big, 255)).toEqual(['chipId', 'reserved', 'stLock']);
        expect([unitNumber(big, 127), unitNumber(big, 128)]).toEqual([127, 255]);
        expect(kinds(chip('srt512'), 0)).toEqual(['data']);
        expect(getFields(chip('sri512'), 16).map(({ kind, start, end }) => [kind, end - start])).toEqual([['chipId', 1], ['reserved', 1], ['stLock', 2]]);
    });

    it('SRIX4K, SRIX512, SRI2K, ST25TB04K: b24 locks blocks 7 and 8, b25-b31 blocks 9-15', () => {
        for (const id of ['srix4k', 'srix512', 'sri2k', 'sri4k']) {
            expect(system(chip(id))).toEqual([['stLockedNone']]);
            expect(system(chip(id, { 255: 'FEFFFFFF' }))).toEqual([['stLocked', { blocks: '7–8' }]]);
            for (let bit = 25; bit < 32; bit++) {
                const dump = chip(id, { 255: (0xffffffff - 2 ** bit).toString(16) });
                expect(system(dump)).toEqual([['stLocked', { blocks: `${bit - 16}` }]]);
                expect([isLocked(dump, bit - 16), isLocked(dump, bit === 25 ? 10 : 9)]).toEqual([true, false]);
            }
        }
        expect(isLocked(chip('srix4k', { 255: '00FFFFFF' }), 16)).toBe(false);
    });

    it('SRI512, ST25TB512-AC and -AT: b16-b31 lock blocks 0-15', () => {
        for (const id of ['sri512', 'srt512']) for (let bit = 16; bit < 32; bit++) {
            expect(system(chip(id, { 255: (0xffffffff - 2 ** bit).toString(16) }))).toEqual([['stLocked', { blocks: `${bit - 16}` }]]);
        }
    });
});

describe('writing', () => {
    it('OTP: figure "Write_block update in standard mode"', () => {
        // The bits printed are b31, b12-b0; the others are 1.
        const state = startCard(chip('sri512', { 1: 'FFFFFAFB' }));
        const next = write(state, 1, 'FFFFF2CF');
        expect(word(next.state.dump, 1)).toBe('FFFFF2CB');
        expect([next.ok, next.answer, next.sent]).toEqual([true, '–', '09 01 CF F2 FF FF']);
    });

    it('OTP: a change in b31-b21 of counter 6 lets a write bring bits back', () => {
        let { state } = write(startCard(chip('srix4k', { 0: '00000000' })), 0, 'FFFFFFFF');
        expect(word(state.dump, 0)).toBe('00000000');
        ({ state } = write(state, 6, 'FFFFFFFE')); // Only the low bits: no reload
        ({ state } = write(state, 0, 'FFFFFFFF'));
        expect(word(state.dump, 0)).toBe('00000000');
        ({ state } = write(state, 6, 'FFDFFFFF'));
        ({ state } = write(state, 0, 'FFFFFFFF'));
        expect(word(state.dump, 0)).toBe('FFFFFFFF');
        expect(describeField(chip('srix4k'), 6, 'stCounter')).toContainEqual(['stReloads', { count: 2047 }]);
    });

    it('counters only accept a lower value', () => {
        const state = startCard(chip('srix4k', { 5: '00000025' }));
        for (const value of ['00000025', '00000026', 'FFFFFFFF']) {
            const refused = write(state, 5, value);
            expect([refused.ok, refused.answer, refused.reason.id, word(refused.state.dump, 5)]).toEqual([false, '–', 'stNotLower', '00000025']);
        }
        expect(word(write(state, 5, '00000024').state.dump, 5)).toBe('00000024');
        expect(describeField(chip('srix4k', { 5: '00000025' }), 5, 'stCounter')).toEqual([['stCounter', { value: 37 }]]);
        expect(describeField(chip('srix4k', { 5: '00000000' }), 5, 'stCounter')).toEqual([['stCounterEmpty']]);
    });

    it('lock bits cannot be set back, and protect their block', () => {
        let { state } = write(startCard(chip('sri512')), 255, 'FF7FFFFF');
        ({ state } = write(state, 255, 'FFFFFFFF'));
        expect(word(state.dump, 16)).toBe('FF7FFFFF');
        expect(write(state, 7, '00000000').reason.id).toBe('stProtected');
        expect(write(state, 8, '00000000').ok).toBe(true);
        // Counters can be locked too on these chips.
        expect(write(startCard(chip('sri512', { 255: 'FFDFFFFF' })), 5, '00000001').reason.id).toBe('stProtected');
    });

    it('ST25TB512-AT: blocks 0-4 are plain memory', () => {
        const { state } = write(startCard(chip('srt512', { 0: '00000000' })), 0, '12345678');
        expect(word(state.dump, 0)).toBe('12345678');
        expect(describeField(state.dump, 6, 'stCounter')).toHaveLength(1);
    });
});

describe('files', () => {
    const same = (a, b) => expect([b.card.id, hex(getUid(b)), hex(b.bytes)]).toEqual([a.card.id, hex(getUid(a)), hex(a.bytes)]);

    it('Proxmark3 binary: the UID is in the file name', () => {
        const dump = chip('sri4k', { 9: '12345678' });
        const name = dump.card.fileStem(dump, 'bin');
        expect(name).toBe(`hf-14b-${UIDS.sri4k}-dump`);
        same(dump, parseDump(`${name}.bin`, serializeDump(dump, 'bin')));
        same(dump, parseDump(`${name}-001.eml`, serializeDump(dump, 'eml')));
        expect(serializeDump(dump, 'bin')).toHaveLength(516);
    });

    it('Proxmark3 JSON "14b v2": block 255 comes after the last one', () => {
        const dump = chip('sri512', { 7: '12345678', 255: 'FF7FFFFF' });
        const json = JSON.parse(new TextDecoder().decode(serializeDump(dump, 'pm3json')));
        expect([json.FileType, json.blocks[7], json.blocks[16], Object.keys(json.blocks).length]).toEqual(['14b v2', '78563412', 'FFFF7FFF', 17]);
        same(dump, parseDump('x.json', serializeDump(dump, 'pm3json')));
        delete json.Card;
        same(dump, parseDump(`hf-14b-${UIDS.sri512}-dump.json`, encode(JSON.stringify(json))));
    });

    it('Flipper Zero', () => {
        for (const id of Object.keys(UIDS)) {
            const dump = chip(id, { 8: '12345678' });
            const file = serializeDump(dump, 'flipper');
            same(dump, parseDump('x.nfc', file));
            expect(new TextDecoder().decode(file)).toContain(`\nST25TB Type: ${dump.card.flipper}\nBlock 0: FF FF FF FF\n`);
        }
        const partial = createDump('st25tb', new Uint8Array(64), new Uint8Array(64).fill(1), { uid: parseHex(UIDS.sri512).bytes });
        expect(() => serializeDump(partial, 'flipper')).toThrow();
    });

    it('does not take files that belong to others', () => {
        const ultralight = new Uint8Array(64);
        expect(parseDump('a.bin', ultralight).family).toBe('ultralight');
        ultralight.set(parseHex('0485929B8AA06181CA48').bytes);
        ultralight.fill(0xff, 20, 28);
        expect(parseDump('a.bin', ultralight).family).toBe('ultralight');
        const st = chip('sri512').bytes;
        expect(parseDump('a.bin', st.slice(0, 64)).card.id).toBe('sri512');
        expect(parseDump('a.bin', chip('srix4k').bytes.slice(0, 512)).card.id).toBe('srix4k');
        expect(() => parseDump('a.bin', new Uint8Array(256))).toThrow();
    });
});

it('audits and decompiles', () => {
    const ids = (dump) => audit(dump).map(({ id }) => id);
    expect(ids(chip('srix4k', { 7: '12345678', 5: '00000000' }))).toEqual(['stNoLocks', 'stCounterEmpty', 'stReload', 'uidCopy']);
    expect(ids(parseDump('a.bin', chip('srix4k').bytes.slice(0, 512)))).toEqual(['stReload', 'stNoSystem', 'stNoUid']);
    const dump = chip('srix4k', { 5: '00000025', 255: 'FEFFFFFF' });
    const code = codeText(decompile(dump, analyze(dump)));
    expect(code).toContain('uint32_t counter_5 = 37;');
    expect(code).toContain('lock_255 = 0xFE');
});
