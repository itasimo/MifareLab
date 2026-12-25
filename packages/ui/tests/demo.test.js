import { describe, expect, it } from 'vitest';
import { cardById } from '@mifarelab/core/cards';
import { describeField } from '@mifarelab/core/details';
import { getAccess, getSections, getSummary } from '@mifarelab/core/dump';
import { findChanges } from '@mifarelab/core/finder';
import { FORMATS, parseDump } from '@mifarelab/core/formats';
import { decodeCardHolder, decodeMad } from '@mifarelab/core/mad';
import { decodeNdef } from '@mifarelab/core/ndef';
import { decodeLocks } from '@mifarelab/core/ultralight';
import { DEMOS, demoFiles } from '../src/demo';
import { typeOfUnit } from '../src/guide';
import { createTranslator } from '../src/lang';

const open = (id) => demoFiles(DEMOS.find((demo) => demo.id === id)).map(({ name, bytes }) => parseDump(name, bytes));

it('covers every file format, with cards that exist', () => {
    expect(new Set(DEMOS.map(({ format }) => format))).toEqual(new Set(FORMATS.map(({ id }) => id)));
    // A new card does not need an example, so this only checks the ones there are.
    for (const { card } of DEMOS) expect(cardById(card), card).toBeDefined();
    expect(new Set(DEMOS.map(({ card }) => card)).size).toBeGreaterThanOrEqual(14);
});

describe.each(DEMOS.map((demo) => [demo.id, demo]))('%s', (id, demo) => {
    it('opens as a sound file of its format and card', () => {
        const t = createTranslator('en');
        expect(t(`demo.${id}.title`)).not.toContain('demo.');
        expect(t(`demo.${id}.text`)).not.toContain('demo.');
        for (const dump of open(id)) {
            expect([dump.format, dump.card.id]).toEqual([demo.format, demo.card]);
            expect(FORMATS.find((format) => format.id === demo.format).extensions).toContain(dump.name.split('.').at(-1));
            expect(getSummary(dump).bccValid).not.toBe(false);
            expect(getSummary(dump).uid.length).toBe(dump.family === 'st25tb' ? 8 : dump.family === 'classic' && id !== 'city' ? 4 : 7);
            if (dump.family === 'classic') for (const { sector } of getSections(dump)) expect(getAccess(dump, sector)?.valid ?? true).toBe(true);
            expect(decodeMad(dump)?.crcValid.every(Boolean) ?? true).toBe(true);
            expect(decodeNdef(dump)?.problem ?? null).toBe(null);
        }
    });
});

it('shows what the descriptions promise', () => {
    const changes = findChanges(open('transit'));
    expect(changes.filter(({ type }) => type === 'value').map(({ values }) => values)).toEqual([[1250, 1100], [1250, 1100]]);
    expect(changes.find(({ type }) => type === 'checksum')).toMatchObject({ start: 143, name: 'CRC-8 MAD' });
    expect(changes.find(({ type }) => type === 'date').values).toEqual(['2026-12-01 08:15', '2026-12-03 17:40']);
    expect(changes.find(({ type }) => type === 'counter').values).toEqual([17, 18]);

    const kinds = (id) => decodeNdef(open(id)[0]).records.map(({ kind }) => kind);
    expect(kinds('poster')).toEqual(['poster']);
    expect(kinds('link')).toEqual(['uri', 'text']);
    expect(kinds('contact')).toEqual(['mime', 'text', 'text', 'text']);
    expect(decodeNdef(open('phone')[0]).records[0].text).toBe('tel:+390000000000');
    expect(decodeNdef(open('wifi')[0]).records[0].networks).toEqual([{ ssid: 'Demo-WiFi', key: 'demo-password', authentication: 'WPA2-Personal', encryption: 'AES' }]);
    const [city] = open('city');
    expect(decodeCardHolder(city, decodeMad(city)).map(({ text }) => text)).toEqual(['Rossi', 'Maria', 'f']);
    expect(getSummary(open('badge')[0]).unknownBytes).toBe(70);
    expect(open('rides')[0].meta.counters.map(({ value }) => value)).toEqual([12, 3, 0]);
    expect(decodeLocks(open('ticket')[0], 2)).toEqual({ readOnly: [[4, 4]], frozen: [[4, 9]] });
    expect(decodeLocks(open('event')[0], 36).readOnly).toEqual([[16, 17]]);
});

it('names the type of each block', () => {
    const types = (id, ...units) => units.map((unit) => typeOfUnit(open(id)[0], unit).key.replace('type.', ''));
    expect(types('transit', 0, 1, 3, 4, 5, 8, 9)).toEqual(['manufacturer', 'empty', 'trailer', 'text', 'value', 'data', 'text']);
    expect(typeOfUnit(open('transit')[0], 5).vars).toEqual({ value: 1250 });
    expect(types('link', 1, 2, 4, 12)).toEqual(['mad', 'mad', 'ndef', 'empty']);
    expect(types('badge', 7, 12)).toEqual(['trailer', 'unread']);
    expect(types('poster', 0, 2, 3, 4, 100)).toEqual(['field.uid', 'field.lock', 'field.cc', 'ndef', 'empty']);
});

it('explains normal and inverted copies', () => {
    const [card] = open('transit'); // Block 5 is E2040000 1DFBFFFF E2040000 05FA05FA, block 7 has access bytes 18 77 8E
    expect(describeField(card, 5, 'value')).toEqual([['value', { value: 1250, address: 5 }], ['valuePlain', { bytes: 'E2 04 00 00', number: '000004E2' }]]);
    expect(describeField(card, 5, 'valueInverted')[1]).toEqual(['valueInverted', { bytes: '1D FB FF FF', plain: 'E2 04 00 00' }]);
    expect(describeField(card, 5, 'addressInverted')[1]).toEqual(['addressInverted', { byte: 'FA', plain: '05' }]);
    expect(describeField(card, 7, 'access')).toEqual([
        ['accessByte6', { byte: '18', high: '1', low: '8' }], ['accessByte7', { byte: '77', high: '7', low: '7' }],
        ['accessByte8', { byte: '8E', high: '8', low: 'E' }], ['accessCopiesOk'],
    ]);
    const bytes = card.bytes.slice();
    bytes[7 * 16 + 6] ^= 0x10;
    expect(describeField({ ...card, bytes }, 7, 'access')[3]).toEqual(['accessCopiesBad']);
});
