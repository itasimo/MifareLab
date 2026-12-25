import { isKnown } from './bytes';

/** URI record prefixes (NFC Forum RTD-URI 1.0, table 3). Codes above the table count as 0: no prefix. */
export const URI_PREFIXES = ['', 'http://www.', 'https://www.', 'http://', 'https://', 'tel:', 'mailto:', 'ftp://anonymous:anonymous@', 'ftp://ftp.',
    'ftps://', 'sftp://', 'smb://', 'nfs://', 'ftp://', 'dav://', 'news:', 'telnet://', 'imap:', 'rtsp://', 'urn:', 'pop:', 'sip:', 'sips:', 'tftp:',
    'btspp://', 'btl2cap://', 'btgoep://', 'tcpobex://', 'irdaobex://', 'file://', 'urn:epc:id:', 'urn:epc:tag:', 'urn:epc:pat:', 'urn:epc:raw:', 'urn:epc:', 'urn:nfc:'];
/** Wi-Fi Simple Configuration attributes and values. */
export const WSC = { credential: 0x100e, ssid: 0x1045, authentication: 0x1003, encryption: 0x100f, key: 0x1027 };
const WIFI_AUTH = { 1: 'Open', 2: 'WPA-Personal', 4: 'Shared', 8: 'WPA-Enterprise', 16: 'WPA2-Enterprise', 32: 'WPA2-Personal', 34: 'WPA/WPA2-Personal' };
const WIFI_ENCRYPTION = { 1: '–', 2: 'WEP', 4: 'TKIP', 8: 'AES', 12: 'AES/TKIP' };

const utf8 = (bytes) => new TextDecoder().decode(bytes);

/**
 * Finds the NDEF data of a card and decodes it.
 * @returns {{state: 'initialised'|'readWrite'|'readOnly', problem: string|null, records: Object[]}|null} Null when
 *   the card is not set up for NDEF. `problem` tells why the content is missing or incomplete.
 */
export function decodeNdef(dump) {
    const area = dump.card.ndefArea(dump);
    if (!area) return null;
    if (area.problem) return { state: null, problem: area.problem, records: [] };
    const { message, problem } = findMessage(area);
    if (!message) return { state: null, problem, records: [] };
    const state = area.readOnly ? 'readOnly' : message.length ? 'readWrite' : 'initialised';
    try {
        return { state, problem, records: message.length ? parseMessage(message) : [] };
    } catch {
        return { state, problem: problem ?? 'damaged', records: [] };
    }
}

/**
 * Where the parts of the NDEF data are.
 * @returns {{role: 'tlvType'|'tlvLength'|'header'|'id'|'uriPrefix'|'textHeader'|'payload'|'terminator', record?: string,
 *   text?: boolean, ranges: number[][]}[]} `ranges` are places in the dump: several when a trailer lies in between
 */
export function locateNdef(dump) {
    const area = dump.card.ndefArea(dump);
    if (!area || area.problem) return [];
    const { bytes, known, offsets } = area;
    const parts = [];
    const add = (role, from, to, extra) => {
        const ranges = [];
        for (let i = from; i < to; i++) {
            const at = offsets ? offsets[i] : 16 + i;
            if (ranges.at(-1)?.[1] === at) ranges.at(-1)[1]++;
            else ranges.push([at, at + 1]);
        }
        if (ranges.length) parts.push({ role, ranges, ...extra });
    };
    for (let at = 0; at < bytes.length;) {
        const type = bytes[at];
        if (!known[at] || type === 0xfe) {
            if (known[at]) add('terminator', at, at + 1);
            break;
        }
        if (type === 0) {
            at++;
            continue;
        }
        const long = bytes[at + 1] === 0xff;
        const start = at + (long ? 4 : 2);
        const end = start + (long ? (bytes[at + 2] << 8) | bytes[at + 3] : bytes[at + 1]);
        if (!(end <= bytes.length) || !isKnown(known, at, end)) break;
        add('tlvType', at, at + 1);
        add('tlvLength', at + 1, start);
        if (type === 0x03) locateRecords(bytes, start, end, add);
        else add('payload', start, end, { record: '0', block: dump.card.keyed ? null : CONTROL_TYPES[type] });
        at = end;
    }
    return parts;
}

