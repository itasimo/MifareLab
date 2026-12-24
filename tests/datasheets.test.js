/** Checks against the examples and tables printed in the NXP documents. */
import { describe, expect, it } from 'vitest';
import { parseHex, toHex } from '../src/core/bytes';
import { CONDITIONS, decodeAccess, decodeValue, deriveNuid, encodeAccess, encodeValue, permissions } from '../src/core/classic';
import { describeField } from '../src/core/details';
import { getFields, getSummary, getUid } from '../src/core/dump';
import { parseDump } from '../src/core/formats';
import { decodeCardHolder, decodeMad, madCrc } from '../src/core/mad';
import { decodeNdef } from '../src/core/ndef';
import { decodeConfig, decodeKey, decodeLocks } from '../src/core/ultralight';

const hex = (bytes) => Array.from(bytes, toHex).join('');
const bytesOf = (text) => parseHex(text).bytes;

/** A card with the given hex written at byte offsets. */
function dumpWith(size, parts) {
    const bytes = new Uint8Array(size);
    for (const [at, text] of Object.entries(parts)) bytes.set(bytesOf(text), Number(at));
    return parseDump('card', bytes);
}
const page = (n) => n * 4;
const UID = '0485929B8AA06181CA48';
const tag = (pages, parts) => dumpWith(pages * 4, { 0: UID, ...parts });
const line = (lines, key) => lines.find(([name]) => name === key)?.[1] ?? (lines.some(([name]) => name === key) ? {} : undefined);

describe('MF1S50YYX_V1 and MF1S70YYX_V1', () => {
    it('value block example: 1234567 at address 17', () => {
        const bytes = bytesOf('87D612007829EDFF87D6120011EE11EE');
        expect(decodeValue(bytes, 0)).toEqual({ value: 1234567, address: 17 });
        expect(hex(encodeValue(1234567, 17))).toBe(hex(bytes));
        expect(decodeValue(Uint8Array.from(encodeValue(-100, 5)), 0)).toEqual({ value: -100, address: 5 });
    });

    it('encodes every access condition so that it decodes to the same one', () => {
        for (const a of CONDITIONS) for (const b of CONDITIONS) for (const c of CONDITIONS) for (const d of CONDITIONS) {
            expect(decodeAccess(...encodeAccess([a, b, c, d]))).toEqual({ groups: [a, b, c, d], valid: true });
        }
        expect(hex(encodeAccess(['000', '000', '000', '001']))).toBe('FF0780');
    });

    it('never allows writing block 0', () => {
        const groups = ['000', '000', '000', '011'];
        expect(permissions(groups, 0, true)).toEqual({ read: 'AB', write: '', increment: '', decrement: '' });
        expect(permissions(groups, 0).write).toBe('AB');
    });

    it.each([
        // The SAK is stored with its top bit set, and a 7-byte 4K stores the ATQA of a 1K.
        [1024, 'E4A7A739DD880400C08E1CD751802012', { sak: 0x08, atqa: [0, 0x04] }, 4],
        [4096, 'E4A7A739DD980200C08E1CD751802012', { sak: 0x18, atqa: [0, 0x02] }, 4],
        [1024, '04183F09321B85884400C82000000000', { sak: 0x08, atqa: [0, 0x44] }, 7],
        [4096, '04183F09321B85984400C82000000000', { sak: 0x18, atqa: [0, 0x42] }, 7],
    ])('gives the ATQA and SAK the card answers (%i bytes, %s)', (size, block, expected, uidSize) => {
        const dump = dumpWith(size, { 0: block });
        expect(getSummary(dump)).toMatchObject(expected);
        expect(getUid(dump)).toHaveLength(uidSize);
    });

    it('reads the load modulation status from byte 11 (figure 14, table 19)', () => {
        expect(describeField(dumpWith(1024, { 0: 'E4A7A739DD880400C08E1C2051802012' }), 0, 'loadMod')).toEqual([['loadModStrong']]);
        expect(describeField(dumpWith(1024, { 0: 'E4A7A739DD880400C08E1C0051802012' }), 0, 'loadMod')).toEqual([['loadModNormal']]);
        expect(describeField(dumpWith(1024, { 0: 'E4A7A739DD880400C08E1CD751802012' }), 0, 'loadMod')).toEqual([]);
    });
});

