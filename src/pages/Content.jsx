import { useMemo } from 'react';
import { Details } from '../components/FieldPopup';
import Icon from '../components/Icon';
import InfoButton from '../components/InfoButton';
import { toHex } from '../core/bytes';
import { describeField, fieldLabel } from '../core/details';
import { getFields } from '../core/dump';
import { collectKeys, getSectorKeys, serializeKeys } from '../core/keys';
import { clusterKey, decodeCardHolder, decodeMad, isPublisherAllowed } from '../core/mad';
import { decodeNdef } from '../core/ndef';
import { configPages, lockPages } from '../core/ultralight';
import { topicOfField } from '../guide';
import { useApp } from '../state/useApp';

/** What the card holds, decoded: its settings, NDEF data, application directory and keys. */
export default function Content({ dump }) {
    const classic = dump.family === 'classic';
    return (
        <div className="h-full overflow-auto p-5">
            <div className="mx-auto flex max-w-4xl flex-col gap-8">
                <CardSettings dump={dump} />
                <Ndef dump={dump} />
                {classic && <Mad dump={dump} />}
                {classic && <Keys dump={dump} />}
            </div>
        </div>
    );
}

function Topic({ title, icon, topic, children }) {
    return <section className="flex flex-col gap-2"><h2 className="flex items-center gap-2 text-xl font-bold"><Icon name={icon} className="h-6 w-6 text-accent" />{title}<InfoButton topic={topic} /></h2>{children}</section>;
}

/** Label on the left, text on the right. */
const Entry = ({ label, icon, topic, children }) => (
    <div className="flex gap-4 border-b border-line py-1.5 last:border-0">
        <dt className="flex w-52 shrink-0 items-start gap-2 text-muted">{icon && <Icon name={icon} className="mt-0.5 h-4 w-4" />}<span>{label}</span>{topic && <InfoButton topic={topic} />}</dt>
        <dd className="min-w-0 flex-1 break-words whitespace-pre-wrap select-text *:max-w-none">{children}</dd>
    </div>
);

function CardSettings({ dump }) {
    const { t } = useApp();
    const pages = dump.family === 'classic' ? [0] : [0, ...lockPages(dump), 3, ...configPages(dump)];
    const counterPage = dump.card.areas?.find(([, , kind]) => kind === 'counter')?.[0];
    if (counterPage) pages.push(counterPage);
    const entries = pages.flatMap((page) => {
        const kinds = page * 4 < dump.bytes.length ? getFields(dump, page).map(({ kind }) => kind) : [];
        return [...new Set(kinds)].map((kind) => ({ page, kind, lines: describeField(dump, page, kind) }));
    }).filter(({ kind, lines }) => lines.length && !['bcc', 'reserved'].includes(kind));
    return (
        <Topic title={t('content.card')} icon="card" topic={dump.family === 'classic' ? 'manufacturer' : dump.card.ntag ? 'ntag' : 'ultralight'}>
            <dl>
                {entries.map(({ page, kind, lines }) => (
                    <Entry key={`${page}${kind}`} label={`${t(`field.${fieldLabel(dump, kind)}`)}${dump.family === 'classic' ? '' : `, ${t('content.page', { page })}`}`} topic={topicOfField(kind)}>
                        <Details lines={lines} />
                    </Entry>
                ))}
                {dump.meta.counters?.map(({ value }, index) => <Entry key={index} label={t('content.counter', { index })}>{value}</Entry>)}
            </dl>
        </Topic>
    );
}

function Ndef({ dump }) {
    const { t } = useApp();
    const ndef = useMemo(() => decodeNdef(dump), [dump]);
    return (
        <Topic title="NDEF" icon="phone" topic="ndef">
            {!ndef && <p className="text-muted">{t('content.noNdef')}</p>}
            {ndef?.problem && <p className="text-danger">{t(`ndef.problem.${ndef.problem}`)}</p>}
            {ndef?.state && <p className="text-muted">{t(`ndef.state.${ndef.state}`)}</p>}
            {ndef && <Records records={ndef.records} />}
        </Topic>
    );
}

const RECORD_ICONS = { uri: 'link', text: 'text', wifi: 'wifi', poster: 'bookmark', app: 'phone', invalid: 'warning' };

