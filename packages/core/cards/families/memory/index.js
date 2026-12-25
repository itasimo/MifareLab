import { hexRange, isKnown, toHex } from '../../../src/bytes';
import { refuse, writeMemory } from '../../../src/simulate';

/**
 * The plainest family: numbered pages without rules of their own. A card of this family only needs data (see
 * `packages/core/cards/README.md`). It is also what the other families start from, so it lists all that a family can define;
 * a card file can replace any of it too.
 */
export default {
    id: 'memory',

    /* Texts and guide */
    /** 'block' or 'page': how a unit is called. */
    unit: 'page',
    /** Guide topic about the card, about its settings and about its user data. */
    topic: 'cards',
    settingsTopic: null,
    /** Guide topic about who may read and write. */
    accessTopic: null,
    dataTopic: 'userPage',
    /** Lessons about the family and about the card itself. */
    familyLesson: null,
    lesson: null,

    /* Memory */
    unitSize: 4,
    /** First unit with user data; `userEnd` is the last one. */
    userStart: 0,
    /** What follows the user data, as [first unit, last unit, field kind]. */
    areas: [],
    /** Units with several fields: {unit: [[field kind, bytes], …]}. */
    layout: {},
    /** Number of a unit for people, when it is not its place in the file. */
    numberOf: (_dump, unit) => unit,
    /** Units of memory, without what files add to them. */
    memoryUnits: ({ units }) => units,
    /** Bytes of the UID, as [start, end] ranges. */
    uidAt: [],
    /** Whether the memory has sectors with a trailer: key A, access bits and key B, as on a MIFARE Classic. */
    keyed: false,
    /** Fewer units than these are not a card. */
    minUnits: 1,
    /** Whether a file must have exactly `units` units. */
    fixedSize: false,

    /* Recognition */
    /** The card of a memory that no card recognized by itself. */
    findCard: (cards, { bytes }) => cards.find((card) => card.units * card.unitSize === bytes.length),
    /** Makes sense of a file with nothing but memory, or returns null when it is not of this family. `name` is that of the file. */
    open(bytes, known, cards) {
        const card = this.findCard(cards, { bytes, known, meta: {} });
        return card ? { bytes, known, meta: {}, card } : null;
    },
    /** Name for a saved file, without extension, when the format would lose something that only the name can keep. */
    fileStem: () => null,
    /** Stands in for a card that is not listed. */
    unknownCard: (units, name) => ({ id: `memory-${units}`, name: name ?? `Memory (${units})`, units }),

    /* Reading */
    readUid({ card, bytes, known }) {
        if (!card.uidAt.length || !card.uidAt.every(([start, end]) => isKnown(known, start, end))) return null;
        return Uint8Array.from(card.uidAt.flatMap(([start, end]) => [...bytes.subarray(start, end)]));
    },
    /** What the card answers over the air, and whether the check bytes of its UID are right (null without any). */
    identify: ({ meta }) => ({ atqa: meta.atqa ?? null, sak: meta.sak ?? null, bccValid: null }),
    /** Byte where a wrong check byte is shown. */
    bccAt: null,
    sectionsOf: ({ bytes, card }) => [{ sector: null, first: 0, count: bytes.length / card.unitSize }],
    /** Fields of a unit as [kind, bytes]. */
    fieldsOf({ card }, unit) {
        const kind = card.areas.find(([first, last]) => unit >= first && unit <= last)?.[2];
        return [[kind ?? (unit >= card.userStart && unit <= card.userEnd ? 'data' : 'reserved'), card.unitSize]];
    },
    /** Field that says what a whole unit is, when it is not the first one. It gets the unit and the dump. */
    mainField: () => null,
    /** Guide topic of a unit, when its main field does not tell. */
    topicOf: () => null,
    /** What a standard says about the place of a unit. */
    placeOf: () => null,
    /** Lines that explain a field: texts under `detail`. */
    describe: () => [],
    /** Name of a field under `field`. */
    labelOf: (_dump, kind) => kind,
    valueOf: () => null,
    /** Units shown among the settings of the card. */
    settingsUnits: ({ card }) => [...new Set([0, ...Object.keys(card.layout).map(Number), ...card.areas.flatMap(([first, last]) => Array.from({ length: last - first + 1 }, (_, i) => first + i))])],

    /* Analysis */
    /** Pieces of user data to analyze, of 16 bytes or of a unit when it is larger. */
    chunksOf({ card, bytes }) {
        const step = Math.max(16, card.unitSize);
        const end = Math.min((card.userEnd + 1) * card.unitSize, bytes.length);
        const start = card.userStart * card.unitSize;
        return Array.from({ length: Math.max(0, Math.ceil((end - start) / step)) }, (_, i) => ({ start: start + i * step, end: Math.min(start + (i + 1) * step, end), unit: (start + i * step) / card.unitSize }));
    },
    /** Where to look for what changes between dumps. `from` leaves out the first bytes of a piece. */
    windowsOf({ card, bytes }, first = card.userStart * card.unitSize) {
        return Array.from({ length: Math.ceil(bytes.length / 16) }, (_, i) => ({ unit: i, start: i * 16, end: Math.min(i * 16 + 16, bytes.length), from: Math.max(i * 16, first) }));
    },
    /** Whether a byte is the card's own data and not its UID or its rules. */
    isUserByte: ({ card }, at) => at >= card.userStart * card.unitSize && at < (card.userEnd + 1) * card.unitSize,

    /* Rules, checks and changes */
    rulesOf: () => null,
    /** Rule of a unit that has none of the others: a text under `access.limit`. */
    limitOf: () => null,
    /** What the permissions page can change, see `controls.js`. */
    controlsOf: () => [],
    actorsOf: () => ['any'],
    /** Problems in how the card is set up. */
    audit: () => [],
    /** Updates what depends on a byte that changed. */
    edit: () => {},

    /* Simulator */
    operationsOf: () => ['read', 'write'],
    command({ dump }, { op, unit, data }) {
        const size = dump.card.unitSize;
        const at = unit * size;
        const sent = `${op.toUpperCase()} ${toHex(unit & 255)}`;
        if (at + size > dump.bytes.length) return refuse(sent, 'noPage', { unit });
        if (op === 'read') return { ok: true, sent, answer: hexRange(dump, at, at + size), id: 'pageRead', vars: { unit } };
        return { ok: true, sent: `${sent} ${data.map(toHex).join(' ')}`, id: 'pageWritten', vars: { unit }, dump: writeMemory(dump, data.map((byte, i) => [at + i, byte])) };
    },

    /* NDEF */
    /** Set by the cards that can be created as NFC tags. */
    ndef: null,
    ndefArea: () => null,
    ndefRoom: () => null,
    tagRoom: () => 0,
    createTag: null,
};