describe('AN10927', () => {
    it('derives the NUID of the example UID', () => {
        expect(hex(deriveNuid(bytesOf('04183F09321B85')))).toBe('4F505D7D');
    });
    it.each([['CF', 'nuidFixed'], ['08', 'nuidRandom'], ['88', 'nuidInvalid'], ['F8', 'nuidReserved'], ['E4', 'nuidReused']])('tells what a 4-byte ID starting with %s is', (first, key) => {
        expect(describeField(dumpWith(1024, { 0: first }), 0, 'uid')).toEqual([[key]]);
    });
});

/** AN10787 table 11, bytes 0 to 15 of both blocks. */
const MAD = '89010108010801080000000000000400' + '03100310021002100000000000001130';
const MAD_TRAILER = 'A0A1A2A3A4A5787788C1000000000000';

describe('AN10787 (MAD)', () => {
    const dump = dumpWith(1024, { 16: MAD, 48: MAD_TRAILER });
    it('matches the CRC of the example', () => {
        expect(madCrc(bytesOf(MAD).subarray(1))).toBe(0x89);
        expect(decodeMad(dump)).toMatchObject({ version: 1, multi: true, publisher: 1, crcValid: [true] });
    });
    it('reads application IDs with the function cluster in the high byte', () => {
        const { sectors } = decodeMad(dump);
        expect(sectors).toHaveLength(15);
        expect(sectors[0]).toEqual({ sector: 1, aid: 0x0801, status: null });
        expect(sectors[6]).toEqual({ sector: 7, aid: 0x0004, status: 'cardHolder' });
        expect(sectors[14]).toEqual({ sector: 15, aid: 0x3011, status: null });
    });
    it('uses the access bits of the example trailer', () => {
        expect(decodeAccess(0x78, 0x77, 0x88).groups).toEqual(['100', '100', '100', '011']);
    });
    it('ignores cards that were not personalized', () => {
        expect(decodeMad(dumpWith(1024, { 48: 'FFFFFFFFFFFFFF078069FFFFFFFFFFFF' }))).toBeNull();
    });
    it('reads the second directory of a 4K card', () => {
        const second = `01${'0801'.repeat(23)}`;
        const crc = toHex(madCrc(bytesOf(second)));
        const mad = decodeMad(dumpWith(4096, { 16: MAD, 48: MAD_TRAILER.replace('C1', 'C2'), 1024: crc + second }));
        expect(mad).toMatchObject({ version: 2, crcValid: [true, true] });
        expect(mad.sectors.map(({ sector }) => sector)).toEqual([...Array(15).keys()].map((i) => i + 1).concat([...Array(23).keys()].map((i) => i + 17)));
    });
    it('reads the card holder example (table 8)', () => {
        const text = '0A53616D706C656D616E00' + '475068696C697000' + '826D00' + 'D054656C2B312F313233342F3536373800';
        const holder = dumpWith(1024, { 16: MAD, 48: MAD_TRAILER, 448: text });
        expect(decodeCardHolder(holder, decodeMad(holder))).toEqual([
            { field: 'surname', text: 'Sampleman' }, { field: 'givenName', text: 'Philip' }, { field: 'sex', text: 'm' }, { field: 'other', text: 'Tel+1/1234/5678' },
        ]);
    });
});