/** Text comes from the card, so links are shown but cannot be clicked. */
function Records({ records }) {
    const { t } = useApp();
    return (
        <dl>
            {records.map((record, i) => (
                <Entry key={i} label={t(`ndef.kind.${record.kind}`) + (record.language ? ` (${record.language})` : '')} icon={RECORD_ICONS[record.kind] ?? 'file'}>
                    {record.kind === 'invalid' && <p className="text-danger">{t('ndef.invalidHint')}</p>}
                    {record.action && <p>{t(`ndef.action.${record.action}`)}</p>}
                    {record.size !== undefined && <p>{t('ndef.bytes', { size: record.size })}</p>}
                    {record.type && <p className="text-muted">{record.type}</p>}
                    {record.text !== undefined && <p>{record.text}</p>}
                    {record.payload?.length > 0 && <p>{Array.from(record.payload, toHex).join(' ')}</p>}
                    {record.networks?.map(({ ssid, key, authentication, encryption }) => (
                        <div key={ssid}><p>{ssid}</p><p>{t('ndef.password')}: {key || '–'}</p><p>{t('ndef.security')}: {authentication}, {encryption}</p></div>
                    ))}
                    {record.records && <Records records={record.records} />}
                </Entry>
            ))}
        </dl>
    );
}

function Mad({ dump }) {
    const { t } = useApp();
    const mad = useMemo(() => decodeMad(dump), [dump]);
    if (!mad) return <Topic title={t('mad.title')} icon="rows" topic="mad"><p className="text-muted">{t('content.noMad')}</p></Topic>;
    const holder = decodeCardHolder(dump, mad);
    const cluster = (aid) => {
        const key = `mad.cluster.${clusterKey(aid)}`;
        const name = t(key);
        return name === key ? t('mad.cluster.creserved') : name;
    };
    return (
        <Topic title={t('mad.title')} icon="rows" topic="mad">
            <p>
                {t('mad.version', { version: mad.version })}, {t(`detail.${mad.multi ? 'madMulti' : 'madMono'}`)}
                {mad.crcValid.map((valid, i) => <span key={i} className={`ml-3 ${valid ? 'text-muted' : 'text-danger'}`}>{t('sector')} {i * 16}: {t(valid ? 'mad.crcOk' : 'mad.crcBad')}</span>)}
            </p>
            {mad.publisher > 0 && <p className={isPublisherAllowed(mad.publisher) ? '' : 'text-danger'}>{t(isPublisherAllowed(mad.publisher) ? 'mad.publisher' : 'mad.publisherBad', { sector: mad.publisher })}</p>}
            {holder.length > 0 && <dl>{holder.map(({ field, text }, i) => <Entry key={i} label={t(`mad.holder.${field}`)}>{text}</Entry>)}</dl>}
            <Table head={[t('sector'), t('mad.application'), t('mad.group')]}>
                {mad.sectors.map(({ sector, aid, status }) => (
                    <tr key={sector} className={status === 'free' ? 'text-muted' : ''}>
                        <td>{sector}</td>
                        <td>{toHex(aid >> 8)}{toHex(aid & 255)}</td>
                        <td>{status ? t(`mad.status.${status}`) : cluster(aid)}</td>
                    </tr>
                ))}
            </Table>
        </Topic>
    );
}

function Keys({ dump }) {
    const { t, dumps, saveText } = useApp();
    const keys = collectKeys(dumps);
    return (
        <Topic title={t('content.keys')} icon="key" topic="keys">
            <p className="text-muted">{t('content.keysHint')}</p>
            <div><button className="button active flex items-center gap-2" disabled={!keys.length} onClick={() => saveText('mifarelab-keys.dic', serializeKeys(keys))}><Icon name="save" className="h-4 w-4" />{t('content.saveKeys', { count: keys.length })}</button></div>
            <Table head={[t('sector'), t('field.keyA'), t('field.keyB')]}>
                {getSectorKeys(dump).map(({ sector, keyA, keyB, keyBIsData }) => (
                    <tr key={sector}>
                        <td>{sector}</td>
                        <td>{keyA ?? '--'}</td>
                        <td className={keyBIsData ? 'text-muted' : ''}>{keyB ?? '--'}{keyB && keyBIsData && ` (${t('content.keyData')})`}</td>
                    </tr>
                ))}
            </Table>
        </Topic>
    );
}

const Table = ({ head, children }) => (
    <table className="w-fit select-text [&_td]:py-0.5 [&_td]:pr-10">
        <thead><tr>{head.map((text) => <th key={text} className="pr-10 text-left font-normal text-muted">{text}</th>)}</tr></thead>
        <tbody>{children}</tbody>
    </table>
);
