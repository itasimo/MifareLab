import { hexRange } from '../../../src/bytes';
import { setBytes } from '../../../src/edit';
import { ultralightBccValid } from '../../../src/dump';
import { audit, describe } from './describe';
import { COUNTERS, SYSTEM_BLOCK, chipCode, protectedBlocks, systemUnit } from './memory';
import { command, operationsOf } from './simulate';

/** Proxmark3 puts the UID, most significant byte first, in the name of the file: the memory does not have it. */
const UID_IN_NAME = /(?:^|[^0-9a-f])(D002[0-9A-F]{12})(?![0-9A-F])/i;

/** Many other memories have 64 or 256 bytes. Without block 255 or a UID, a counter near its factory value has to tell. */
const hasCounters = (bytes) => bytes[23] === 0xff || bytes[27] === 0xff;

/**
 * ST SRI, SRIX, SRT and ST25TB: ISO 14443 type B memories with blocks of 32 bits. Blocks 5 and 6 only count down, and
 * block 255 holds the lock bits; `units` counts it too, since files keep it after the last block of the memory.
 */
export default {
    id: 'st25tb',
    // Before the Ultralight family, which takes any file of 64 bytes.
    order: 15,
    unit: 'block',
    topic: 'srix',
    settingsTopic: 'stLock',
    accessTopic: 'stLock',
    dataTopic: 'stBlock',
    familyLesson: 'srix',
    unitSize: 4,
    userStart: 7,
    minUnits: 16,
    proxmark: '14b v2',
    /** Codes in the UID that stand for this chip. */
    codes: [],
    /** How many lock bits block 255 has: 8 for blocks 7-15, or 16 for blocks 0-15. */
    lockBits: 8,
    /** Whether blocks 0-4 lose bits at each write, until counter 6 allows to refill them. */
    reloads: true,
    /** Whether the card has to be selected again before new lock bits count. */
    selectsLocks: true,

    /** Number of a block for people: block 255 comes right after the last one in files. */
    numberOf: (dump, unit) => (unit === systemUnit(dump) ? SYSTEM_BLOCK : unit),

    memoryUnits: ({ userEnd }) => userEnd + 1,

    /** The code in the UID wins; without a UID only the size is left, and the first card of that size stands for all. */
    findCard(cards, { bytes, meta }) {
        const units = bytes.length / 4;
        const fitting = cards.filter((card) => card.units === units || card.units - 1 === units);
        const code = chipCode(meta.uid);
        return fitting.find(({ codes }) => codes.includes(code)) ?? fitting[0];
    },
    open(bytes, known, cards, name = '') {
        const text = UID_IN_NAME.exec(name)?.[1];
        const meta = text ? { uid: Uint8Array.from(text.match(/../g), (pair) => parseInt(pair, 16)) } : {};
        const card = this.findCard(cards, { bytes, meta });
        if (!card || (!text && (ultralightBccValid(bytes) || ([64, 256].includes(bytes.length) && !hasCounters(bytes))))) return null;
        return { bytes, known, meta, card };
    },
    unknownCard: () => null,
    /** Formats that keep only the memory need the UID in the name of the file. */
    fileStem: ({ meta: { uid } }, format) => (uid && format !== 'flipper' ? `hf-14b-${hexRange({ bytes: uid, known: uid.map(() => 1) }, 0, uid.length, '')}-dump` : null),

    fieldsOf(dump, unit) {
        const { card } = dump;
        if (unit === systemUnit(dump)) return card.lockBits === 16 ? [['chipId', 1], ['reserved', 1], ['stLock', 2]] : [['chipId', 1], ['reserved', 2], ['stLock', 1]];
        if (COUNTERS.includes(unit)) return [['stCounter', 4]];
        return [[card.reloads && unit < 5 ? 'stOtp' : 'data', 4]];
    },
    mainField: (unit, dump) => (unit === systemUnit(dump) ? 'stLock' : null),
    describe,
    settingsUnits(dump) {
        const system = systemUnit(dump);
        return [...(dump.card.reloads ? [0, 1, 2, 3, 4] : []), ...COUNTERS, ...(system === null ? [] : [system])];
    },
    chunksOf(dump) {
        const { userStart, userEnd } = dump.card;
        const chunks = [];
        // Groups of four blocks from a multiple of four, as applications use them: block 7 stays alone.
        for (let unit = userStart; unit <= userEnd && unit * 4 < dump.bytes.length;) {
            const next = Math.min((unit & ~3) + 4, userEnd + 1, dump.bytes.length / 4);
            chunks.push({ start: unit * 4, end: next * 4, unit });
            unit = next;
        }
        // Blocks 0-4 are plain memory on the chips without OTP.
        return dump.card.reloads ? chunks : [{ start: 0, end: 16, unit: 0 }, { start: 16, end: 20, unit: 4 }, ...chunks];
    },
    /** OTP bits and counters change with use, so they are worth comparing too. */
    isUserByte: ({ card }, at) => at < (card.userEnd + 1) * 4,
    windowsOf: (dump) => dump.card.base.windowsOf(dump, 0),

    rulesOf(dump, unit) {
        const { card } = dump;
        if (unit > card.userEnd || COUNTERS.includes(unit) || (card.reloads && unit < 5)) return null;
        if (unit > 15) return { state: 'ok', ops: { read: ['any'], write: ['any'] } };
        const blocks = protectedBlocks(dump);
        return blocks ? { state: 'ok', ops: { read: ['any'], write: blocks.includes(unit) ? [] : ['any'] } } : { state: 'unread' };
    },
    limitOf: ({ card }, unit) => (COUNTERS.includes(unit) ? 'stCounter' : card.reloads && unit < 5 ? 'stOtp' : null),
    /** Lock bits of block 255. A bit at 0 protects its block; with 8 of them the first stands for blocks 7 and 8. */
    controlsOf(dump) {
        const { bytes, known, card } = dump;
        const system = systemUnit(dump);
        if (system === null) return [];
        const bits = card.lockBits === 16 ? Array.from({ length: 16 }, (_, block) => [2 + (block >> 3), block & 7, block, block]) : Array.from({ length: 8 }, (_, bit) => [3, bit, bit ? 8 + bit : 7, 8 + bit]);
        return bits.map(([byte, bit, first, last]) => {
            const at = system * 4 + byte;
            return { id: `lock-${first}`, group: 'lock', kind: 'toggle', range: [first, last], at, value: known[at] ? !((bytes[at] >> bit) & 1) : null, set: (on) => setBytes(dump, at, [on ? bytes[at] & ~(1 << bit) : bytes[at] | (1 << bit)], false) };
        });
    },
    audit,
    operationsOf,
    command,
};
