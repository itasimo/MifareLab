import { useEffect } from 'react';
import { isKnown, toHex } from '@mifarelab/core/bytes';
import { blocksIn, firstBlockOf, isTrailer, sectorOfBlock } from '@mifarelab/core/classic';
import { describeField, fieldLabel } from '@mifarelab/core/details';
import { getAccess, getFields, unitCount, unitNumber, unitSize } from '@mifarelab/core/dump';
import { clusterKey } from '@mifarelab/core/mad';
import { RELATED, placeOfUnit, topicOfField, topicOfUnit } from '../guide';
import { useApp } from '../state/useApp';
import { Panel } from './Resizer';
import { AsciiBytes, HexBytes } from './Bytes';
import { AccessTable, Details } from './FieldPopup';
import Icon from './Icon';
import TopicArticle, { Related, TopicPart } from './TopicArticle';

/** Side panel that explains a topic, or a block of the open dump. */
export default function GuidePanel() {
    const { t, dumps: [main], guide, openGuide, showGuide, backGuide, closeGuide } = useApp();
    // While it is open, it follows what is clicked on the page.
    useEffect(() => {
        const follow = ({ target }) => {
            const byte = (target.closest('main [data-byte]') ?? target.closest('main :is(.row, tr)')?.querySelector('[data-byte]'))?.dataset.byte;
            if (main && byte !== undefined) showGuide({ unit: Math.floor(byte / unitSize(main)) });
        };
        window.addEventListener('click', follow);
        return () => window.removeEventListener('click', follow);
    }, [main, showGuide]);
    const target = guide.at(-1);
    const openTopic = (topic) => openGuide({ topic });
    const isBlock = target.unit !== undefined && main && target.unit < unitCount(main);
    const topic = target.topic ?? 'dump';
    return (
        <Panel as="aside" id="side" edge="left" min={240} reserve={320} className="side-panel shrink-0 border-l border-line w-96" inner="flex-col" aria-label={t('nav.guide')}>
            <div className="flex items-center gap-1 border-b border-line p-2">
                {guide.length > 1 && <button className="button" aria-label={t('guide.back')} title={t('guide.back')} onClick={backGuide}><Icon name="back" /></button>}
                <Icon name="book" className="ml-1 h-5 w-5 text-accent" />
                <h2 className="ml-1 text-lg font-bold">{isBlock ? unitName(t, main, target.unit) : t(`topic.${topic}.title`)}</h2>
                <button className="button ml-auto" aria-label={t('guide.close')} title={t('guide.close')} onClick={closeGuide}><Icon name="close" /></button>
            </div>
            <div key={guide.length + JSON.stringify(target)} className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4 select-text">
                {isBlock ? <BlockGuide dump={main} unit={target.unit} onOpen={openTopic} /> : <TopicArticle topic={topic} onOpen={openTopic} />}
            </div>
        </Panel>
    );
}

const unitName = (t, dump, unit) => t(`guide.${dump.card.unit}`, { unit: unitNumber(dump, unit) });

