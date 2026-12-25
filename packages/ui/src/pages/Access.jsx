import { useState } from 'react';
import { AccessNotes, KeyBadges } from '../components/FieldPopup';
import Icon from '../components/Icon';
import InfoButton from '../components/InfoButton';
import { parseHex, toHex } from '@mifarelab/core/bytes';
import { CONDITIONS, decodeAccess, encodeAccess, permissions } from '@mifarelab/core/classic';
import { getAccess } from '@mifarelab/core/dump';
import { setAccess } from '@mifarelab/core/edit';
import { controlsOf } from '@mifarelab/core/controls';
import { permissionTable } from '@mifarelab/core/rules';
import { useApp } from '../state/useApp';
import { useStage } from '../state/useStage';

const FACTORY = ['000', '000', '000', '001'];
const DATA_OPERATIONS = ['read', 'write', 'increment', 'decrement'];
/** Operations on the trailer as [rule, field, label]. */
const TRAILER_OPERATIONS = [['keyAWrite', 'keyA', 'writeField'], ['accessRead', 'access', 'readField'], ['accessWrite', 'access', 'writeField'], ['keyBRead', 'keyB', 'readField'], ['keyBWrite', 'keyB', 'writeField']];
const format = (groups) => encodeAccess(groups).map(toHex).join(' ');

/** Who may do what on the open card, and the tools to change it. */
export default function Access() {
    const { dumps: [main] } = useApp();
    const [groups, setGroups] = useStage('groups', FACTORY);
    const [text, setText] = useStage('text', format(FACTORY));
    const [sector, setSector] = useStage('sector', 0);
    const calculator = { groups, setGroups, text, setText, sector, setSector };
    const edit = (chosen) => {
        const { groups: stored } = getAccess(main, chosen);
        setSector(chosen);
        setGroups(stored);
        setText(format(stored));
        document.querySelector('[data-tour="access-bar"]')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    };
    return (
        <div className="h-full overflow-auto p-5 [scrollbar-gutter:stable] max-phone:p-3">
            <div className="mx-auto flex max-w-4xl flex-col gap-6 max-phone:gap-4">
                {main && <PermissionTable dump={main} onEdit={edit} />}
                {!main || main.card.keyed ? <Calculator {...calculator} /> : <CardControls dump={main} />}
            </div>
        </div>
    );
}

/** Access bits calculator: choose what each key may do, or type the bytes. */
function Calculator({ groups, setGroups, text, setText, sector, setSector }) {
    const { t, dumps: [main], editDump, showInfo } = useApp();
    const [invalid, setInvalid] = useState(false);

    const choose = (next) => {
        setGroups(next);
        setText(format(next));
        setInvalid(false);
    };
    const type = (value) => {
        setText(value);
        let decoded = null;
        try {
            const { bytes, known } = parseHex(value);
            if (bytes.length === 3 && !known.includes(0)) decoded = decodeAccess(...bytes);
        } catch { /* Incomplete while typing */ }
        setInvalid(!decoded?.valid);
        if (decoded?.valid) setGroups(decoded.groups);
    };
    const set = (group, condition) => choose(groups.map((old, i) => (i === group ? condition : old)));
    const stored = main?.card.keyed ? getAccess(main, Math.min(sector, main.card.sectors - 1)) : null;

    return (
        <>
                <div data-tour="access-bar" className="flex flex-wrap items-end gap-6 max-phone:gap-3">
                    <label className="flex flex-col gap-1">
                        <span className="text-muted">{t('access.bytes')}</span>
                        <input className="w-44 rounded-md border border-line bg-surface px-3 py-1.5 text-xl" value={text} maxLength={11} spellCheck={false} aria-invalid={invalid} onChange={(event) => type(event.target.value)} />
                    </label>
                    {main?.card.keyed && (
                        <div data-tour="access-load" className="flex flex-wrap items-center gap-2 pb-1">
                            <label className="flex items-center gap-2">{t('sector')}
                                <select className="rounded-md border border-line bg-surface px-2 py-1" value={sector} onChange={(event) => setSector(Number(event.target.value))}>
                                    {Array.from({ length: main.card.sectors }, (_, i) => <option key={i}>{i}</option>)}
                                </select>
                            </label>
                            <button className="button flex items-center gap-1.5" disabled={!stored?.valid} onClick={() => choose(stored.groups)}><Icon name="download" className="h-4 w-4" />{t('access.load')}</button>
                            <button className="button flex items-center gap-1.5" disabled={invalid} onClick={() => { editDump(setAccess(main, sector, groups), { kind: 'access', vars: { sector } }); showInfo('access.applied', { sector }); }}><Icon name="pencil" className="h-4 w-4" />{t('access.apply')}</button>
                        </div>
                    )}
                </div>
                {/* Room for every note, so the tables stay still when a choice adds or removes one. */}
                <div className="-mt-2 min-h-36 [--notes:100%]">
                    {invalid && <p className="text-danger">{t('access.bytesInvalid')}</p>}
                    <AccessNotes groups={groups} manufacturer={main?.card.keyed && sector === 0} />
                </div>

                <Conditions tour="access-data" title={t('access.data')} topic="access" hint={t('access.large')} operations={DATA_OPERATIONS.map((id) => [id, t(`access.${id}`), t(`access.short.${id}`)])}
                    rules={(condition) => permissions(groups.with(0, condition), 0)}
                    columns={[0, 1, 2].map((group) => [group, `${t('access.block')} ${group}`])} groups={groups} onChange={set} />
                <Conditions tour="access-trailer" title={t('access.trailer')} topic="trailer" operations={TRAILER_OPERATIONS.map(([id, field, label]) => [id, t(`access.${label}`, { field: t(`field.${field}`) })])}
                    rules={(condition) => permissions(groups.with(3, condition), 3)}
                    columns={[[3, t('access.trailer')]]} groups={groups} onChange={set} />
        </>
    );
}

