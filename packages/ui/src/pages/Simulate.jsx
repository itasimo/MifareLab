import { useMemo, useState } from 'react';
import { ActionBar } from '../components/ActionBar';
import Icon from '../components/Icon';
import { parseHex, toHex } from '@mifarelab/core/bytes';
import { blocksIn, firstBlockOf, isTrailer, sectorOfBlock } from '@mifarelab/core/classic';
import { getUid, getValue, unitByNumber, unitCount, unitNumber, unitSize } from '@mifarelab/core/dump';
import { getSectorKeys } from '@mifarelab/core/keys';
import { operationsOf, runCommand, startCard } from '@mifarelab/core/simulate';
import { changedRanges } from '@mifarelab/core/versions';
import { useApp } from '../state/useApp';

const INPUT = 'rounded-md border border-line bg-surface px-2 py-0.5';
const NEEDS = {
    auth: ['unit', 'key', 'secret'], login: ['secret'], read: ['unit'], write: ['unit', 'data'], increment: ['unit', 'amount'], decrement: ['unit', 'amount'], restore: ['unit'], transfer: ['unit'],
    readCounter: ['counter'], incrementCounter: ['counter', 'amount'],
};
const FACTORY = 'FFFFFFFFFFFF';

const hexOf = (text, length) => {
    try {
        const { bytes, known } = parseHex(text.replace(/[:-]/g, ''));
        return bytes.length === length && !known.includes(0) ? [...bytes] : null;
    } catch {
        return null;
    }
};

