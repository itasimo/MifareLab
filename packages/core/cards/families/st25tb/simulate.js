import { hexRange, toHex } from '../../../src/bytes';
import { hexByte, refuse, writeMemory } from '../../../src/simulate';
import { isRead, protectedBlocks, readWord, reloadsOf, systemUnit } from './memory';

const SILENCE = '–';
const wordOf = (data) => data.reduce((sum, byte, i) => sum + byte * 256 ** i, 0);

/** Read_block and Write_block. The card never answers a write: the reader has to read the block again to know. */
export function command({ dump, reload }, { op, unit, data }) {
    const { card, bytes } = dump;
    const at = unit * 4;
    const block = card.numberOf(dump, unit);
    const isWrite = op === 'write';
    const sent = [isWrite ? '09' : '08', hexByte(block), ...(isWrite ? data.map(toHex) : [])].join(' ');
    const silent = (id, vars) => ({ ...refuse(sent, id, vars), answer: SILENCE });
    if (at + 4 > bytes.length) return silent('stNoBlock', { unit: block });
    if (!isWrite) return { ok: true, sent, answer: hexRange(dump, at, at + 4), id: 'stRead', vars: { unit: block } };

    const isSystem = unit === systemUnit(dump);
    const blocks = protectedBlocks(dump);
    if (blocks?.includes(unit)) return silent('stProtected', { unit: block });
    const notes = [{ id: 'stSilent' }, ...(blocks || isSystem ? [] : [{ id: 'stLocksUnknown' }])];
    const done = (values, id, vars, more = [], change = {}) => ({
        ok: true, sent, answer: SILENCE, id, vars: { unit: block, ...vars }, notes: [...more, ...notes], dump: writeMemory(dump, values.map((byte, i) => [at + i, byte])), ...change,
    });
    /** Bits only go from 1 to 0. A byte that was not read could hold anything, so it counts as all ones. */
    const cleared = data.map((byte, i) => (dump.known[at + i] ? bytes[at + i] : 0xff) & byte);

    if (isSystem) return done(cleared, 'stSystemWritten', {}, card.selectsLocks ? [{ id: 'stSelect' }] : []);
    if (unit === 5 || unit === 6) {
        const value = wordOf(data);
        if (isRead(dump, unit) && value >= readWord(dump, unit)) return silent('stNotLower', { unit: block, value: readWord(dump, unit) });
        const opens = card.reloads && unit === 6 && isRead(dump, unit) && reloadsOf(value) !== reloadsOf(readWord(dump, unit));
        return done(data, 'stCounted', { value }, opens ? [{ id: 'stReloadOpen' }] : [], opens ? { reload: true } : {});
    }
    if (card.reloads && unit < 5) return reload ? done(data, 'stReloaded') : done(cleared, 'stOtpWritten');
    return done(data, 'stWritten');
}
export const operationsOf = () => ['read', 'write'];