/** @returns {number|null} First byte of old content left after the end of the NDEF data, which readers skip */
export function findLeftover(dump) {
    const end = locateNdef(dump).find(({ role }) => role === 'terminator')?.ranges[0][1];
    if (!end) return null;
    const { bytes, known, offsets } = dump.card.ndefArea(dump);
    const used = Array.from(bytes, (byte, i) => (byte && known[i] ? (offsets ? offsets[i] : 16 + i) : -1)).filter((at) => at >= end);
    return used.length >= 4 ? used[0] : null;
}

function locateRecords(bytes, start, end, add, prefix = '') {
    for (let at = start, number = 1; at < end; number++) {
        const flags = bytes[at];
        const short = flags & 0x10;
        const idLength = flags & 8 ? bytes[at + (short ? 3 : 6)] : 0;
        const length = short ? bytes[at + 2] : new DataView(bytes.buffer, bytes.byteOffset).getUint32(at + 2);
        const typeAt = at + (short ? 3 : 6) + (flags & 8 ? 1 : 0);
        const payload = typeAt + bytes[at + 1] + idLength;
        if (!(payload + length <= end)) return;
        const type = utf8(bytes.subarray(typeAt, typeAt + bytes[at + 1]));
        const known = (flags & 7) === 1;
        const record = prefix + number;
        add('header', at, payload, { record });
        if (known && type === 'Sp') {
            // A smart poster holds a message of its own.
            locateRecords(bytes, payload, payload + length, add, `${record}_`);
            at = payload + length;
            continue;
        }
        // The first bytes of links and texts describe the rest.
        const lead = !length ? 0 : known && type === 'U' ? 1 : known && type === 'T' ? Math.min(length, 1 + (bytes[payload] & 0x3f)) : 0;
        add(type === 'U' ? 'uriPrefix' : 'textHeader', payload, payload + lead, { record });
        const isText = (known && (type === 'U' || type === 'T')) || (flags & 7) === 4 || /^text\/|json$|xml$/.test(type);
        add('payload', payload + lead, payload + length, { record, text: isText });
        at = payload + length;
    }
}

/** Walks the TLV blocks up to the first NDEF message (type 03h). 00h is padding, FEh ends the list. */
function findMessage({ bytes, known }) {
    for (let at = 0; at < bytes.length;) {
        if (!known[at]) return { message: null, problem: 'unread' };
        const type = bytes[at++];
        if (type === 0x00) continue;
        if (type === 0xfe) break;
        // The length has one byte, or three when the first is FFh.
        const long = bytes[at] === 0xff;
        const header = long ? 3 : 1;
        if (at + header > bytes.length) return { message: null, problem: 'damaged' };
        if (!isKnown(known, at, at + header)) return { message: null, problem: 'unread' };
        const length = long ? (bytes[at + 1] << 8) | bytes[at + 2] : bytes[at];
        at += header;
        if (type === 0x03) {
            if (at + length > bytes.length) return { message: null, problem: 'damaged' };
            return { message: bytes.slice(at, at + length), problem: isKnown(known, at, at + length) ? null : 'unread' };
        }
        at += length;
    }
    return { message: null, problem: 'noMessage' };
}

/**
 * Splits an NDEF message into records, joining chunked ones (NFC Forum NDEF 1.0, 2.3.3 and 3.2).
 * @param {(record: Object) => Object} [describe] Decoder for each record
 */
function parseMessage(bytes, describe = describeRecord) {
    const records = [];
    let chunk = null;
    for (let at = 0; at < bytes.length;) {
        const flags = bytes[at++];
        const typeLength = bytes[at++];
        let length = bytes[at++];
        if (!(flags & 0x10)) {
            length = length * 0x1000000 + (bytes[at] << 16) + (bytes[at + 1] << 8) + bytes[at + 2];
            at += 3;
        }
        const idLength = flags & 0x08 ? bytes[at++] : 0;
        const typeAt = at;
        const payloadAt = typeAt + typeLength + idLength;
        at = payloadAt + length;
        if (!(at <= bytes.length)) throw new RangeError('record outside the message');
        const payload = bytes.slice(payloadAt, at);
        // Chunks after the first have type "unchanged", and no type name or ID of their own.
        const continues = (flags & 7) === 6;
        if (continues !== Boolean(chunk) || (continues && (typeLength || flags & 0x08))) throw new RangeError('invalid chunk');
        if (chunk) chunk.payload = Uint8Array.from([...chunk.payload, ...payload]);
        else chunk = { tnf: flags & 7, type: utf8(bytes.subarray(typeAt, typeAt + typeLength)), payload };
        if (!(flags & 0x20)) {
            records.push(describe(chunk));
            chunk = null;
        }
        if (flags & 0x40) break;
    }
    if (chunk) throw new RangeError('unfinished chunk');
    return records;
}