/** The eight conditions as rows, with a radio button per access group. */
function Conditions({ tour, title, topic, hint, operations, rules, columns, groups, onChange }) {
    const { t } = useApp();
    return (
        <section data-tour={tour} className="flex flex-col gap-2">
            <h2 className="flex items-center gap-2 text-xl font-bold">{title}<InfoButton topic={topic} /></h2>
            <div className="overflow-x-auto"><table className="[&_td]:px-1.5 max-phone:[&_td]:px-0.5 max-phone:[&_th]:max-w-21 max-phone:[&_th]:px-0.5 [&_td]:py-1 [&_td]:text-center [&_th]:max-w-34 [&_th]:px-1.5 [&_th]:text-sm [&_th]:pb-1 [&_th]:align-bottom [&_th]:font-normal [&_th]:text-muted">
                <thead>
                    <tr>
                        {columns.map(([group, label]) => <th key={group}>{label}</th>)}
                        <th>{t('access.condition')}</th>
                        {operations.map(([id, label, short]) => <th key={id}>{short ? <><span className="max-phone:hidden">{label}</span><abbr className="no-underline sm:hidden" title={label}>{short}</abbr></> : label}</th>)}
                    </tr>
                </thead>
                <tbody>
                    {CONDITIONS.map((condition) => {
                        const allowed = rules(condition);
                        return (
                            <tr key={condition} className="border-t border-line">
                                {columns.map(([group, label]) => (
                                    <td key={group}><input type="radio" name={`group${group}`} aria-label={`${label}: ${condition}`} checked={groups[group] === condition} onChange={() => onChange(group, condition)} /></td>
                                ))}
                                <td>{[...condition].join(' ')}</td>
                                {operations.map(([id]) => <td key={id}><KeyBadges allowed={allowed[id]} keys="AB" /></td>)}
                            </tr>
                        );
                    })}
                </tbody>
            </table></div>
            {hint && <p className="text-sm text-muted">{hint}</p>}
        </section>
    );
}

const range = ([first, last]) => (first === last ? `${first}` : `${first}–${last}`);

function Who({ allowed }) {
    const { t } = useApp();
    if (!allowed) return <span className="text-muted">–</span>;
    if (!allowed.length) return <span className="text-danger">{t('access.never')}</span>;
    if (allowed[0] === 'any' || allowed[0] === 'password') return <span className={allowed[0] === 'any' ? '' : 'text-accent'}>{t(`access.${allowed[0] === 'any' ? 'anyone' : 'afterLogin'}`)}</span>;
    return <KeyBadges allowed={allowed} keys="AB" />;
}

/** The rules of the whole card at a glance. */
function PermissionTable({ dump, onEdit }) {
    const { t } = useApp();
    const { keyed, unit } = dump.card;
    const rows = permissionTable(dump);
    const operations = keyed ? DATA_OPERATIONS : ['read', 'write'];
    if (!rows.length) return <p className="text-muted">{t('access.none')}</p>;
    return (
        <section data-tour="access-table" className="flex flex-col gap-2">
            <h2 className="flex items-center gap-2 text-xl font-bold">{t('access.who')}<InfoButton topic={dump.card.accessTopic} /></h2>
            <div className="overflow-x-auto"><table className="[&_td]:px-2 [&_td]:py-1 [&_th]:px-2 [&_th]:text-left [&_th]:text-sm [&_th]:font-normal [&_th]:text-muted max-phone:w-full max-phone:[&_td]:px-1 max-phone:[&_th]:px-1">
                <thead><tr>
                    {keyed && <th>{t('sector')}</th>}
                    <th>{t(unit === 'page' ? 'pages' : 'blocks')}</th>
                    {operations.map((id) => <th key={id}>{keyed ? <><span className="max-phone:hidden">{t(`access.${id === 'decrement' ? 'decrementOnly' : id}`)}</span><abbr className="no-underline sm:hidden" title={t(`access.${id}`)}>{t(`access.short.${id}`)}</abbr></> : t(`access.${id}`)}</th>)}
                    {keyed && <th />}
                </tr></thead>
                <tbody>{rows.map(({ sectors, first, last, trailer, state, ops, limit }, i) => {
                    const isStart = !sectors || rows[i - 1]?.sectors !== sectors;
                    return (
                        <tr key={i} className={isStart ? 'border-t border-line' : ''}>
                            {keyed && <td className="font-bold">{isStart && range(sectors)}</td>}
                            <td>{trailer ? t('access.trailerShort') : range([first, last])}</td>
                            {limit ? <><td>{t('access.anyone')}</td><td>{t(`access.limit.${limit}`)}</td></>
                                : state !== 'ok' ? <td colSpan={operations.length} className="text-muted">{t(state === 'invalid' ? 'access.invalidShort' : 'access.unread')}</td>
                                    : operations.map((id) => <td key={id}><Who allowed={trailer ? { read: ops.accessRead, write: ops.accessWrite }[id] : ops[id]} /></td>)}
                            {keyed && <td>{isStart && state === 'ok' && <button className="button px-1.5!" aria-label={t('access.edit', { sector: sectors[0] })} title={t('access.edit', { sector: sectors[0] })} onClick={() => onEdit(sectors[0])}><Icon name="pencil" className="h-4 w-4" /></button>}</td>}
                        </tr>
                    );
                })}</tbody>
            </table></div>
        </section>
    );
}

