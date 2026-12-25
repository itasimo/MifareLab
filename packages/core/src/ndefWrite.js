import { DumpError } from './bytes';
import { CARDS } from './cards';
import { createDump } from './dump';
import { setBytes } from './edit';
import { URI_PREFIXES, WSC } from './ndef';

/** Builds NDEF messages from what people know: a link, a network, a contact. */

const utf8 = (text) => [...new TextEncoder().encode(text)];

/** Forms, with their inputs. The page shows them in this order. */
export const RECORD_KINDS = {
    link: ['url'],
    text: ['text', 'language'],
    wifi: ['ssid', 'security', 'password'],
    contact: ['name', 'organization', 'phone', 'email', 'website', 'address'],
    phone: ['number'],
    sms: ['number', 'text'],
    email: ['to', 'subject', 'text'],
    place: ['latitude', 'longitude'],
    app: ['package'],
};
export const REQUIRED = { link: ['url'], text: ['text'], wifi: ['ssid'], contact: ['name'], phone: ['number'], sms: ['number'], email: ['to'], place: ['latitude', 'longitude'], app: ['package'] };

/** Wi-Fi Simple Configuration: [authentication type, encryption type]. */
export const WIFI_SECURITY = { wpa2: [0x20, 0x08], wpa: [0x22, 0x0c], open: [0x01, 0x01] };

const wellKnown = (type, payload) => ({ format: 1, type, payload });

/** A link, with the longest prefix that has a code of its own left out. */
function uri(url) {
    const code = URI_PREFIXES.reduce((best, prefix, i) => (prefix && url.startsWith(prefix) && prefix.length > URI_PREFIXES[best].length ? i : best), 0);
    return wellKnown('U', [code, ...utf8(url.slice(URI_PREFIXES[code].length))]);
}

function wifi({ ssid, security = 'wpa2', password = '' }) {
    const attribute = (id, data) => [id >> 8, id & 255, data.length >> 8, data.length & 255, ...data];
    const [authentication, encryption] = WIFI_SECURITY[security] ?? WIFI_SECURITY.wpa2;
    return { format: 2, type: 'application/vnd.wfa.wsc', payload: attribute(WSC.credential, [
        ...attribute(0x1026, [1]), ...attribute(WSC.ssid, utf8(ssid)), ...attribute(WSC.authentication, [0, authentication]), ...attribute(WSC.encryption, [0, encryption]),
        ...attribute(WSC.key, security === 'open' ? [] : utf8(password)), ...attribute(0x1020, [255, 255, 255, 255, 255, 255]),
    ]) };
}

/** vCard 3.0 (RFC 2426): commas, semicolons, backslashes and line breaks are escaped. */
function contact(values) {
    const escape = (text) => text.replace(/[\\,;]/g, '\\$&').replace(/\r?\n/g, '\\n');
    const names = values.name.trim().split(/\s+/);
    const family = names.length > 1 ? names.pop() : '';
    const lines = [
        'BEGIN:VCARD', 'VERSION:3.0', `N:${escape(family)};${escape(names.join(' '))};;;`, `FN:${escape(values.name.trim())}`,
        ...[['ORG', 'organization'], ['TEL', 'phone'], ['EMAIL', 'email'], ['URL', 'website']].filter(([, key]) => values[key]).map(([label, key]) => `${label}:${escape(values[key])}`),
        ...(values.address ? [`ADR:;;${escape(values.address)};;;;`] : []), 'END:VCARD', '',
    ];
    return { format: 2, type: 'text/vcard', payload: utf8(lines.join('\r\n')) };
}

