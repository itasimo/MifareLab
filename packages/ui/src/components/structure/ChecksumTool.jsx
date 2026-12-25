import { useMemo, useState } from 'react';
import { hexRange } from '@mifarelab/core/bytes';
import { solveChecksum } from '@mifarelab/core/checksums';
import { getUid, placeOfByte, unitNumber, unitSize } from '@mifarelab/core/dump';
import { useApp } from '../../state/useApp';

/** Ranges a checksum may cover, the usual ones first: its block, the blocks before it, any part of its block, what follows. */
function rangesFor(dump, at, width) {
    const { keyed, unitSize: block, userStart } = dump.card;
    const base = at - (at % 16);
    const area = keyed ? Math.max(16, at - (at % (at < 2048 ? 64 : 256))) : userStart * block;
    const ranges = [];
    const add = (start, end) => { if (end - start > 1 && start >= 0 && !ranges.some((range) => range[0] === start && range[1] === end)) ranges.push([start, end]); };
    add(base, at);
    for (let start = area; start < at; start += block) add(start, at);
    add(at + width, base + 16);
    for (let start = base; start < at; start++) add(start, at);
    return ranges.filter(([, end]) => end <= dump.bytes.length);
}

/** Works out how a checksum is calculated, from the dumps in which its data differs. */
export default function ChecksumTool({ dump, selection, analysis, fieldAt, onSelect }) {
    const { t, dumps, project, attempt, stage } = useApp();
    const [result, setResult] = useState(null); // {key, found}
    const samples = useMemo(() => [dump, ...dumps, ...project.entries.map((entry) => entry.dump)].filter((other, i, all) => all.indexOf(other) === i && other.family === dump.family && other.bytes.length === dump.bytes.length), [dump, dumps, project.entries]);
    const at = selection?.start;
    const width = selection ? selection.end - selection.start : 0;
    const usable = samples.filter(({ known }) => known.subarray(at - (at % 16), at + width).every(Boolean));
    const solve = () => solveChecksum(usable.map((other) => ({ bytes: other.bytes, uid: getUid(other) })), { at, width, ranges: rangesFor(dump, at, width) }).slice(0, 12);
    if (width !== 1 && width !== 2) return <p className="max-w-3xl text-muted">{t('checksum.hint')}</p>;

    const key = `${at}-${width}`;
    const run = () => attempt(() => setResult({ key, found: solve() }));
    const size = unitSize(dump);
    const place = (byte) => placeOfByte(dump, byte);
    const found = stage?.solving ? solve() : result?.key === key ? result.found : null;
    return (
        <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-3">
                <span>{t('checksum.target', { place: place(at), bytes: hexRange(dump, at, at + width) })}</span>
                <button className="button active" onClick={run}>{t('checksum.run')}</button>
                <span className="text-muted">{t('checksum.samples', { count: usable.length })}</span>
            </div>
            {found && !found.length && <p className="max-w-3xl">{t('checksum.none')}</p>}
            <ul className="flex flex-col">
                {found?.map(({ name, order, start, end, uid, evidence, constant }) => (
                    <li key={`${name}${order}${start}-${end}${uid}`} className="flex flex-wrap items-center gap-x-4">
                        <span className="w-64 font-bold">{name}{width === 2 && ` ${order.toUpperCase()}`}</span>
                        <button className="button py-0!" onClick={() => onSelect({ start, end })}>{uid && 'UID + '}{place(start)} … {place(end - 1)}</button>
                        {constant !== undefined && <span className="text-muted">{t('checksum.constant', { value: constant.toString(16).toUpperCase().padStart(width * 2, '0') })}</span>}
                        <span className="text-muted" title={t('checksum.oddsHint')}>{t('checksum.odds', { odds: Math.round(2 ** Math.min(evidence, 40)).toLocaleString() })}</span>
                        <button className="button ml-auto py-0!" onClick={() => attempt(() => {
                            const field = fieldAt(at);
                            analysis.setField({ start: at, end: at + width, name: field?.role === 'checksum' ? field.name : `checksum_${unitNumber(dump, Math.floor(at / size))}`, type: width === 1 ? 'hex' : `x16${order}`, comment: `${name}, ${uid ? 'UID + ' : ''}${place(start)}..${place(end - 1)}` });
                            onSelect({ start: at, end: at + width, field: `${at}` });
                        })}>{t('checksum.apply')}</button>
                    </li>
                ))}
            </ul>
        </div>
    );
}