/** Lock bits and login of the cards without sectors. Each change goes into the file at once, and can be undone. */
function CardControls({ dump }) {
    const { t, editDump } = useApp();
    const controls = controlsOf(dump);
    const of = (group) => controls.filter((control) => control.group === group);
    const [locks, freezes, login] = ['lock', 'freeze', 'login'].map(of);
    const change = (control, value) => editDump(control.set(value), { kind: 'permissions' });
    const chips = (list) => (
        <div className="flex flex-wrap gap-1.5">{list.map((control) => (
            <button key={control.id} className={`button flex min-w-16 items-center justify-center gap-1 border border-line ${control.value ? 'active' : ''}`} aria-pressed={Boolean(control.value)} disabled={control.value === null} title={control.value === null ? t('access.unread') : control.frozen ? t('access.frozen') : undefined} onClick={() => change(control, !control.value)}>
                {control.value && <Icon name="lock" className="h-4 w-4" />}{range(control.range)}{control.frozen && ' *'}
            </button>
        ))}</div>
    );
    if (!controls.length) return dump.card.family === 'st25tb' ? <p className="text-muted">{t('access.noSystem')}</p> : null;
    return (
        <>
            <p className="text-sm text-muted">{t('access.fileOnly')}</p>
            {login.length > 0 && (
                <section data-tour="access-login" className="flex flex-col gap-2">
                    <h2 className="flex items-center gap-2 text-xl font-bold">{t('access.login')}<InfoButton topic={dump.card.config && login.some(({ id }) => id === 'authLimit') ? 'password' : 'cardKey'} /></h2>
                    {login.map((control) => (
                        <label key={control.id} className="flex min-h-9 max-w-xl items-center justify-between gap-4">
                            <span>{t(`access.control.${control.id}`)}</span>
                            {control.value === null ? <span className="text-muted">{t('access.unread')}</span>
                                : control.kind === 'toggle' ? <input type="checkbox" className="shrink-0" checked={control.value} onChange={(event) => change(control, event.target.checked)} />
                                    : control.kind === 'page' ? (
                                        <select className="shrink-0 rounded-md border border-line bg-surface px-2 py-1" value={control.value} onChange={({ target: { value } }) => change(control, value === 'off' ? 'off' : Number(value))}>
                                            <option value="off">{t('access.noPage')}</option>
                                            {Array.from({ length: control.max + 1 }, (_, page) => <option key={page} value={page}>{page}</option>)}
                                        </select>
                                    ) : <input type="number" className="w-20 shrink-0 rounded-md border border-line bg-surface px-2 py-1" min={0} max={control.max} value={control.value} onChange={({ target: { value } }) => change(control, Math.max(0, Math.min(control.max, Math.trunc(Number(value)) || 0)))} />}
                        </label>
                    ))}
                </section>
            )}
            <section data-tour="access-locks" className="flex flex-col gap-2">
                <h2 className="flex items-center gap-2 text-xl font-bold">{t(dump.card.unit === 'page' ? 'access.lockPages' : 'access.lockBlocks')}<InfoButton topic={dump.card.accessTopic} /></h2>
                <p className="text-sm text-muted">{t('access.lockHint')}</p>
                {chips(locks)}
                {locks.some(({ frozen }) => frozen) && <p className="text-sm text-muted">* {t('access.frozen')}</p>}
                {freezes.length > 0 && <details><summary className="cursor-pointer py-1 text-muted">{t('access.freeze')}</summary><p className="mb-2 text-sm text-muted">{t('access.freezeHint')}</p>{chips(freezes)}</details>}
            </section>
        </>
    );
}
