import { describe, expect, it } from 'vitest';
import { CARDS } from '../src/cards';
import { describeField } from '../src/details';
import { createDump, getFields, unitCount } from '../src/dump';
import { madCrc } from '../src/mad';
import { explainPart, locateParts } from '../src/parts';
import { findTexts, textAt } from '../src/text';

const ascii = (text) => [...text].map((char) => char.charCodeAt(0));
const UID = [0xde, 0xc0, 0xde, 0x01];

function classic(parts) {
    const card = CARDS.find(({ id }) => id === '1k');
    const bytes = new Uint8Array(1024);
    bytes.set([...UID, 0xc1, 8, 4, 0]);
    for (const [at, values] of parts) bytes.set(values, at);
    return createDump('classic', bytes, new Uint8Array(1024).fill(1), {}, card);
}

describe('parts of a Classic', () => {
    // Sector 1 holds the card holder, 2 NDEF data and 3 an application for urban traffic; the publisher is sector 1.
    const directory = [0x01, 0x04, 0x00, 0x03, 0xe1, 0x10, 0x18, ...Array(24).fill(0)];
    const dump = classic([
        [16, [madCrc(directory), ...directory]], [57, [0xc1]],
        [64, [0x06, ...ascii('Rossi'), 0, 0x45, ...ascii('Anna'), 0, 0x82, ...ascii('f'), 0]],
        [768, UID], [780, UID.toReversed()],
    ]);
    const parts = locateParts(dump);
    const explain = (at) => explainPart(dump, textAt(parts, at), at);

    it('explain the directory', () => {
        expect(explain(16).key).toBe('part.crcOk');
        expect(explain(17)).toEqual({ key: 'mad.publisher', vars: { sector: 1 } });
        expect(explain(18)).toMatchObject({ key: 'part.entry', vars: { sector: 1 }, names: { name: 'mad.status.cardHolder' } });
        expect(explain(21)).toMatchObject({ key: 'part.entryNdef', vars: { sector: 2, aid: 'E103' } });
        expect(explain(22)).toMatchObject({ vars: { sector: 3, aid: '1810' }, names: { name: 'mad.cluster.c18' } });
        expect(explain(47)).toMatchObject({ vars: { sector: 15 }, names: { name: 'mad.status.free' } });
    });
    it('separate the card holder from the bytes with kind and length', () => {
        expect(findTexts(dump).map(({ text }) => text)).toEqual(['Rossi', 'Anna', 'f']);
        expect(explain(71)).toMatchObject({ key: 'part.holderHeader', vars: { count: 5 }, names: { name: 'mad.holder.givenName' } });
    });
    it('find copies of the UID', () => {
        expect([explain(768).key, explain(783).key]).toEqual(['part.uidCopy', 'part.uidReversed']);
        expect(textAt(parts, 772)).toBeNull();
    });
});

it.each(CARDS.map((card) => [card.id, card]))('no byte with a fixed meaning is left without an explanation on %s', (_id, card) => {
    // A value that no data sheet mentions, in every byte.
    const bytes = new Uint8Array(card.units * card.unitSize).fill(0x5a);
    const dump = createDump(card.family, bytes, new Uint8Array(bytes.length).fill(1), {}, card);
    const silent = new Set();
    for (let unit = 0; unit < unitCount(dump); unit++) for (const { kind } of getFields(dump, unit)) if (kind !== 'data' && !describeField(dump, unit, kind).length) silent.add(kind);
    // A secret key has nothing to say; its field has a name and a table of permissions.
    expect([...silent].filter((kind) => kind !== 'keyA' && kind !== 'keyB')).toEqual([]);
});
