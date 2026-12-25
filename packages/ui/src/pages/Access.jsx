import { useState } from 'react';
import { AccessNotes, KeyBadges } from '../components/FieldPopup';
import Icon from '../components/Icon';
import InfoButton from '../components/InfoButton';
import { parseHex, toHex } from '@mifarelab/core/bytes';
import { CONDITIONS, decodeAccess, encodeAccess, permissions } from '@mifarelab/core/classic';
import { getAccess } from '@mifarelab/core/dump';
import { setAccess } from '@mifarelab/core/edit';
import { useApp } from '../state/useApp';
import { useStage } from '../state/useStage';

const FACTORY = ['000', '000', '000', '001'];
const DATA_OPERATIONS = ['read', 'write', 'increment', 'decrement'];
/** Operations on the trailer as [rule, field, label]. */
const TRAILER_OPERATIONS = [['keyAWrite', 'keyA', 'writeField'], ['accessRead', 'access', 'readField'], ['accessWrite', 'access', 'writeField'], ['keyBRead', 'keyB', 'readField'], ['keyBWrite', 'keyB', 'writeField']];
const format = (groups) => encodeAccess(groups).map(toHex).join(' ');

/** Access bits calculator: choose what each key may do, or type the bytes. */
export default function Access() {
    const { t, dumps: [main], editDump, showInfo } = useApp();
    const [groups, setGroups] = useStage('groups', FACTORY);
    const [text, setText] = useStage('text', format(FACTORY));
    const [sector, setSector] = useStage('sector', 0);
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
        <div className="h-full overflow-auto p-5 [scrollbar-gutter:stable]">
            <div className="mx-auto flex max-w-4xl flex-col gap-6">
                <div data-tour="access-bar" className="flex flex-wrap items-end gap-6">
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

                <Conditions title={t('access.data')} topic="access" hint={t('access.large')} operations={DATA_OPERATIONS.map((id) => [id, t(`access.${id}`)])}
                    rules={(condition) => permissions(groups.with(0, condition), 0)}
                    columns={[0, 1, 2].map((group) => [group, `${t('access.block')} ${group}`])} groups={groups} onChange={set} />
                <Conditions title={t('access.trailer')} topic="trailer" operations={TRAILER_OPERATIONS.map(([id, field, label]) => [id, t(`access.${label}`, { field: t(`field.${field}`) })])}
                    rules={(condition) => permissions(groups.with(3, condition), 3)}
                    columns={[[3, t('access.trailer')]]} groups={groups} onChange={set} />
            </div>
        </div>
    );
}

/** The eight conditions as rows, with a radio button per access group. */
function Conditions({ title, topic, hint, operations, rules, columns, groups, onChange }) {
    const { t } = useApp();
    return (
        <section className="flex flex-col gap-2">
            <h2 className="flex items-center gap-2 text-xl font-bold">{title}<InfoButton topic={topic} /></h2>
            <div className="overflow-x-auto"><table className="[&_td]:px-1.5 [&_td]:py-1 [&_td]:text-center [&_th]:max-w-34 [&_th]:px-1.5 [&_th]:text-sm [&_th]:pb-1 [&_th]:align-bottom [&_th]:font-normal [&_th]:text-muted">
                <thead>
                    <tr>
                        {columns.map(([group, label]) => <th key={group}>{label}</th>)}
                        <th>{t('access.condition')}</th>
                        {operations.map(([id, label]) => <th key={id}>{label}</th>)}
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