/** @returns {{kind: string}} `kind` is empty, uri, text, wifi, poster, app, mime, external, other or invalid, plus its details */
function describeRecord({ tnf, type, payload }) {
    if (tnf === 0) return { kind: 'empty' };
    if (tnf === 1 && type === 'U') return describeUri(payload);
    if (tnf === 1 && type === 'T') {
        const languageLength = payload[0] & 0x3f;
        const body = payload.subarray(1 + languageLength);
        const text = payload[0] & 0x80 ? decodeUtf16(body) : utf8(body);
        return { kind: 'text', language: utf8(payload.subarray(1, 1 + languageLength)), text: withoutControls(text) };
    }
    if (tnf === 1 && type === 'Sp') return describePoster(payload);
    if (tnf === 3) return { kind: 'uri', text: type };
    if (tnf === 2 && type === 'application/vnd.wfa.wsc') return { kind: 'wifi', networks: parseWifi(payload) };
    if (tnf === 2) return { kind: 'mime', type, ...content(payload, /^text\/|json$|xml$/.test(type)) };
    if (tnf === 4 && type === 'android.com:pkg') return { kind: 'app', text: utf8(payload) };
    return { kind: tnf === 4 ? 'external' : 'other', type, ...content(payload, false) };
}

/** Links with control characters or broken UTF-8 must be discarded (RTD-URI 1.0, 3.2.3). */
function describeUri(payload) {
    try {
        const text = (URI_PREFIXES[payload[0]] ?? '') + new TextDecoder('utf-8', { fatal: true }).decode(payload.subarray(1));
        // eslint-disable-next-line no-control-regex
        if (payload.length && !/[\x00-\x1f]/.test(text)) return { kind: 'uri', text };
    } catch { /* Not UTF-8 */ }
    return { kind: 'invalid', type: 'U', payload };
}

/** Text is shown without control characters, except tabs and line breaks (RTD-Text 1.0, 3.2.1). */
// eslint-disable-next-line no-control-regex
const withoutControls = (text) => text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');

const POSTER_ACTIONS = ['do', 'save', 'edit'];

/** A smart poster holds exactly one link; everything else describes it (Smart Poster RTD 1.1, 3.2.1). */
function describePoster(payload) {
    const records = parseMessage(payload, (record) => {
        const { tnf, type, payload: content } = record;
        // These short type names only have a meaning inside a smart poster.
        if (tnf === 1 && type === 'act' && content.length === 1) return { kind: 'action', action: POSTER_ACTIONS[content[0]] ?? 'do' };
        if (tnf === 1 && type === 's' && content.length === 4) return { kind: 'size', size: new DataView(content.buffer, content.byteOffset).getUint32(0) };
        if (tnf === 1 && type === 't') return { kind: 'linkType', text: utf8(content) };
        return describeRecord(record);
    });
    return records.filter(({ kind }) => kind === 'uri').length === 1 ? { kind: 'poster', records } : { kind: 'invalid', type: 'Sp', payload };
}

/** UTF-16 without a byte order mark is big-endian (NFC Forum RTD-Text, 3.4). */
const decodeUtf16 = (bytes) => new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'utf-16be').decode(bytes);

const content = (payload, isText) => (isText ? { text: utf8(payload) } : { payload });

