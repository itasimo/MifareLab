import { CARDS } from '@mifarelab/core/cards';
import { toHex } from '@mifarelab/core/bytes';
import { FORMATS } from '@mifarelab/core/formats';
import { LAYOUTS, RELATED, TOPICS, topicOfField } from '../guide';
import { useApp } from '../state/useApp';

const COLORED = ['uid', 'bcc', 'sak', 'atqa', 'loadMod', 'keyA', 'access', 'userByte', 'keyB', 'value', 'address', 'lock', 'otp', 'cc', 'config', 'counter', 'pwd', 'pack', 'key', 'stOtp', 'stCounter', 'stLock', 'chipId'];

/** Explanation of a guide topic. `onOpen` shows another topic. */
export default function TopicArticle({ topic, onOpen }) {
    const { t } = useApp();
    const Extra = EXTRAS[topic];
    return (
        <>
            {['what', 'defines', 'detail', 'note'].map((part) => <TopicPart key={part} topic={topic} part={part} />)}
            {LAYOUTS[topic] && <Part title={t('guide.layout')}><Layout fields={LAYOUTS[topic]} onOpen={onOpen} current={topic} /></Part>}
            {Extra && <Extra />}
            <Related topics={RELATED[topic]} onOpen={onOpen} />
        </>
    );
}

export function Part({ title, note, children }) {
    return (
        <section className={note ? 'rounded-lg border-l-4 border-accent bg-surface px-3 py-2' : ''}>
            <h3 className="mb-0.5 text-sm font-bold text-accent">{title}</h3>
            {children}
        </section>
    );
}

/** One of the texts of a topic, when it has it. */
export function TopicPart({ topic, part }) {
    const { t } = useApp();
    const key = `topic.${topic}.${part}`;
    const text = t(key);
    return text === key ? null : <Part title={t(`guide.${part}`)} note={part === 'note'}><p>{text}</p></Part>;
}

export function Related({ topics, onOpen }) {
    const { t } = useApp();
    return (
        <Part title={t('guide.related')}>
            <div className="mt-1 flex flex-wrap gap-2">
                {topics.map((id) => <button key={id} className="button border border-line" onClick={() => onOpen(id)}>{t(`topic.${id}.title`)}</button>)}
            </div>
        </Part>
    );
}

/** Which bytes hold what. */
function Layout({ fields, onOpen, current }) {
    const { t } = useApp();
    return (
        <ul className="mt-1 flex flex-col gap-1">
            {fields.map(([kind, start, end]) => {
                const topic = topicOfField(kind);
                const name = t(`field.${kind}`);
                return (
                    <li key={start} className="flex gap-3">
                        <span className="field w-16 justify-center" data-kind={kind === 'nuid' ? 'uid' : kind}>{start === end ? start : `${start}–${end}`}</span>
                        {topic !== current && TOPICS.includes(topic) ? <button className="underline decoration-line underline-offset-4 hover:decoration-accent" onClick={() => onOpen(topic)}>{name}</button> : <span>{name}</span>}
                    </li>
                );
            })}
        </ul>
    );
}

function CardTable() {
    const { t } = useApp();
    const rows = CARDS.map((card) => [card, card.memoryUnits(card)]).map(([{ id, name, unit, unitSize, sectors, sak, atqa }, units]) => [
        id, name, units * unitSize, t(`guide.table.${sectors ? 'sector' : unit}s`, { count: sectors ?? units }),
        sak?.map(toHex).join('/') ?? '–', atqa ? `00 ${toHex(atqa)}` : '–',
    ]);
    return (
        <div className="overflow-x-auto">
            <table className="[&_td]:py-0.5 [&_td]:pr-4 [&_td]:whitespace-nowrap">
                <thead><tr>{[t('guide.table.card'), t('guide.table.size'), t('guide.table.structure'), 'SAK', 'ATQA'].map((text) => <th key={text} className="pr-4 text-left font-normal text-muted">{text}</th>)}</tr></thead>
                <tbody>{rows.map(([id, ...cells]) => <tr key={id} className="border-t border-line">{cells.map((cell, i) => <td key={i}>{cell}</td>)}</tr>)}</tbody>
            </table>
        </div>
    );
}

function FormatList() {
    return <ul>{FORMATS.map(({ id, name, extensions }) => <li key={id}>{name} <span className="text-muted">{extensions.map((ext) => `.${ext}`).join(' ')}</span></li>)}</ul>;
}

function ColorList() {
    const { t } = useApp();
    return <div className="flex flex-wrap gap-2">{COLORED.map((kind) => <span key={kind} className="field px-2" data-kind={kind}>{t(`field.${kind}`)}</span>)}</div>;
}

const EXTRAS = { cards: CardTable, formats: FormatList, colors: ColorList };