/** Tries operations on a copy of the card and explains why it would accept or refuse them. */
export default function Simulate({ dump }) {
    const { t, editDump, showInfo, stage } = useApp();
    const start = () => ({ card: startCard(dump), log: [] });
    const [run, setRun] = useState(start);
    const { keyed, areas, userStart } = dump.card;
    const [form, setForm] = useState(() => {
        const first = keyed ? Array.from({ length: unitCount(dump) }, (_, unit) => unit).find((unit) => getValue(dump, unit)) ?? 4 : userStart;
        return { op: operationsOf(dump)[0], unit: first, key: 'A', secret: '', data: '', amount: '1', counter: 0 };
    });
    // The tour shows a login, a withdrawal and its transfer.
    const staged = useMemo(() => (stage?.commands ? stage.commands.reduce(step, { card: startCard(dump), log: [] }) : null), [stage, dump]);
    const { card, log } = staged ?? run;
    const size = unitSize(dump);
    const needs = NEEDS[form.op];
    const unit = unitByNumber(dump, Number(form.unit));
    const sector = keyed ? sectorOfBlock(unit) : null;
    const suggested = useMemo(() => {
        if (form.op !== 'auth' || unit < 0) return '';
        const keys = getSectorKeys(card.dump)[sectorOfBlock(unit)];
        return (form.key === 'A' ? keys.keyA : keys.keyB) ?? FACTORY;
    }, [form.op, form.key, unit, card]);
    const secretLength = keyed ? 6 : areas.some(([, , kind]) => kind === 'key') ? 16 : 4;
    const secret = hexOf(form.secret || suggested || '00'.repeat(secretLength), secretLength);
    const current = unit >= 0 ? Array.from(card.dump.bytes.subarray(unit * size, (unit + 1) * size), toHex).join(' ') : '';
    const data = hexOf(form.data || current, size);
    const amount = Number(form.amount);
    const isValid = {
        unit: unit >= 0, key: true, counter: true, secret: Boolean(secret), data: Boolean(data),
        amount: Number.isInteger(amount) && amount >= 0 && amount <= 0x7fffffff,
    };
    const change = (part) => setForm((old) => ({ ...old, ...part }));
    const send = (event) => {
        event.preventDefault();
        if (!needs.every((name) => isValid[name])) return;
        setRun((old) => step(old, { op: form.op, unit: form.op.includes('Counter') ? Number(form.counter) : unit, key: form.key, secret, data, amount }));
    };
    const changes = changedRanges(dump, card.dump).reduce((sum, [from, to]) => sum + to - from, 0);
    const apply = () => {
        editDump({ ...dump, bytes: card.dump.bytes, known: card.dump.known, meta: card.dump.meta, previous: dump }, { kind: 'simulated' });
        showInfo('sim.applied', { count: changes });
    };
    const text = ({ id, vars }) => t(`sim.why.${id}`, vars && Object.fromEntries(Object.entries(vars).map(([key, value]) => [key, key === 'operation' ? t(`sim.op.${value}`) : Array.isArray(value) ? value.map((item) => t(`sim.op.${item}`)).join(', ') : value])));
    const bad = (name) => (isValid[name] ? '' : 'border-danger!');
    return (
        <div className="@container flex h-full flex-col">
            <ActionBar text={t('sim.intro')}>
                <span className="flex items-center gap-1.5 whitespace-nowrap max-phone:mr-auto max-phone:min-w-0 max-phone:shrink! max-phone:whitespace-normal" role="status"><Icon name={card.login ? 'check' : 'lock'} className={`h-4 w-4 ${card.login ? 'text-accent' : 'text-muted'}`} />{card.login ? card.login.password ? t('sim.logged') : t('sim.loggedSector', card.login) : t('sim.idle')}</span>
                {card.register && <span className="whitespace-nowrap">{t('sim.register', { value: card.register.value })}</span>}
                <button className="button flex items-center gap-1.5" aria-label={t('sim.restart')} disabled={!log.length} onClick={() => setRun(start())}><Icon name="undo" className="h-4 w-4" /><span className="max-phone:hidden">{t('sim.restart')}</span></button>
                <button className={`button active whitespace-nowrap ${changes ? '' : 'max-phone:hidden'}`} disabled={!changes} title={t('sim.applyHint')} onClick={apply}>{t('sim.apply', { count: changes })}</button>
            </ActionBar>
            <form data-tour="sim-form" className="flex flex-wrap items-end gap-3 border-b border-line px-5 py-3 max-phone:px-3" onSubmit={send}>
                <label className="flex flex-col text-sm text-muted">{t('sim.operation')}
                    <select className={`${INPUT} text-base text-ink`} value={form.op} onChange={(event) => change({ op: event.target.value })}>{operationsOf(dump).map((op) => <option key={op} value={op}>{t(`sim.op.${op}`)}</option>)}</select>
                </label>
                {needs.includes('unit') && <label className="flex flex-col text-sm text-muted">{t(dump.card.unit === 'block' ? 'access.block' : 'sim.page')}<input type="number" min={0} max={unitNumber(dump, unitCount(dump) - 1)} className={`${INPUT} w-20 text-base text-ink ${bad('unit')}`} value={form.unit} onChange={(event) => change({ unit: event.target.value, data: '', secret: '' })} /></label>}
                {needs.includes('counter') && <label className="flex flex-col text-sm text-muted">{t('sim.counter')}<select className={`${INPUT} text-base text-ink`} value={form.counter} onChange={(event) => change({ counter: event.target.value })}>{[0, 1, 2].map((index) => <option key={index}>{index}</option>)}</select></label>}
                {needs.includes('key') && <label className="flex flex-col text-sm text-muted">{t('sim.key')}<select className={`${INPUT} text-base text-ink`} value={form.key} onChange={(event) => change({ key: event.target.value, secret: '' })}><option>A</option><option>B</option></select></label>}
                {needs.includes('secret') && <label className="flex flex-col text-sm text-muted">{t(secretLength === 4 ? 'sim.password' : 'sim.secret')}<input className={`${INPUT} text-base text-ink ${secretLength > 6 ? 'w-80' : 'w-40'} ${bad('secret')}`} spellCheck={false} placeholder={suggested || '00'.repeat(secretLength)} value={form.secret} onChange={(event) => change({ secret: event.target.value })} /></label>}
                {needs.includes('data') && <label className="flex flex-col text-sm text-muted">{t('sim.data', { count: size })}<input className={`${INPUT} text-base text-ink ${size > 4 ? 'w-105' : 'w-36'} ${bad('data')}`} spellCheck={false} placeholder={current} value={form.data} onChange={(event) => change({ data: event.target.value })} /></label>}
                {needs.includes('amount') && <label className="flex flex-col text-sm text-muted">{t('sim.amount')}<input type="number" min={0} className={`${INPUT} w-28 text-base text-ink ${bad('amount')}`} value={form.amount} onChange={(event) => change({ amount: event.target.value })} /></label>}
                <button className="button active flex items-center gap-1.5" disabled={!needs.every((name) => isValid[name])}><Icon name="play" className="h-4 w-4" />{t('sim.run')}</button>
                {keyed && needs.includes('unit') && isValid.unit && <span className="text-sm text-muted">{t('sector')} {sector}{isTrailer(unit) ? `, ${t('type.trailer')}` : ''} ({firstBlockOf(sector)}–{firstBlockOf(sector) + blocksIn(sector) - 1})</span>}
            </form>
            <ol data-tour="sim-log" className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-5" aria-label={t('sim.log')}>
                {!log.length && <li className="max-w-3xl text-muted">{t('sim.empty', { uid: Array.from(getUid(dump) ?? [], toHex).join(' ') || '--' })}</li>}
                {log.map(({ command, ok, sent, answer, reason, notes }, i) => (
                    <li key={log.length - i} className={`flex max-w-5xl gap-3 rounded-lg border p-3 ${ok ? 'border-line' : 'border-danger'}`}>
                        <Icon name={ok ? 'check' : 'close'} className={`mt-0.5 h-5 w-5 shrink-0 ${ok ? 'text-accent' : 'text-danger'}`} />
                        <div className="min-w-0 flex-1">
                            <p className="font-bold">{log.length - i}. {t(`sim.op.${command.op}`)} {command.op === 'login' ? '' : command.op.includes('Counter') ? command.unit : unitNumber(dump, command.unit)}{command.op === 'auth' ? ` (${command.key})` : ''}{NEEDS[command.op].includes('amount') ? `, ${command.amount}` : ''}<span className={`ml-2 font-normal ${ok ? 'text-accent' : 'text-danger'}`}>{t(ok ? 'sim.accepted' : 'sim.refused')}</span></p>
                            <p>{text(reason)}</p>
                            {notes.map((note) => <p key={note.id} className="text-muted">{text(note)}</p>)}
                            <p className="mt-1 text-sm break-words text-muted"><span title={t('sim.sent')}>→ {sent}</span><br /><span title={t('sim.answer')}>← <span className="select-text text-ink">{answer}</span></span></p>
                        </div>
                    </li>
                ))}
            </ol>
        </div>
    );
}

/** Runs a command and puts it on top of the log. */
function step({ card, log }, command) {
    const { state, ...result } = runCommand(card, command);
    return { card: state, log: [{ command, ...result }, ...log] };
}