function parseWifi(payload) {
    const attributes = function* (bytes) {
        for (let at = 0; at + 4 <= bytes.length;) {
            const length = (bytes[at + 2] << 8) | bytes[at + 3];
            yield [(bytes[at] << 8) | bytes[at + 1], bytes.subarray(at + 4, at + 4 + length)];
            at += 4 + length;
        }
    };
    const number = (bytes) => (bytes ? (bytes[0] << 8) | bytes[1] : 0);
    return [...attributes(payload)].filter(([id]) => id === WSC.credential).map(([, credential]) => {
        const fields = new Map(attributes(credential));
        return {
            ssid: utf8(fields.get(WSC.ssid) ?? new Uint8Array()),
            key: utf8(fields.get(WSC.key) ?? new Uint8Array()),
            authentication: WIFI_AUTH[number(fields.get(WSC.authentication))] ?? '?',
            encryption: WIFI_ENCRYPTION[number(fields.get(WSC.encryption))] ?? '?',
        };
    });
}

/** What the types of the TLV blocks mean: NFC Forum Type 2 Tag, and AN1304 for MIFARE Classic, which has no control blocks. */
const TLV_TYPES = { 0x03: 'message', 0xfd: 'private' };
const CONTROL_TYPES = { 0x01: 'lockControl', 0x02: 'memoryControl' };

/**
 * Explains one byte of a part found by `locateNdef`.
 * @returns {[string, Object]} Key of a text under `ndef.part`, and its values
 */
export function describePart(dump, { role, ranges, record, block }, at) {
    const places = ranges.flatMap(([start, end]) => Array.from({ length: end - start }, (_, i) => start + i));
    const bytes = Uint8Array.from(places, (place) => dump.bytes[place]);
    const code = bytes[0].toString(16).padStart(2, '0').toUpperCase();
    if (role === 'tlvType') return [TLV_TYPES[bytes[0]] || (!dump.card.keyed && CONTROL_TYPES[bytes[0]]) || 'unknownType', { code }];
    if (role === 'tlvLength') return ['blockLength', { count: bytes.length > 1 ? (bytes[1] << 8) | bytes[2] : bytes[0] }];
    if (role === 'uriPrefix') return URI_PREFIXES[bytes[0]] ? ['prefix', { code, prefix: URI_PREFIXES[bytes[0]] }] : ['noPrefix', { code }];
    if (role === 'textHeader') return ['language', { language: utf8(bytes.subarray(1)) }];
    if (role === 'payload' && block && bytes.length === 3) return describeControl(block, bytes, places.indexOf(at));
    if (role === 'payload') return [record === '0' ? 'blockContent' : 'content', {}];
    if (role === 'terminator') return ['end', { code }];
    // Header of a record: flags, length of the type, length of the content, length of the ID, type, ID.
    const index = places.indexOf(at);
    const lengthEnd = bytes[0] & 0x10 ? 3 : 6;
    const typeAt = lengthEnd + (bytes[0] & 8 ? 1 : 0);
    if (index === 0) return ['flags', {}];
    if (index === 1) return ['typeLength', { count: bytes[1] }];
    if (index < lengthEnd) return ['contentLength', { count: lengthEnd === 3 ? bytes[2] : new DataView(bytes.buffer).getUint32(2) }];
    if (index < typeAt) return ['idLength', { count: bytes[index] }];
    if (index < typeAt + bytes[1]) return ['type', { type: utf8(bytes.subarray(typeAt, typeAt + bytes[1])) }];
    return ['id', { id: utf8(bytes.subarray(typeAt + bytes[1])) }];
}

/**
 * Lock and memory control blocks say where the dynamic lock bytes and the reserved bytes are (AN1303, 6.5.1.1):
 * place, size, and two exponents of 2, for the bytes that a lock bit protects and for the unit that places count in.
 */
function describeControl(block, [position, size, control], index) {
    const at = (position >> 4) * 2 ** (control & 15) + (position & 15);
    if (index === 0) return [block === 'lockControl' ? 'lockPosition' : 'memoryPosition', { page: at >> 2, byte: at & 3 }];
    if (index === 1) return [block === 'lockControl' ? 'lockSize' : 'memorySize', { count: size || 256 }];
    return block === 'lockControl' ? ['lockUnit', { count: 2 ** (control >> 4), unit: 2 ** (control & 15) }] : ['memoryUnit', { unit: 2 ** (control & 15) }];
}
