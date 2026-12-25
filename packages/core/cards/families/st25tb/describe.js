import { toHex } from '../../../src/bytes';
import { chipCode, isRead, protectedBlocks, readWord, reloadsOf } from './memory';

const formatRanges = (blocks) => {
    const ranges = [];
    for (const block of blocks) {
        if (ranges.at(-1)?.[1] === block - 1) ranges.at(-1)[1] = block;
        else ranges.push([block, block]);
    }
    return ranges.map(([first, last]) => (first === last ? `${first}` : `${first}–${last}`)).join(', ');
};

/** Explains a field of a block, following the ST data sheets. */
export function describe(dump, unit, kind) {
    if (!isRead(dump, unit)) return [];
    const { card, bytes } = dump;
    const word = readWord(dump, unit);
    if (kind === 'stOtp') {
        const left = word.toString(2).replaceAll('0', '').length;
        return [left ? ['stOtpLeft', { count: left }] : ['stOtpEmpty'], ['stOneWay']];
    }
    if (kind === 'stCounter') {
        return [
            word ? ['stCounter', { value: word }] : ['stCounterEmpty'],
            ...(card.reloads && unit === 6 ? [['stReloads', { count: reloadsOf(word) }]] : []),
        ];
    }
    if (kind === 'stLock') {
        const blocks = protectedBlocks(dump);
        return blocks ? [blocks.length ? ['stLocked', { blocks: formatRanges(blocks) }] : ['stLockedNone']] : [];
    }
    if (kind === 'reserved') return [['stReserved']];
    if (kind === 'chipId') return [['stChipId', { value: toHex(bytes[unit * 4]) }]];
    return [];
}

/** Findings of the configuration audit. */
export function audit(dump) {
    const { card, bytes, meta } = dump;
    const findings = [];
    const blocks = protectedBlocks(dump);
    const isUsed = Array.from({ length: card.userEnd - 6 }, (_, i) => 7 + i).some((unit) => isRead(dump, unit) && ![0, 0xffffffff].includes(readWord(dump, unit)));
    if (!blocks) findings.push({ id: 'stNoSystem', severity: 'info', at: null });
    else if (!blocks.length && isUsed) findings.push({ id: 'stNoLocks', severity: 'medium', at: bytes.length - 1 });
    for (const unit of [5, 6]) if (isRead(dump, unit) && readWord(dump, unit) === 0) findings.push({ id: 'stCounterEmpty', severity: 'medium', at: unit * 4, vars: { block: unit } });
    if (card.reloads && isRead(dump, 6)) {
        const count = reloadsOf(readWord(dump, 6));
        if (count && !blocks?.includes(6)) findings.push({ id: 'stReload', severity: 'low', at: 27, vars: { count } });
    }
    if (chipCode(meta.uid) === null) findings.push({ id: 'stNoUid', severity: 'info', at: null, vars: { card: card.name } });
    else findings.push({ id: 'uidCopy', severity: 'info', at: null });
    return findings;
}