describe('Ultralight and NTAG lock bytes', () => {
    const readOnly = (dump, at) => decodeLocks(dump, at).readOnly;
    it('static lock bytes (table 6)', () => {
        const locks = decodeLocks(tag(16, { 10: '0C81' }), 2);
        expect(locks).toEqual({ readOnly: [[3, 3], [8, 8], [15, 15]], frozen: [[10, 15]] });
        expect(decodeLocks(tag(16, { 10: 'FFFF' }), 2)).toEqual({ readOnly: [[3, 15]], frozen: [[3, 15]] });
    });
    it('MF0UL21 (figure 9)', () => {
        expect(decodeLocks(tag(41, { [page(36)]: '010210BD' }), 36)).toEqual({ readOnly: [[16, 17], [34, 35]], frozen: [[32, 35]] });
        expect(readOnly(tag(41, { [page(36)]: 'FF0300BD' }), 36)).toEqual([[16, 35]]);
    });
    it('Ultralight C mixes lock and block-locking bits (table 7)', () => {
        const at = (bits) => decodeLocks(tag(48, { [page(40)]: `${bits}00BD` }), 40);
        expect(at('0200')).toEqual({ readOnly: [[16, 19]], frozen: [] });
        expect(at('8100')).toEqual({ readOnly: [[36, 39]], frozen: [[16, 27]] });
        expect(at('0088')).toEqual({ readOnly: [[44, 47]], frozen: [[44, 47]] });
        expect(at('0070')).toEqual({ readOnly: [[41, 43]], frozen: [] });
    });
    it('NTAG203 can lock its counter (figure 8)', () => {
        expect(decodeLocks(tag(42, { [page(40)]: '20110000' }), 40)).toEqual({ readOnly: [[28, 31], [41, 41]], frozen: [[41, 41]] });
    });
    it('NTAG213, NTAG215 and NTAG216 (figures 10-12)', () => {
        expect(decodeLocks(tag(45, { [page(40)]: '010820BD' }), 40)).toEqual({ readOnly: [[16, 17], [38, 39]], frozen: [[36, 39]] });
        expect(decodeLocks(tag(135, { [page(130)]: '810008BD' }), 130)).toEqual({ readOnly: [[16, 31], [128, 129]], frozen: [[112, 129]] });
        expect(decodeLocks(tag(231, { [page(226)]: '012040BD' }), 226)).toEqual({ readOnly: [[16, 31], [224, 225]], frozen: [[208, 225]] });
    });
    it('ignores reserved lock bits', () => {
        expect(decodeLocks(tag(135, { [page(130)]: '00FFF0BD' }), 130)).toEqual({ readOnly: [], frozen: [] });
        expect(decodeLocks(tag(41, { [page(36)]: '00FCE0BD' }), 36)).toEqual({ readOnly: [], frozen: [] });
    });
    it('explains the byte that always reads BD', () => {
        expect(describeField(tag(45, { [page(40)]: '000000BD' }), 40, 'reserved')).toEqual([['alwaysBd']]);
        expect(describeField(tag(60, { [page(40)]: '00000000' }), 40, 'reserved')).toEqual([]);
    });
});

describe('Ultralight and NTAG configuration', () => {
    it('factory NTAG213 (table 11)', () => {
        const dump = tag(45, { [page(41)]: '040000FF', [page(42)]: '00000000' });
        expect(decodeConfig(dump, 41)).toEqual([['authOff'], ['strongModulation'], ['mirrorOff']]);
        expect(decodeConfig(dump, 42)).toEqual([['configOpen'], ['authNoLimit'], ['nfcCounterOff']]);
    });
    it('protected NTAG213 with a mirror', () => {
        const dump = tag(45, { [page(41)]: 'E4000A10', [page(42)]: 'DD000000' });
        expect(decodeConfig(dump, 41)).toEqual([['authReadWrite', { page: 16 }], ['strongModulation'], ['mirrorBoth', { page: 10, byte: 2 }]]);
        expect(decodeConfig(dump, 42)).toEqual([['configLocked'], ['authLimit', { count: 5 }], ['nfcCounterProtected']]);
    });
    it('Ultralight EV1 (tables 5-8)', () => {
        const dump = tag(20, { [page(16)]: '00000008', [page(17)]: '03050000' });
        expect(decodeConfig(dump, 16)).toEqual([['authWrite', { page: 8 }], ['normalModulation']]);
        expect(decodeConfig(dump, 17)).toEqual([['configOpen'], ['authLimit', { count: 3 }], ['vctid', { value: '05' }]]);
    });
    it('Ultralight C in its delivery state (table 13)', () => {
        const key = { 176: '42524541', 180: '4B4D4549', 184: '46594F55', 188: '43414E21' };
        const dump = tag(48, { [page(42)]: '30000000', [page(43)]: '00000000', ...key });
        expect(decodeConfig(dump, 42)).toEqual([['authOff']]);
        expect(decodeConfig(dump, 43)).toEqual([['auth1ReadWrite']]);
        // The key used in the authentication example of 7.5.6.
        expect(hex(decodeKey(dump, 46))).toBe('49454D4B41455242214E4143554F5946');
    });
    it('Ultralight AES defaults and key order (tables 7-19)', () => {
        const dump = tag(60, { [page(41)]: '0000003C', [page(42)]: '8C050000', [page(48)]: '0F0E0D0C0B0A09080706050403020100' });
        expect(decodeConfig(dump, 41)).toEqual([['authOff'], ['randomIdOff'], ['secureMessagingOff']]);
        expect(decodeConfig(dump, 42)).toEqual([['configOpen'], ['counter2IncrementFree'], ['counter2ReadFree'], ['authNoLimit'], ['vctid', { value: '05' }]]);
        expect(hex(decodeKey(dump, 50))).toBe('000102030405060708090A0B0C0D0E0F');
        expect(decodeKey(dump, 52)).toBeNull();
        expect(getFields(dump, 43)[0].kind).toBe('reserved');
        expect(line(decodeConfig(tag(60, { [page(41)]: '01000005', [page(42)]: '80052C01' }), 42), 'authLimit')).toEqual({ count: 300 });
    });
    it('Ultralight AES hides its UID when Random ID is on', () => {
        const dump = parseDump('x', new Uint8Array(240));
        expect(getSummary(dump)).toMatchObject({ uid: null, bccValid: null, atqa: [0, 0] });
    });
    it('knows that Ultralight C only gives 44 pages', () => {
        expect(tag(44, {}).card.id).toBe('ulc');
    });
    it('16-bit counter example (MF0ICU2, figure 9)', () => {
        expect(describeField(tag(48, { [page(41)]: '0F010000' }), 41, 'counter')).toEqual([['counter', { value: 271 }]]);
    });
});