function BlockGuide({ dump, unit, onOpen }) {
    const { t, showGuide } = useApp();
    const topic = topicOfUnit(dump, unit);
    const place = placeOfUnit(dump, unit);
    const classic = dump.card.keyed;
    const sector = classic ? sectorOfBlock(unit) : null;
    const step = (by, label, icon) => (
        <button className="button" aria-label={t(label)} title={t(label)} disabled={unit + by < 0 || unit + by >= unitCount(dump)} onClick={() => showGuide({ unit: unit + by })}><Icon name={icon} /></button>
    );
    return (
        <>
            <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                    <p className="text-lg font-bold">{t(`topic.${topic}.title`)}</p>
                    {classic && <p className="text-muted">{t('guide.position', { sector, index: unit - firstBlockOf(sector) + 1, count: blocksIn(sector) })}</p>}
                </div>
                {step(-1, 'guide.previous', 'back')}
                {step(1, 'guide.next', 'next')}
            </div>
            {place && (
                <p className="flex items-center gap-2">
                    <span>{t(`guide.belongs.${place.kind}`, place.aid && { aid: toHex(place.aid >> 8) + toHex(place.aid & 255), name: clusterName(t, place.aid) })}</span>
                    <button className="info" aria-label={t('guide.about', { name: t(`topic.${place.topic}.title`) })} onClick={() => onOpen(place.topic)} />
                </p>
            )}
            <TopicPart topic={topic} part="what" />
            <TopicPart topic={topic} part="defines" />
            <section>
                <h3 className="mb-1 text-sm font-bold text-accent">{t('guide.fields')}</h3>
                <Fields dump={dump} unit={unit} blockTopic={topic} onOpen={onOpen} />
            </section>
            {classic && isTrailer(unit) && <SectorRules dump={dump} sector={sector} />}
            <TopicPart topic={topic} part="detail" />
            <TopicPart topic={topic} part="note" />
            <Related topics={[...new Set([...(classic ? ['sector'] : []), ...RELATED[topic]])]} onOpen={onOpen} />
        </>
    );
}

function clusterName(t, aid) {
    const key = `mad.cluster.${clusterKey(aid)}`;
    const name = t(key);
    return name === key ? t('mad.cluster.creserved') : name;
}

/** Fields of the block, or only those of some kinds, with their bytes and what they mean here. */
export function Fields({ dump, unit, kinds = [], blockTopic, onOpen }) {
    const { t } = useApp();
    const base = unit * unitSize(dump);
    const seen = new Set();
    return (
        <ul className="flex flex-col gap-3">
            {getFields(dump, unit).filter(({ kind }) => !kinds.length || kinds.includes(kind)).map(({ kind, start, end }) => {
                const topic = kind === 'data' ? dump.card.dataTopic : topicOfField(kind);
                const first = !seen.has(kind);
                seen.add(kind);
                const from = start - base;
                const to = end - base - 1;
                const read = isKnown(dump.known, start, end);
                const isData = kind === 'data';
                const lines = describeField(dump, unit, kind);
                return (
                    <li key={start} className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                            <span className="font-bold">{t(`field.${fieldLabel(dump, kind)}`)}</span>
                            <span className="text-sm text-muted">{t(from === to ? 'guide.byte' : 'guide.bytes', { start: from, end: to })}</span>
                            {first && topic !== blockTopic && <button className="info" aria-label={t('guide.about', { name: t(`field.${kind}`) })} onClick={() => onOpen(topic)} />}
                        </div>
                        <span className="field w-fit max-w-full flex-wrap" data-kind={kind}><HexBytes dump={dump} start={start} end={end} byteProps={() => ({ 'data-byte': undefined })} /></span>
                        {isData && read && !dump.bytes.subarray(start, end).every((byte) => byte === 0) && <AsciiBytes dump={dump} start={start} end={end} />}
                        {isData && read && dump.bytes.subarray(start, end).every((byte) => byte === 0) && <p className="text-muted">{t('guide.empty')}</p>}
                        {!read && <p className="text-muted">{t('guide.unread')}</p>}
                        {first && (lines.length ? <Details lines={lines} /> : topic !== blockTopic && <p>{t(`topic.${topic}.what`)}</p>)}
                    </li>
                );
            })}
        </ul>
    );
}

function SectorRules({ dump, sector }) {
    const { t } = useApp();
    const access = getAccess(dump, sector);
    if (!access) return null;
    return (
        <section>
            <h3 className="mb-1 text-sm font-bold text-accent">{t('guide.rules')}</h3>
            {access.valid ? <div className="text-sm"><AccessTable groups={access.groups} first={firstBlockOf(sector)} count={blocksIn(sector)} keys="AB" compact /></div> : <p className="text-danger">{t('access.invalid')}</p>}
        </section>
    );
}
