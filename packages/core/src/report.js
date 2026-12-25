import { hexRange, toHex } from './bytes';
import { audit } from './audit';
import { codeText, decompile } from './decompile';
import { getSections, getSummary, placeOfByte, unitNumber, unitSize } from './dump';
import { countEdits } from './edit';
import { listFields } from './export';
import { readField } from './decoders';

const escape = (text) => String(text ?? '').replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const cells = (tag, values) => `<tr>${values.map((value) => `<${tag}>${escape(value)}</${tag}>`).join('')}</tr>`;
const table = (heads, rows) => `<table><thead>${cells('th', heads)}</thead><tbody>${rows.map((row) => cells('td', row)).join('')}</tbody></table>`;

const STYLE = `body{font:14px/1.45 system-ui,sans-serif;color:#111;margin:2rem auto;max-width:60rem;padding:0 1rem}h1{font-size:1.5rem}h2{font-size:1.15rem;margin-top:2rem;border-bottom:1px solid #bbb}
table{border-collapse:collapse;width:100%}th,td{text-align:left;vertical-align:top;padding:.2rem .5rem;border-bottom:1px solid #ddd;overflow-wrap:anywhere}th{background:#eee}pre,code,.mono{font:12px/1.4 Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
.high,.medium,.low,.info{white-space:nowrap}.high{color:#b3261e;font-weight:700}.medium{color:#9a5b00;font-weight:700}h2{break-after:avoid-page}tr{break-inside:avoid}@page{margin:15mm}`;

/**
 * Self-contained page with everything known about a dump.
 * @param {(key: string, vars?: Object) => string} t Translator
 * @param {{hash: string, markers: Object[], date: string}} extra `hash` is the SHA-256 of the file as it was opened
 */
export function buildReport(t, dump, program, { hash, markers = [], date }) {
    const { uid, atqa, sak } = getSummary(dump);
    const size = unitSize(dump);
    const hex = (bytes) => (bytes ? Array.from(bytes, toHex).join(' ') : '--');
    const place = (at) => placeOfByte(dump, at);
    const edits = countEdits(dump);
    const facts = [
        [t('report.file'), dump.name], ['SHA-256', hash], [t('summary.card'), dump.card.name], ['UID', hex(uid)], ['ATQA', hex(atqa)], ['SAK', sak === null ? '--' : toHex(sak)],
        [t('report.kinds'), program.profile.kinds.map(({ id, cluster }) => (cluster ? t(`mad.cluster.${cluster}`) : t(`structure.kind.${id}`))).join(', ')],
        ...(program.profile.chip ? [[t('report.chip'), program.profile.chip]] : []), [t('report.edits'), edits ? t('edit.count', { count: edits }) : t('report.noEdits')], [t('report.date'), date],
    ];
    const findings = audit(dump);
    const bytes = getSections(dump).map(({ sector, first, count }) => `${sector === null ? t(`${dump.card.unit}s`) : `${t('sector')} ${sector}`}\n${Array.from({ length: count }, (_, i) => `${String(unitNumber(dump, first + i)).padStart(4)}  ${hexRange(dump, (first + i) * size, (first + i + 1) * size)}`).join('\n')}`).join('\n\n');
    return `<!DOCTYPE html>
<html lang="${escape(t('report.lang'))}"><head><meta charset="utf-8"><title>${escape(`${t('report.title')} – ${dump.name}`)}</title><style>${STYLE}</style></head><body>
<h1>${escape(t('report.title'))}</h1>
<table><tbody>${facts.map(([name, value]) => `<tr><th>${escape(name)}</th><td class="mono">${escape(value)}</td></tr>`).join('')}</tbody></table>
<h2>${escape(t('audit.title'))}</h2>
<table><tbody>${findings.map(({ id, severity, sectors, vars }) => `<tr><td class="${severity}">${escape(t(`audit.severity.${severity}`))}</td><td><strong>${escape(t(`audit.${id}.title`, vars))}</strong><br>${escape(t(`audit.${id}.text`, vars))}${sectors?.length ? `<br>${escape(t('audit.sectors', { list: sectors.join(', ') }))}` : ''}</td></tr>`).join('')}</tbody></table>
<h2>${escape(t('report.fields'))}</h2>
${table([t('report.place'), t('structure.name'), t('structure.type'), t('report.value'), t('report.trust')], listFields(program).filter(({ source, refs }) => source !== 'spec' || refs.length).map((field) => [place(field.start), field.name, t(`structure.types.${field.type}`), readField(dump, field)?.text ?? '--', field.source === 'user' ? t('report.user') : t(`structure.trust.${field.trust}`)]))}
${markers.length ? `<h2>${escape(t('marker.title'))}</h2>${table([t('report.place'), t('structure.name'), t('report.value')], markers.map(({ start, end, label }) => [`${place(start)} … ${place(end - 1)}`, label, hexRange(dump, start, end)]))}` : ''}
<h2>${escape(t('nav.structure'))}</h2><pre>${escape(codeText(decompile(dump, program)))}</pre>
<h2>${escape(t('report.bytes'))}</h2><pre>${escape(bytes)}</pre>
</body></html>
`;
}
