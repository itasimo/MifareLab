import { useMemo } from 'react';
import { HexBytes } from '../components/Bytes';
import FinderPanel from '../components/FinderPanel';
import Icon from '../components/Icon';
import ProjectMenu from '../components/ProjectMenu';
import { RowInfo } from '../components/InfoButton';
import { MAX_DIFF, diffDumps } from '@mifarelab/core/diff';
import { getSections, unitSize, unitNumber } from '@mifarelab/core/dump';
import { unitOfInfo } from '../guide';
import { platform } from '../platform';
import { useApp } from '../state/useApp';
import { useStage } from '../state/useStage';

/** From which width each number of dumps has room for whole rows; below it, 16 bytes take two lines. Side panels do not count, so opening one moves nothing. */
const WIDE = { 1: '', 2: '@min-[56rem]/window:grid-cols-[repeat(16,max-content)]', 3: '@min-[81rem]/window:grid-cols-[repeat(16,max-content)]', 4: '@min-[106rem]/window:grid-cols-[repeat(16,max-content)]' };
/** Width of each name on a phone. */
const NARROW = { 1: '', 2: 'max-phone:max-w-32', 3: 'max-phone:max-w-18', 4: 'max-phone:max-w-14' };

/** Compares up to 4 dumps side by side. Equal colors mean equal values. */
export default function Diff({ onNavigate }) {
    const { t, dumps, pickFiles, removeDump, showGuide } = useApp();
    const [onlyDifferences, setOnlyDifferences] = useStage('onlyDifferences', false);
    const [finding, setFinding] = useStage('finding', false);
    const { groups, count } = useMemo(() => diffDumps(dumps), [dumps]);
    const size = unitSize(dumps[0]);
    const comparing = dumps.length > 1;

    const sections = getSections(dumps[0]).map(({ sector, first, count: units }) => ({
        sector,
        rows: Array.from({ length: units }, (_, i) => first + i)
            .filter((unit) => !comparing || !onlyDifferences || groups.slice(unit * size, (unit + 1) * size).some(Boolean)),
    })).filter(({ rows }) => rows.length);

    return (
        <div className="flex h-full flex-col">
            <div className="bar @container flex h-12 shrink-0 items-center gap-x-4 border-b border-line px-5 whitespace-nowrap">
                <span className="min-w-0 flex-1 truncate max-phone:text-xs max-phone:leading-tight max-phone:whitespace-normal">{!comparing ? t(platform.cardReader ? 'diff.hintReader' : 'diff.hint') : count ? t('diff.count', { count }) : t('diff.same')}</span>
                <label data-tour="only" className={`flex items-center gap-2 ${comparing ? '' : 'max-phone:hidden'} max-phone:min-w-0 max-phone:flex-1 max-phone:basis-0 max-phone:text-xs max-phone:leading-tight max-phone:whitespace-normal`}>
                    <input type="checkbox" className="shrink-0" checked={onlyDifferences} disabled={!comparing} onChange={(event) => setOnlyDifferences(event.target.checked)} />
                    {t('diff.only')}
                </label>
                <button className={`button flex items-center gap-1.5 ${finding ? 'active' : ''}`} aria-label={t('finder.open')} title={t('finder.open')} aria-pressed={finding} onClick={() => setFinding(!finding)}><Icon name="target" className="h-4 w-4" /><span className="hidden @3xl:inline">{t('finder.open')}</span></button>
                <button className="button flex items-center gap-1" aria-label={t('diff.add')} title={t('diff.add')} disabled={dumps.length >= MAX_DIFF} onClick={() => pickFiles(true)}>
                    <Icon name="plus" className="h-4 w-4" /><span className="hidden @3xl:inline">{t('diff.add')}</span>
                </button>
                {platform.cardReader && <button className="button flex items-center gap-1" aria-label={t('nav.reader')} title={t('nav.reader')} disabled={dumps.length >= MAX_DIFF} onClick={() => onNavigate('reader', 'diff')}>
                    <Icon name="waves" className="h-4 w-4" /><span className="hidden @3xl:inline">{t('nav.reader')}</span>
                </button>}
                <ProjectMenu />
            </div>
            <div className="flex min-h-0 flex-1 max-phone:flex-col">
            <div className="min-w-0 flex-1 overflow-auto" onClick={(event) => { const unit = unitOfInfo(event); if (unit !== null) showGuide({ unit }); }}>
                <table className="border-separate border-spacing-x-3 px-2 max-phone:border-spacing-x-1.5 max-phone:px-1">
                    <thead className="sticky top-0 bg-base">
                        <tr>
                            <td />
                            {dumps.map((dump, index) => (
                                <th key={dump.key} className="py-2 text-left font-bold">
                                    <span className="flex items-center gap-1">
                                        <span className={`max-w-44 truncate max-phone:text-sm max-phone:leading-tight max-phone:whitespace-normal ${NARROW[dumps.length]}`} title={dump.name}>{dump.name}</span>
                                        {index > 0 && (
                                            <button className="button" aria-label={`${t('diff.remove')}: ${dump.name}`} onClick={() => removeDump(dump.key)}>
                                                <Icon name="close" className="h-4 w-4" />
                                            </button>
                                        )}
                                    </span>
                                </th>
                            ))}
                        </tr>
                    </thead>
                    {sections.map(({ sector, rows }) => (
                        <tbody key={sector ?? 'pages'}>
                            <tr><th colSpan={dumps.length + 1} className="pt-4 pb-1 text-left text-xl font-bold">{sector === null ? t(`${dumps[0].card.unit}s`) : `${t('sector')} ${sector}`}</th></tr>
                            {rows.map((unit) => (
                                <tr key={unit} className={`has-info align-top ${size === 16 ? 'row-16 table-row!' : ''}`}>
                                    <td><RowInfo unit={unit} number={unitNumber(dumps[0], unit)} size={size} label={t('guide.open')} /></td>
                                    {dumps.map((dump, d) => (
                                        <td key={dump.key}>
                                            <span className={size === 16 && dumps.length > 1 ? `mb-1.5 grid w-max gap-y-px grid-cols-[repeat(8,max-content)] ${WIDE[dumps.length]} ${dumps.length > 2 ? 'max-phone:grid-cols-[repeat(4,max-content)]' : ''}` : 'flex'}>
                                                <HexBytes
                                                    dump={dump}
                                                    start={unit * size}
                                                    end={(unit + 1) * size}
                                                    byteProps={(index) => (groups[index]?.[d] >= 0 ? { 'data-group': groups[index][d] } : undefined)}
                                                />
                                            </span>
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    ))}
                </table>
            </div>
            {finding && <FinderPanel dumps={dumps} />}
            </div>
        </div>
    );
}
