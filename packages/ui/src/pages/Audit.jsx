import { useMemo } from 'react';
import Icon from '../components/Icon';
import { SEVERITIES, audit } from '@mifarelab/core/audit';
import { unitCount } from '@mifarelab/core/dump';
import { FIELD_COLUMNS, describeAnalysis, fieldRows, sha256, toCsv } from '@mifarelab/core/export';
import { getCardKey } from '@mifarelab/core/dump';
import { buildReport } from '@mifarelab/core/report';
import { platform } from '../platform';
import { useAnalysis } from '../state/useAnalysis';
import { useApp } from '../state/useApp';
import { readJson } from '../state/storage';

const encode = (text) => new TextEncoder().encode(text);

/** Weak points in how the card is set up, and the exports of the analysis. */
export default function Audit({ dump, onNavigate }) {
    const { t, attempt, saveText } = useApp();
    const { program, plugins } = useAnalysis(dump);
    const findings = useMemo(() => audit(dump), [dump]);
    const base = dump.name.replace(/\.[^.]*$/, '');
    const report = async () => {
        const markers = readJson(`markers:${getCardKey(dump)}`, []);
        return buildReport(t, dump, program, { hash: await sha256(dump.file ?? dump.bytes), markers: Array.isArray(markers) ? markers : [], date: new Date().toLocaleString(document.documentElement.lang) });
    };
    const exports = [
        ['html', 'file', async () => saveText(`${base}-report.html`, encode(await report()))],
        ...(platform.printPage ? [['pdf', 'print', async () => platform.printPage(await report())]] : []),
        ['csv', 'rows', () => saveText(`${base}-fields.csv`, encode(`\ufeff${toCsv([FIELD_COLUMNS, ...fieldRows(describeAnalysis(dump, program))])}`))],
        ['json', 'code', () => saveText(`${base}-analysis.json`, encode(`${JSON.stringify(describeAnalysis(dump, program), null, 2)}\n`))],
    ];
    const count = (severity) => findings.filter((finding) => finding.severity === severity).length;
    return (
        <div className="h-full overflow-auto p-5">
            <div className="mb-4 flex flex-wrap items-center gap-2">
                <h1 className="mr-4 text-2xl font-bold">{t('audit.title')}</h1>
                <span data-tour="severities" className="flex flex-wrap gap-2">{SEVERITIES.filter(count).map((severity) => <span key={severity} className="severity" data-severity={severity}>{t(`audit.severity.${severity}`)}: {count(severity)}</span>)}</span>
                <span data-tour="exports" className="ml-auto flex flex-wrap items-center gap-1 max-phone:ml-0 max-phone:w-full"><span className="text-muted">{t('report.export')}</span>{exports.map(([id, icon, run]) => <button key={id} className="button flex items-center gap-1.5" onClick={() => attempt(run)}><Icon name={icon} className="h-4 w-4" />{t(`report.${id}`)}</button>)}</span>
            </div>
            <ul className="flex max-w-5xl flex-col gap-2">
                {findings.map(({ id, severity, sectors, at, vars }) => (
                    <li key={id} data-tour={`finding-${id}`} className="flex items-start gap-4 rounded-lg max-phone:flex-wrap max-phone:items-center max-phone:justify-between max-phone:gap-2 border border-line p-3">
                        <span className="severity w-20 shrink-0 text-center" data-severity={severity}>{t(`audit.severity.${severity}`)}</span>
                        <div className="min-w-0 flex-1 max-phone:order-last max-phone:basis-full">
                            <h2 className="font-bold">{t(`audit.${id}.title`, vars)}</h2>
                            <p>{t(`audit.${id}.text`, vars)}</p>
                            {sectors?.length > 0 && <p className="text-muted">{t('audit.sectors', { list: sectors.join(', ') })}</p>}
                        </div>
                        {at !== null && at < unitCount(dump) * 16 && <button className="button shrink-0" onClick={() => onNavigate('structure', at)}>{t('audit.show')}</button>}
                    </li>
                ))}
                {plugins.checks.map(({ plugin, title, text, severity, at }, i) => (
                    <li key={`plugin-${i}`} className="flex items-start gap-4 rounded-lg max-phone:flex-wrap max-phone:items-center max-phone:justify-between max-phone:gap-2 border border-line p-3">
                        <span className="severity w-20 shrink-0 text-center" data-severity={severity}>{t(`audit.severity.${severity}`)}</span>
                        <div className="min-w-0 flex-1 max-phone:order-last max-phone:basis-full"><h2 className="font-bold">{title}</h2><p>{text}</p><p className="text-muted">{t('plugin.by', { name: plugin })}</p></div>
                        {at !== null && <button className="button shrink-0" onClick={() => onNavigate('structure', at)}>{t('audit.show')}</button>}
                    </li>
                ))}
            </ul>
            <p data-tour="audit-note" className="mt-4 max-w-5xl text-muted">{t('audit.note')}</p>
        </div>
    );
}