describe('NDEF', () => {
    /** Wraps records in a TLV on a tag with an NTAG213 container. */
    const ntag = (message, cc = 'E1101200') => tag(45, { 12: cc, 16: `03${toHex(message.length / 2)}${message}FE` });

    it('reads NTAG213, 215 and 216 as delivered (NTAG21x, tables 5-7)', () => {
        expect(decodeNdef(tag(45, { 12: 'E1101200', 16: '0103A00C340300FE' }))).toEqual({ state: 'initialised', problem: null, records: [] });
        expect(decodeNdef(tag(135, { 12: 'E1103E00', 16: '0300FE00' })).state).toBe('initialised');
        expect(line(describeField(tag(231, { 12: 'E1106D00' }), 3, 'cc'), 'cc')).toEqual({ version: '1.0', size: 872 });
    });
    it('follows the NFC Forum examples and rules', () => {
        const first = (message) => decodeNdef(ntag(message)).records[0];
        const ascii = (text) => Array.from(text, (c) => toHex(c.charCodeAt(0))).join('');
        // RTD-URI 1.0, tables 4 and 5
        expect(first('D1010855016E66632E636F6D')).toEqual({ kind: 'uri', text: 'http://www.nfc.com' });
        expect(first('D1010D55052B3335383931323334353637')).toEqual({ kind: 'uri', text: 'tel:+35891234567' });
        // Reserved prefix codes add nothing; control characters and broken UTF-8 invalidate the link (3.2.2, 3.2.3)
        expect(first('D1010355246162')).toEqual({ kind: 'uri', text: 'ab' });
        expect(first('D1010355046107').kind).toBe('invalid');
        expect(first('D101035504C328').kind).toBe('invalid');
        // Smart Poster RTD 1.1, table 4, then with an action and a size
        const link = `0E5501${ascii('nfc-forum.org')}`;
        expect(first(`D102125370D101${link}`)).toEqual({ kind: 'poster', records: [{ kind: 'uri', text: 'http://www.nfc-forum.org' }] });
        const parts = `9101${link}` + '110301' + ascii('act') + '01' + '510104' + ascii('s') + '12345678';
        expect(first(`D102${toHex(parts.length / 2)}5370${parts}`).records.slice(1)).toEqual([{ kind: 'action', action: 'save' }, { kind: 'size', size: 0x12345678 }]);
        // A poster needs exactly one link (3.2.1)
        expect(first('D102085370' + 'D1010454026974' + '61').kind).toBe('invalid');
        // Text without control characters; NDEF 1.0, 2.3.3: the first chunk cannot be "unchanged"
        expect(first('D1010654026974610762').text).toBe('ab');
        expect(decodeNdef(ntag('D6000161')).problem).toBe('damaged');
        expect(decodeNdef(ntag('B10102550461')).problem).toBe('damaged');
    });
    it('reads links, text and apps', () => {
        const uri = 'D1010C55036578616D706C652E636F6D';
        expect(decodeNdef(ntag(uri)).records).toEqual([{ kind: 'uri', text: 'http://example.com' }]);
        expect(decodeNdef(ntag('D1010754026974' + '4369616F')).records).toEqual([{ kind: 'text', language: 'it', text: 'Ciao' }]);
        expect(decodeNdef(ntag('D1010754' + '82656E' + '00480069')).records).toEqual([{ kind: 'text', language: 'en', text: 'Hi' }]);
        expect(decodeNdef(ntag('D1010155', 'E110120F')).state).toBe('readOnly');
    });
    it('reads Wi-Fi details', () => {
        const attribute = (id, value) => id + (value.length / 2).toString(16).padStart(4, '0') + value;
        const text = (value) => hex(new TextEncoder().encode(value));
        const credential = attribute('1026', '01') + attribute('1045', text('Casa')) + attribute('1003', '0020') + attribute('100F', '0008') + attribute('1027', text('segreta1'));
        const payload = attribute('100E', credential);
        const type = text('application/vnd.wfa.wsc');
        const message = `D2${toHex(type.length / 2)}${toHex(payload.length / 2)}${type}${payload}`;
        expect(decodeNdef(ntag(message)).records).toEqual([{ kind: 'wifi', networks: [{ ssid: 'Casa', key: 'segreta1', authentication: 'WPA2-Personal', encryption: 'AES' }] }]);
    });
    it('joins chunked records and reads long lengths', () => {
        expect(decodeNdef(ntag('B1010355' + '036162' + '56000963' + '6465')).problem).toBe('damaged');
        expect(decodeNdef(ntag('B1010355036162' + '560002' + '6364')).records).toEqual([{ kind: 'uri', text: 'http://abcd' }]);
        const payload = `02656E${'41'.repeat(297)}`;
        const message = `C101${'0000012C'}54${payload}`;
        const dump = tag(135, { 12: 'E1103E00', 16: `03FF${(message.length / 2).toString(16).padStart(4, '0')}${message}FE` });
        expect(decodeNdef(dump).records[0].text).toHaveLength(297);
    });
    it('reports damaged and missing messages', () => {
        expect(decodeNdef(tag(45, { 12: 'E1101200', 16: 'FE' })).problem).toBe('noMessage');
        expect(decodeNdef(tag(45, { 12: 'E1101200', 16: '03FE' })).problem).toBe('damaged');
        expect(decodeNdef(tag(45, { 12: 'E1201200' })).problem).toBe('version');
        expect(decodeNdef(tag(45, {}))).toBeNull();
    });

    /** AN1304 annex: every sector is an NFC sector and the message is empty. */
    const classic = (size, extra = {}) => {
        const trailer = 'D3F7D3F7D3F77F078840FFFFFFFFFFFF';
        const last = size === 4096 ? 39 : 15;
        const parts = { 16: `0001${'03E1'.repeat(15)}`, 48: MAD_TRAILER.replace('C1', size === 4096 ? 'C2' : 'C1') };
        if (size === 4096) parts[1024] = `0001${'03E1'.repeat(23)}`;
        for (let s = 1; s <= last; s++) if (s !== 16) parts[s < 32 ? s * 64 + 48 : 2048 + (s - 32) * 256 + 240] = trailer;
        return dumpWith(size, { ...parts, 64: '0300FE', ...extra });
    };
    it('reads NDEF on MIFARE Classic (AN1304)', () => {
        expect(decodeNdef(classic(1024))).toEqual({ state: 'initialised', problem: null, records: [] });
        expect(describeField(classic(1024), 7, 'userByte')).toEqual([['ndefByte', { version: '1.0' }], ['ndefWritable']]);
    });
    it('steps over trailers and over MAD sector 16', () => {
        // 60 bytes of text need two sectors, so the message has to jump over a trailer.
        const text = `D1013E5402656E${'42'.repeat(59)}`;
        const all = `03${toHex(text.length / 2)}${text}FE`;
        expect(decodeNdef(classic(1024, { 64: all.slice(0, 96), 128: all.slice(96) })).records[0].text).toBe('B'.repeat(59));
        const filler = '00'.repeat(48);
        const parts = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [(i + 1) * 64, filler]));
        const far = classic(4096, { ...parts, 1088: 'D1' });
        far.bytes.set(bytesOf('0300FE'), 1088);
        expect(decodeNdef(far).state).toBe('initialised');
    });
    it('refuses sectors that are not contiguous', () => {
        const dump = classic(1024);
        dump.bytes.set([0, 0], 16 + 4);
        expect(decodeNdef(dump).problem).toBe('notContiguous');
    });
});