const dial = (number) => number.replace(/[^\d+*#]/g, '');

const BUILDERS = {
    // Without a scheme a phone would not know what to open.
    link: ({ url }) => uri(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`),
    text: ({ text, language }) => {
        const code = utf8((language || 'en').slice(0, 63));
        return wellKnown('T', [code.length, ...code, ...utf8(text)]);
    },
    wifi, contact,
    phone: ({ number }) => uri(`tel:${dial(number)}`),
    sms: ({ number, text }) => uri(`sms:${dial(number)}${text ? `?body=${encodeURIComponent(text)}` : ''}`),
    email: ({ to, subject, text }) => {
        const query = [['subject', subject], ['body', text]].filter(([, value]) => value).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
        return uri(`mailto:${to}${query ? `?${query}` : ''}`);
    },
    place: ({ latitude, longitude }) => uri(`geo:${latitude.trim().replace(',', '.')},${longitude.trim().replace(',', '.')}`),
    app: ({ package: name }) => ({ format: 4, type: 'android.com:pkg', payload: utf8(name.trim()) }),
};

const isNumber = (text, limit) => /^\s*-?\d+([.,]\d+)?\s*$/.test(text) && Math.abs(Number(text.replace(',', '.'))) <= limit;

/** @returns {string|null} First input that is missing or wrong */
export function findProblem({ kind, ...values }) {
    const missing = REQUIRED[kind].find((key) => !values[key]?.trim());
    if (missing) return missing;
    if (kind === 'wifi' && values.security !== 'open' && utf8(values.password ?? '').length < 8) return 'password';
    if (kind === 'wifi' && utf8(values.ssid).length > 32) return 'ssid';
    if ((kind === 'phone' || kind === 'sms') && !/\d/.test(values.number)) return 'number';
    if (kind === 'email' && !/^[^\s@]+@[^\s@]+$/.test(values.to)) return 'to';
    if (kind === 'place') return !isNumber(values.latitude, 90) ? 'latitude' : !isNumber(values.longitude, 180) ? 'longitude' : null;
    if (kind === 'app' && !/^[a-z]\w*(\.[a-z]\w*)+$/i.test(values.package.trim())) return 'package';
    return null;
}

/** @param {{kind: string}[]} records Filled forms. @returns {number[]} NDEF message */
export function buildMessage(records) {
    return records.map((record) => BUILDERS[record.kind](record)).flatMap(({ format, type, payload }, i) => {
        const isLong = payload.length > 255;
        const flags = (i ? 0 : 0x80) | (i === records.length - 1 ? 0x40 : 0) | (isLong ? 0 : 0x10) | format;
        const length = isLong ? [0, 0, payload.length >> 8, payload.length & 255] : [payload.length];
        return [flags, utf8(type).length, ...length, ...utf8(type), ...payload];
    });
}

/** The message inside its TLV block, with the terminator when there is room for it. */
function wrap(message, room) {
    const data = [0x03, ...(message.length < 255 ? [message.length] : [0xff, message.length >> 8, message.length & 255]), ...message];
    if (data.length > room) throw new DumpError('ndefTooLong', `${data.length} / ${room}`);
    return data.length < room ? [...data, 0xfe] : data;
}

/** Cards that can be created, with the bytes they have for the message and its header. */
export const TAGS = CARDS.filter(({ ndef, createTag: create }) => ndef && create).map((card) => ({ card, id: card.id, name: card.name, room: card.tagRoom(card) }))
    .sort((a, b) => (a.card.ndef.rank ?? 50) - (b.card.ndef.rank ?? 50));

/** Bytes a list of records takes on a tag, header included. */
export const sizeOf = (records) => {
    const { length } = buildMessage(records);
    return length + (length < 255 ? 2 : 4);
};

/**
 * A new tag with a message. Its UID is made of zeros: a real tag keeps its own.
 * @param {string} id One of TAGS
 */
export function createTag(id, records) {
    const { card } = TAGS.find((tag) => tag.id === id);
    const bytes = card.createTag(card, buildMessage(records), wrap);
    return createDump(card.family, bytes, new Uint8Array(bytes.length).fill(1), {}, card);
}

/**
 * Where a message can go on an open dump.
 * @returns {{room: number, start: number, area: Object, container?: number[]}|null} `container` is the header to write
 *   first, on a tag from the factory. Null when the card is not set up for NDEF and cannot be made so by writing its
 *   data only
 */
export const findRoom = (dump) => dump.card.ndefRoom(dump);

/** Writes the records in an open dump in place of its message; the rest of the area becomes zeros. */
export function writeMessage(dump, records) {
    const found = findRoom(dump);
    if (!found) throw new DumpError('ndefNotReady');
    const { room, start, area, container } = found;
    const data = wrap(buildMessage(records), room);
    let next = container ? setBytes(dump, 12, container) : dump;
    const bytes = next.bytes.slice();
    const known = next.known.slice();
    for (let i = 0; i < room; i++) {
        const at = area.offsets ? area.offsets[start + i] : 16 + start + i;
        bytes[at] = data[i] ?? 0;
        known[at] = 1;
    }
    next = { ...next, bytes, known };
    return { ...next, previous: dump };
}
