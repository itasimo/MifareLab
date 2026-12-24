import { describe, expect, it } from 'vitest';
import { CLASSIC_CARDS, ULTRALIGHT_CARDS } from '../src/core/cards';
import { getAccess, getSections, getSummary } from '../src/core/dump';
import { findChanges } from '../src/core/finder';
import { FORMATS, parseDump } from '../src/core/formats';
import { decodeCardHolder, decodeMad } from '../src/core/mad';
import { decodeNdef } from '../src/core/ndef';
import { decodeLocks } from '../src/core/ultralight';
import { DEMOS, demoFiles } from '../src/demo';
import { createTranslator } from '../src/lang';

const open = (id) => demoFiles(DEMOS.find((demo) => demo.id === id)).map(({ name, bytes }) => parseDump(name, bytes));

it('covers every file format and every card', () => {
    expect(new Set(DEMOS.map(({ format }) => format))).toEqual(new Set(FORMATS.map(({ id }) => id)));
    expect(new Set(DEMOS.map(({ card }) => card))).toEqual(new Set([...CLASSIC_CARDS, ...ULTRALIGHT_CARDS].map(({ id }) => id)));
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
            expect(getSummary(dump).uid.length).toBe(dump.family === 'classic' && id !== 'city' ? 4 : 7);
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
