import { useMemo } from 'react';
import { TYPES, readField } from '@mifarelab/core/decoders';
import { placeOfByte } from '@mifarelab/core/dump';
import { findHypotheses, parseFacts } from '@mifarelab/core/hypotheses';
import Icon from '../Icon';
import { overlap } from '@mifarelab/core/structure';
import { useApp } from '../../state/useApp';
import { useStage } from '../../state/useStage';

const MAX_SHOWN = 40;
const NAMES = { amount: 'credit', time: 'time', date: 'date', number: 'number', text: 'label', link: 'link' };

/** Cards keep time in UTC or as shown on the clock: tries both, and keeps the better of two equal ideas. */
function search(dump, siblings, facts) {
    const best = new Map();
    for (const options of [undefined, { offset: 0 }]) {
        for (const result of findHypotheses(dump, siblings, facts, options)) {
            const key = [result.fact.raw, result.start, result.end, result.type, result.bits].join();
            if (!(best.get(key)?.score >= result.score)) best.set(key, result);
        }
    }
    return [...best.values()].sort((a, b) => b.score - a.score).slice(0, MAX_SHOWN);
}

/** What the user remembers of the card, turned into fields that could hold it. */
export default function HypothesisTool({ dump, analysis, onSelect }) {
    const { t, attempt } = useApp();
    const { siblings, setField, program: { fields } } = analysis;
    const [sentence, setSentence] = useStage('sentence', '');
    const facts = useMemo(() => parseFacts(sentence), [sentence]);
    const found = useMemo(() => (facts.length ? search(dump, siblings, facts) : []), [dump, siblings, facts]);
    const define = ({ fact, start, end, type, bits, scale, unit }) => attempt(() => {
        const base = NAMES[fact.kind];
        let name = base;
        for (let i = 2; fields.some((field) => field.name === name && !overlap(field, { start, end })); i++) name = `${base}_${i}`;
        setField({ start, end, type, name, ...(bits && { bits }), ...(scale && { scale }), ...(unit && { unit }) });
        onSelect({ start, end, field: bits ? `${start}.${bits[0]}` : `${start}` });
    });
    const show = (result, number) => {
        const definition = TYPES[result.type];
        if (number === undefined) return readField(dump, result)?.text ?? '';
        if (result.scale) return (number / result.scale).toFixed(2);
        return definition.text ? definition.text(number) : String(number);
    };
    return (
        <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
                <input className="min-w-60 flex-1 rounded-md border border-line bg-surface px-2 py-0.5" aria-label={t('hypo.label')} placeholder={t('hypo.placeholder')} value={sentence} onChange={(event) => setSentence(event.target.value)} />
                {facts.map((fact, i) => <span key={i} className="chip"><span className="text-muted">{t(`hypo.fact.${fact.kind}`)}</span> {fact.raw}</span>)}
            </div>
            <p className="text-sm text-muted" role="status">{!sentence.trim() ? t('hypo.hint') : !facts.length ? t('hypo.noFacts') : !found.length ? t('hypo.nothing') : t(siblings.length > 1 ? 'hypo.count' : 'hypo.countSingle', { count: found.length })}</p>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(26rem,100%),1fr))] gap-x-3 gap-y-0.5">
                {found.map((result, i) => (
                    <li key={i} className="flex items-center gap-1">
                        <button className="reading min-w-0" onClick={() => onSelect({ start: result.start, end: result.end })}>
                            <span className="hypothesis w-16 shrink-0" data-strength={result.strength}>{t(`hypo.strength.${result.strength}`)}</span>
                            <span className="w-14 shrink-0 text-muted">{placeOfByte(dump, result.start)}</span>
                            <span className="shrink-0 font-bold max-phone:min-w-0 max-phone:shrink max-phone:truncate">{result.before === undefined ? show(result) : `${show(result, result.before)} → ${show(result, result.after)}`}</span>
                            <span className="truncate text-muted max-phone:hidden" title={t(`hypo.why.${result.why}`)}>{t(`hypo.why.${result.why}`)}</span>
                        </button>
                        <button className="button shrink-0 py-0!" aria-label={t('checksum.apply')} title={t('checksum.apply')} onClick={() => define(result)}><Icon name="plus" className="h-5 w-5 sm:hidden" /><span className="max-phone:hidden">{t('checksum.apply')}</span></button>
                    </li>
                ))}
            </ul>
        </div>
    );
}
