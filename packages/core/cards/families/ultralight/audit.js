import { isKnown } from '../../../src/bytes';
import { decodeNdef, findLeftover } from '../../../src/ndef';
import { configPages, decodeConfig, decodeLocks, lockPages } from '../../../src/ultralight';

export function audit(dump) {
    const { bytes, known, card, meta } = dump;
    const findings = [];
    const data = bytes.subarray(16, Math.min((card.userEnd + 1) * 4, bytes.length));
    const used = data.some(Boolean);
    const pages = configPages(dump).filter((page) => page * 4 + 4 <= bytes.length);
    const lines = pages.flatMap((page) => decodeConfig(dump, page).map(([key]) => ({ key, at: page * 4 })));
    const line = (key) => lines.find((entry) => entry.key === key);
    const ndef = decodeNdef(dump);
    if (used && card.config && line('authOff') && !ndef) findings.push({ id: 'noPassword', severity: 'medium', at: line('authOff').at });
    if ((line('authWrite') || line('authReadWrite')) && line('authNoLimit')) findings.push({ id: 'noLimit', severity: 'medium', at: line('authNoLimit').at });
    if (line('configOpen') && !line('authOff')) findings.push({ id: 'configOpen', severity: 'low', at: line('configOpen').at });
    const locks = lockPages(dump).map((page) => decodeLocks(dump, page)).filter(Boolean);
    const isLocked = locks.some(({ readOnly }) => readOnly.some(([first]) => first >= 4));
    const isProtected = line('authWrite') || line('authReadWrite');
    if (ndef?.state === 'readWrite' && !isProtected && !isLocked) findings.push({ id: 'ndefWritable', severity: 'medium', at: 15 });
    else if (used && !isProtected && !isLocked && !card.config) findings.push({ id: 'noLocks', severity: 'medium', at: 10 });
    const leftover = findLeftover(dump);
    if (leftover !== null) findings.push({ id: 'ndefLeftover', severity: 'low', at: leftover });
    // GET_VERSION names the maker, 04 for NXP, and only NXP can sign the UID (NTAG21x, 10.1 and 10.7). A file that
    // has no signature leaves it out, so zeros are what the chip answered.
    if (card.version && ((meta.version && meta.version[1] !== 0x04) || (meta.signature && !meta.signature.some(Boolean)))) findings.push({ id: 'notOriginal', severity: 'low', at: 0 });
    if (isKnown(known, 0, 9)) findings.push({ id: 'uidCopy', severity: 'info', at: 0 });
    return findings;
}
