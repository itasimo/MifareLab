import { getFields, getUid, unitCount } from './dump';
import { NDEF_AID, MAD_AREAS, clusterKey, decodeMad, isPublisherAllowed, joinSectors } from './mad';
import { describePart as describeNdef, locateNdef } from './ndef';

/**
 * Bytes in the data of a card whose meaning is certain: fixed by a standard, or equal to the UID.
 * @returns {{kind: 'ndef'|'mad'|'holder'|'uidCopy', role: string, ranges: number[][]}[]} `ranges` are places in the dump
 */
export function locateParts(dump) {
    const parts = [...locateNdef(dump).map((part) => ({ kind: 'ndef', ...part })), ...locateDirectory(dump)];
    const taken = new Set(parts.flatMap(({ ranges }) => ranges.flatMap(([start, end]) => Array.from({ length: end - start }, (_, i) => start + i))));
    return [...parts, ...locateUidCopies(dump, taken)];
}

/** Application directory and card holder details (AN10787, 3.6 and 3.5). */
function locateDirectory(dump) {
    const mad = decodeMad(dump);
    if (!mad) return [];
    const parts = [];
    MAD_AREAS.slice(0, mad.crcValid.length).forEach(({ start, end, first }, area) => {
        parts.push({ kind: 'mad', role: 'crc', valid: mad.crcValid[area], ranges: [[start, start + 1]] });
        parts.push({ kind: 'mad', role: 'info', version: mad.version, ranges: [[start + 1, start + 2]] });
        for (let at = start + 2, sector = first; at < end; at += 2, sector++) parts.push({ kind: 'mad', role: 'entry', sector, status: mad.sectors.find((entry) => entry.sector === sector)?.status, ranges: [[at, at + 2]] });
    });
    const { bytes, known, offsets } = joinSectors(dump, mad.sectors.filter(({ status }) => status === 'cardHolder').map(({ sector }) => sector));
    const places = (from, to) => {
        const ranges = [];
        for (const at of offsets.slice(from, to)) {
            if (ranges.at(-1)?.[1] === at) ranges.at(-1)[1]++;
            else ranges.push([at, at + 1]);
        }
        return ranges;
    };
    for (let at = 0; at < bytes.length && known[at];) {
        const length = bytes[at] & 0x3f;
        const end = at + 1 + length;
        if (!length || end > bytes.length || known.subarray(at, end).includes(0)) break;
        const field = ['surname', 'givenName', 'sex', 'other'][bytes[at] >> 6];
        const text = new TextDecoder('latin1').decode(bytes.subarray(at + 1, end)).replace(/\0.*$/s, '');
        parts.push({ kind: 'holder', role: 'header', field, length, ranges: places(at, at + 1) }, { kind: 'holder', role: 'text', field, text, ranges: places(at + 1, end) });
        at = end;
    }
    return parts;
}

/** The UID again among the data, in its order or reversed. */
function locateUidCopies(dump, taken) {
    const uid = getUid(dump);
    if (!uid || uid.length < 4 || new Set(uid).size < 2) return [];
    const { bytes, known } = dump;
    const isData = new Uint8Array(bytes.length);
    for (let unit = 0; unit < unitCount(dump); unit++) for (const { kind, start, end } of getFields(dump, unit)) if (kind === 'data') isData.fill(1, start, end);
    const copies = [];
    for (let at = 0; at + uid.length <= bytes.length; at++) {
        const fits = (pattern) => pattern.every((byte, i) => bytes[at + i] === byte && known[at + i] && isData[at + i] && !taken.has(at + i));
        const reversed = !fits(uid);
        if (reversed && !fits(uid.toReversed())) continue;
        copies.push({ kind: 'uidCopy', role: reversed ? 'reversed' : 'plain', ranges: [[at, at + uid.length]] });
        at += uid.length - 1;
    }
    return copies;
}

/**
 * Explains one byte of a part.
 * @returns {{key: string, vars?: Object, names?: Object}} Text key and its values. `names` are values that are text keys themselves
 */
export function explainPart(dump, part, at) {
    const { kind, role } = part;
    if (kind === 'ndef') {
        const [key, vars] = describeNdef(dump, part, at);
        return { key: `ndef.part.${key}`, vars };
    }
    if (kind === 'uidCopy') return { key: `part.${role === 'reversed' ? 'uidReversed' : 'uidCopy'}` };
    if (kind === 'holder') return { key: `part.${role === 'header' ? 'holderHeader' : 'holderText'}`, vars: { count: part.length }, names: { name: `mad.holder.${part.field}` } };
    const { bytes } = dump;
    const [[start]] = part.ranges;
    if (role === 'crc') return { key: part.valid ? 'part.crcOk' : 'part.crcBad' };
    if (role === 'info') {
        const sector = bytes[start] & (part.version === 1 ? 0x0f : 0x3f);
        return { key: sector ? isPublisherAllowed(sector) ? 'mad.publisher' : 'mad.publisherBad' : 'part.noPublisher', vars: { sector } };
    }
    const aid = bytes[start] | (bytes[start + 1] << 8);
    const vars = { sector: part.sector, aid: aid.toString(16).padStart(4, '0').toUpperCase() };
    if (part.status === undefined) return { key: 'part.entryBeyond', vars };
    if (aid === NDEF_AID) return { key: 'part.entryNdef', vars };
    return { key: 'part.entry', vars, names: { name: part.status ? `mad.status.${part.status}` : `mad.cluster.${clusterKey(aid)}` } };
}
