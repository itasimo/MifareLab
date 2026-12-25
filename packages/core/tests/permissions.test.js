import { describe, expect, it } from 'vitest';
import { CARDS } from '../src/cards';
import { controlsOf } from '../src/controls';
import { createDump } from '../src/dump';
import { parseHex } from '../src/bytes';
import { permissionTable, rulesOf } from '../src/rules';
import { decodeConfig, decodeLocks } from '../src/ultralight';

/** A card as it leaves the factory. */
function blank(id) {
    const card = CARDS.find((entry) => entry.id === id);
    const bytes = new Uint8Array(card.units * card.unitSize);
    for (const [page, values] of Object.entries(card.blank ?? {})) bytes.set(values, page * 4);
    if (card.family === 'st25tb') bytes.fill(0xff);
    if (id === 'ntag203') bytes.set([0, 0], 160);
    return createDump(card.family, bytes, new Uint8Array(bytes.length).fill(1), {}, card);
}
const control = (dump, id) => controlsOf(dump).find((entry) => entry.id === id);
const lockOf = (dump, unit) => controlsOf(dump).find(({ group, range }) => group === 'lock' && unit >= range[0] && unit <= range[1]);
const writers = (dump, unit) => rulesOf(dump, unit).ops.write;

const pageCards = CARDS.filter(({ family }) => family === 'ultralight').map(({ id }) => id);

describe('lock bits', () => {
    it.each(pageCards)('lock and unlock every user page of %s', (id) => {
        const dump = blank(id);
        for (let page = 4; page <= dump.card.userEnd; page++) {
            const found = lockOf(dump, page);
            expect(found.value).toBe(false);
            const locked = found.set(true);
            expect(writers(locked, page)).toEqual([]);
            expect(decodeLocks(locked, page < 16 ? 2 : dump.card.locks.page).readOnly).toEqual([found.range]);
            expect(lockOf(locked, page).set(false).bytes).toEqual(dump.bytes);
        }
    });
    it.each(CARDS.filter(({ family }) => family === 'st25tb').map(({ id }) => id))('protect the blocks of %s', (id) => {
        const dump = blank(id);
        for (let block = 7; block <= 15; block++) {
            const locked = lockOf(dump, block).set(true);
            expect(writers(locked, block)).toEqual([]);
            expect(lockOf(locked, block).set(false).bytes).toEqual(dump.bytes);
        }
        expect(permissionTable(dump).map(({ limit }) => limit)).toContain('stCounter');
    });
    it('are marked when they can no longer change', () => {
        const dump = blank('ntag213');
        const frozen = controlsOf(dump).find(({ group }) => group === 'freeze').set(true);
        expect(lockOf(frozen, 3).frozen).toBe(true);
        expect(lockOf(frozen, 20).frozen).toBe(false);
    });
});

describe('login', () => {
    it.each(pageCards.filter((id) => CARDS.find((card) => card.id === id).config))('starts from any page of %s', (id) => {
        const dump = blank(id);
        expect(control(dump, 'authFrom').value).toBe('off');
        const writing = control(dump, 'authFrom').set(10);
        const reading = control(writing, 'authRead').set(true);
        const only = control(reading, 'authRead').set(false);
        expect([rulesOf(only, 9).ops, rulesOf(only, 10).ops]).toEqual([{ read: ['any'], write: ['any'] }, { read: ['any'], write: ['password'] }]);
        expect(rulesOf(reading, 10).ops).toEqual({ read: ['password'], write: ['password'] });
        expect(control(control(only, 'authFrom').set('off'), 'authFrom').value).toBe('off');
    });
    it('has a limit and a lock where the chip does', () => {
        for (const [id, count] of [['ntag213', 5], ['ulaes', 700]]) {
            const dump = control(control(blank(id), 'authLimit').set(count), 'configLock').set(true);
            expect(control(dump, 'authLimit').value).toBe(count);
            const [first] = dump.card.areas[0];
            expect(decodeConfig(dump, first + 1)).toEqual(expect.arrayContaining([['configLocked'], ['authLimit', { count }]]));
        }
        expect(control(blank('ulc'), 'authLimit')).toBeUndefined();
    });
    it('does not make up what was not read', () => {
        const dump = blank('ntag213');
        dump.known.fill(0, 164);
        expect(control(dump, 'authFrom').value).toBeNull();
    });
});

it('sums up a Classic, joining equal sectors', () => {
    const dump = blank('1k');
    for (let sector = 0; sector < 16; sector++) dump.bytes.set(parseHex(sector === 5 ? 'FFFFFFFFFFFF18778E69FFFFFFFFFFFF' : 'FFFFFFFFFFFFFF078069FFFFFFFFFFFF').bytes, sector * 64 + 48);
    const table = permissionTable(dump);
    expect([...new Set(table.map(({ sectors }) => sectors.join('-')))]).toEqual(['0-0', '1-4', '5-5', '6-15']);
    expect(table[0]).toMatchObject({ first: 0, last: 0, ops: { write: [] } });
    expect(table.find(({ sectors }) => sectors[0] === 1)).toMatchObject({ first: 0, last: 2, trailer: false });
});
