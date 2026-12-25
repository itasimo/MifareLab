import { isKnown } from '../../../core/bytes';

/** Type 2 tags: the capability container in page 3 gives the size of the data area, which starts at page 4. */
export function ndefArea({ bytes, known }) {
    if (!isKnown(known, 12, 16) || bytes[12] !== 0xe1) return null;
    if (bytes[13] >> 4 !== 1) return { problem: 'version' };
    const end = Math.min(16 + bytes[14] * 8, bytes.length);
    return { bytes: bytes.subarray(16, end), known: known.subarray(16, end), readOnly: (bytes[15] & 0x0f) === 0x0f };
}

/** Where a message can go on an open tag. */
export function ndefRoom(dump) {
    const { bytes, known, card } = dump;
    // A tag from the factory has an empty capability container, which can still be written once.
    const isEmpty = isKnown(known, 12, 16) && bytes.subarray(12, 16).every((byte) => byte === 0) && Boolean(card.ndef);
    const area = isEmpty ? { bytes: bytes.subarray(16, 16 + card.ndef.size * 8), known: known.subarray(16) } : ndefArea(dump);
    if (!area || area.problem) return null;
    // Lock and memory control blocks (01h, 02h) come first and must stay.
    let start = 0;
    while (area.known[start] && (area.bytes[start] === 1 || area.bytes[start] === 2) && start + 2 + area.bytes[start + 1] < area.bytes.length) start += 2 + area.bytes[start + 1];
    return { room: area.bytes.length - start, start, area, container: isEmpty ? containerOf(card) : null };
}

/** Capability container: its third byte is the size of the data area in units of 8 bytes, as set by NXP. */
const containerOf = ({ ndef }) => [0xe1, 0x10, ndef.size, 0];
/** Bytes a new tag has for the message and its header. */
export const tagRoom = ({ ndef }) => ndef.size * 8;

const PLACEHOLDER_UID = [0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];

/** Memory of a new tag: as from the factory, with password protection off, and the message. */
export function createTag(card, message, wrap) {
    const bytes = new Uint8Array((card.readable ?? card.units) * 4);
    const uid = PLACEHOLDER_UID;
    bytes.set([...uid.slice(0, 3), 0x88 ^ uid[0] ^ uid[1] ^ uid[2], ...uid.slice(3), uid[3] ^ uid[4] ^ uid[5] ^ uid[6], 0x48, 0, 0, ...containerOf(card)]);
    bytes.set(wrap(message, tagRoom(card)), 16);
    for (const [page, data] of Object.entries(card.blank)) bytes.set(data, page * 4);
    return bytes;
}
