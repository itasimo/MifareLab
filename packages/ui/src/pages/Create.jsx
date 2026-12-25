import { useMemo } from 'react';
import { ActionBar } from '../components/ActionBar';
import Icon from '../components/Icon';
import { hexRange } from '@mifarelab/core/bytes';
import { RECORD_KINDS, REQUIRED, TAGS, WIFI_SECURITY, createTag, findProblem, findRoom, sizeOf, writeMessage } from '@mifarelab/core/ndefWrite';
import { useApp } from '../state/useApp';
import { useStage } from '../state/useStage';

const INPUT = 'w-full rounded-md border border-line bg-surface px-2 py-1';
const ICONS = { link: 'link', text: 'text', wifi: 'wifi', contact: 'card', phone: 'phone', sms: 'tag', email: 'file', place: 'target', app: 'grid' };
const PLACEHOLDERS = { url: 'https://example.com', language: 'it', number: '+39 …', to: 'name@example.com', latitude: '45.4642', longitude: '9.1900', package: 'com.example.app', website: 'https://example.com' };
let nextId = 1;
const blank = (kind) => ({ id: nextId++, kind, ...(kind === 'wifi' && { security: 'wpa2' }) });

/** Forms for the content of an NFC tag, written into a new dump or into the open one. */
export default function Create({ onNavigate }) {
    const { t, dumps: [main], openDumps, editDump, attempt, showInfo } = useApp();
    const [records, setRecords] = useStage('records', () => [blank('link')]);
    const [target, setTarget] = useStage('target', 'ntag213'); // A card to create, or 'open' for the open dump
    const spot = useMemo(() => (main ? findRoom(main) : null), [main]);
    const isOpen = target === 'open' && spot;
    const tag = TAGS.find(({ id }) => id === target) ?? TAGS[0];
    const room = isOpen ? spot.room : tag.room;
    const problems = records.map(findProblem);
    const ready = records.filter((_, i) => !problems[i]);
    const size = ready.length ? sizeOf(ready) : 0;
    const canWrite = records.length > 0 && ready.length === records.length && size <= room;
    const change = (id, part) => setRecords(records.map((record) => (record.id === id ? { ...record, ...part } : record)));
    const move = (index, by) => setRecords(records.map((record, i) => (i === index ? records[index + by] : i === index + by ? records[index] : record)));
    const preview = useMemo(() => {
        try {
            const dump = canWrite ? createTag(isOpen ? 'ntag216' : tag.id, records) : null;
            const start = dump?.card.keyed ? 64 : 16;
            return dump ? hexRange(dump, start, start + Math.min(size, 48)) : '';
        } catch {
            return '';
        }
    }, [canWrite, isOpen, tag, records, size]);
    const write = () => attempt(() => {
        if (isOpen) {
            editDump(writeMessage(main, records), { kind: 'ndef' });
            showInfo('create.written');
        } else openDumps([{ ...createTag(tag.id, records), name: `${tag.id}-ndef.bin`, format: 'bin' }], false, 'content');
        if (isOpen) onNavigate('content');
    });
    return (
        <div className="flex h-full flex-col">
            <ActionBar text={t('create.intro')} data-tour="create-bar">
                <select className="rounded-md border border-line bg-surface px-2 py-0.5" aria-label={t('create.target')} value={isOpen ? 'open' : tag.id} onChange={(event) => setTarget(event.target.value)}>
                    {spot && <option value="open">{t('create.openFile', { name: main.name })}</option>}
                    {TAGS.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
                <button className="button active flex items-center gap-1.5 whitespace-nowrap" disabled={!canWrite} onClick={write}><Icon name="pencil" className="h-4 w-4" />{t(isOpen ? 'create.write' : 'create.make')}</button>
            </ActionBar>
            <div className="min-h-0 flex-1 overflow-auto p-5">
                <div className="mx-auto flex max-w-4xl flex-col gap-4">
                    <div data-tour="create-room">
                        <div className="flex justify-between"><span>{t('create.room')}</span><span className={size > room ? 'text-danger' : 'text-muted'}>{t('create.used', { size, room })}</span></div>
                        <div className="h-2 overflow-hidden rounded-full bg-raised" role="meter" aria-label={t('create.room')} aria-valuemin={0} aria-valuemax={room} aria-valuenow={Math.min(size, room)}><div className={`h-full ${size > room ? 'bg-danger' : 'bg-accent'}`} style={{ width: `${Math.min(100, (size / room) * 100)}%` }} /></div>
                        {size > room && <p className="text-danger">{t('create.tooLong')}</p>}
                        {main && !spot && <p className="text-sm text-muted">{t('create.notReady', { name: main.name })}</p>}
                    </div>
                    <ul className="flex flex-col gap-3">
                        {records.map((record, i) => (
                            <li key={record.id} data-tour={`record-${record.kind}`} className="rounded-lg border border-line p-3">
                                <div className="mb-2 flex items-center gap-2 font-bold"><Icon name={ICONS[record.kind]} className="h-5 w-5 text-accent" />{t(`create.kind.${record.kind}`)}
                                    <span className="ml-auto flex font-normal">
                                        {i > 0 && <button className="button" aria-label={t('create.up')} title={t('create.up')} onClick={() => move(i, -1)}>↑</button>}
                                        {i < records.length - 1 && <button className="button" aria-label={t('create.down')} title={t('create.down')} onClick={() => move(i, 1)}>↓</button>}
                                        <button className="button" aria-label={t('create.remove')} title={t('create.remove')} onClick={() => setRecords(records.filter(({ id }) => id !== record.id))}><Icon name="trash" className="h-4 w-4" /></button>
                                    </span>
                                </div>
                                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                                    {RECORD_KINDS[record.kind].filter((name) => !(name === 'password' && record.security === 'open')).map((name) => (
                                        <label key={name} className={`text-sm text-muted ${name === 'text' || name === 'url' ? 'col-span-2' : ''}`}>{t(`create.field.${name}`)}{REQUIRED[record.kind].includes(name) && ' *'}
                                            {name === 'security' ? <select className={`${INPUT} text-base text-ink`} value={record.security} onChange={(event) => change(record.id, { security: event.target.value })}>{Object.keys(WIFI_SECURITY).map((id) => <option key={id} value={id}>{t(`create.security.${id}`)}</option>)}</select>
                                                : name === 'text' ? <textarea rows={2} className={`${INPUT} text-base text-ink`} value={record.text ?? ''} onChange={(event) => change(record.id, { text: event.target.value })} />
                                                    : <input className={`${INPUT} text-base text-ink ${problems[i] === name && record[name] ? 'border-danger!' : ''}`} placeholder={PLACEHOLDERS[name]} spellCheck={false} value={record[name] ?? ''} onChange={(event) => change(record.id, { [name]: event.target.value })} />}
                                        </label>
                                    ))}
                                </div>
                                {problems[i] && record[problems[i]] && <p className="mt-1 text-sm text-danger">{t(`create.wrong.${problems[i]}`)}</p>}
                            </li>
                        ))}
                    </ul>
                    <div data-tour="create-add" className="flex flex-wrap items-center gap-1.5"><span className="mr-1 text-muted">{t('create.add')}</span>{Object.keys(RECORD_KINDS).map((kind) => <button key={kind} className="button flex items-center gap-1.5 border border-line" onClick={() => setRecords([...records, blank(kind)])}><Icon name={ICONS[kind]} className="h-4 w-4" />{t(`create.kind.${kind}`)}</button>)}</div>
                    {preview && <p className="break-words text-muted"><span className="block text-sm">{t('create.preview')}</span><span className="byte p-0! select-text">{preview}{size > 48 && ' …'}</span></p>}
                    <p className="text-sm text-muted">{t('create.uid')}</p>
                </div>
            </div>
        </div>
    );
}
