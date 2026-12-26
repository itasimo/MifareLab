import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '../components/Icon';
import { PUBLIC_KEYS, parseKeys } from '@mifarelab/core/keys';
import { dumpFromReading } from '@mifarelab/core/reading';
import { platform } from '../platform';
import { useApp } from '../state/useApp';
import { MAX_KEYS, useKeys } from '../state/useKeys';

/** What can go wrong with a text of its own; anything else is shown as it is. */
const PROBLEMS = ['noNfc', 'nfcOff', 'cardLost', 'phoneWithoutClassic', 'unsupportedCard', 'noKeys', 'unsupportedSize', 'readerSilent', 'readerBusy'];
/** A USB reader has texts of its own where those of the phone would be wrong. */
const USB_TEXTS = ['pages', 'title', 'text', 'keysText', 'problem.noNfc.title', 'problem.noNfc.text', 'problem.unsupportedCard.text'];
const textOf = (key) => `reader.${platform.cardReader.isUsb && USB_TEXTS.includes(key) ? 'usb.' : ''}${key}`;

/**
 * Reads a card with the phone or with a USB reader: it listens as long as the page is open.
 * @param {{at?: 'diff'|'project'}} props What the card is for: to be compared with the open dumps, or, one card after the
 *   other, for the project. Otherwise it is opened
 */
export default function Reader({ at: target, onNavigate }) {
    const { t, openReading, dumps, pickFiles, project } = useApp();
    const isAdding = target === 'project' || (target === 'diff' && dumps.length > 0);
    const [added, setAdded] = useState([]); // For the project: {id, name, card, isKnown}, newest first
    const { keys, saveKeys } = useKeys();
    const [status, setStatus] = useState(null); // {available, enabled, classic}
    const [progress, setProgress] = useState(null); // {done, total}
    const [problem, setProblem] = useState(null); // {code, detail}
    const [attempt, setAttempt] = useState(0);
    const [compare, setCompare] = useState(false);
    const latest = useRef();
    useEffect(() => { latest.current = { keys, compare: compare || (isAdding && target === 'diff'), openReading, addDumps: project.addDumps }; });

    // NFC is turned on in the settings of Android, so its state is asked again on the way back.
    useEffect(() => {
        const look = () => document.visibilityState === 'visible' && platform.cardReader.status().then(setStatus, (error) => setProblem({ code: 'unexpected', detail: String(error?.message ?? error) }));
        look();
        document.addEventListener('visibilitychange', look);
        return () => document.removeEventListener('visibilitychange', look);
    }, []);

    const trouble = problem?.code ?? (status && !status.available ? 'noNfc' : status && !status.enabled ? 'nfcOff' : null);
    // A USB reader can be plugged in while the page is open.
    const isMissing = platform.cardReader.isUsb && trouble === 'noNfc';
    useEffect(() => {
        if (!isMissing) return undefined;
        const timer = setInterval(() => platform.cardReader.status().then((next) => {
            setStatus(next);
            if (next.available) setProblem(null);
        }, console.error), 1500);
        return () => clearInterval(timer);
    }, [isMissing]);

    const isReady = Boolean(status?.available && status.enabled) && !problem;
    useEffect(() => {
        if (!isReady) return undefined;
        let isActive = true;
        const { keys: own } = latest.current;
        platform.cardReader.scan([...own, ...PUBLIC_KEYS], (next) => isActive && setProgress(next), { isNew: isAdding }).then(async (reading) => {
            if (!isActive) return;
            const dump = dumpFromReading(reading);
            if (target !== 'project') return void latest.current.openReading(dump, latest.current.compare);
            const isKnown = !latest.current.addDumps([dump]);
            setAdded((list) => [{ id: crypto.randomUUID(), name: dump.name, card: dump.card.name, isKnown }, ...list]);
            // A phone may see the same card again before it is taken away.
            await new Promise((resolve) => { setTimeout(resolve, 1000); });
            if (isActive) setAttempt((count) => count + 1);
        }).catch((error) => {
            if (!isActive || error?.code === 'cancelled') return;
            const code = error?.code ?? error?.message;
            if (code === 'nfcOff') return setStatus((last) => ({ ...last, enabled: false })); // Asked again on the way back
            return setProblem(PROBLEMS.includes(code) ? { code, detail: code === 'readerBusy' ? error.message : undefined } : { code: 'unexpected', detail: String(error?.message ?? error) });
        }).finally(() => isActive && setProgress(null));
        return () => {
            isActive = false;
            platform.cardReader.cancel().catch(console.error);
        };
    }, [isReady, attempt, keys, isAdding, target]);
    const again = useCallback(() => {
        setProblem(null);
        setAttempt((count) => count + 1);
    }, []);

    return (
        <div className="flex h-full flex-col items-center gap-5 overflow-auto p-5 text-center low:flex-row low:items-start low:justify-center low:gap-12 low:p-3">
            <div className="relative my-4 low:my-auto flex h-44 w-44 shrink-0 items-center justify-center">
                {!trouble && <div className="waves reader-waves" aria-hidden="true"><span /><span /><span /><span /></div>}
                <Icon name={trouble ? 'warning' : 'card'} className={`relative h-20 w-20 ${trouble ? 'text-danger' : 'text-accent'}`} />
            </div>
            <div className="contents low:my-auto low:flex low:max-w-md low:flex-col low:items-center low:gap-3">
            <div className="max-w-md" role="status">
                <h1 className="text-2xl font-bold">{t(textOf(trouble ? `problem.${trouble}.title` : progress ? 'reading' : added.length ? 'next' : 'title'))}</h1>
                <p className="mt-1 text-muted">{t(textOf(trouble ? `problem.${trouble}.text` : progress ? 'hold' : 'text'))}</p>
                {problem?.detail && <p className="mt-1 text-sm break-words text-muted">{problem.detail}</p>}
            </div>
            {progress && <Progress {...progress} />}
            {isAdding && !trouble && !progress && <p className="max-w-md rounded-lg border border-line p-3 text-sm">{t(`reader.for.${target}`)}</p>}
            {added.length > 0 && <ul className="w-full max-w-md text-left" aria-label={t('project.added', { count: added.length })}>{added.map(({ id, name, card, isKnown }) => <li key={id} className="flex items-center gap-2 border-b border-line py-1"><Icon name={isKnown ? 'info' : 'check'} className="h-4 w-4 shrink-0 text-accent" /><span className="min-w-0 flex-1 truncate">{name}</span><span className="text-sm text-muted">{isKnown ? t('reader.known') : card}</span></li>)}</ul>}
            {isAdding && <button className={`button px-5! ${added.length ? 'active' : ''}`} onClick={() => onNavigate(target)}>{t(added.length ? 'reader.done' : 'reader.back')}</button>}
            {trouble === 'nfcOff' && <button className="button active px-5! py-2!" onClick={() => platform.cardReader.openSettings()}>{t('reader.turnOn')}</button>}
            {problem && !isMissing && <button className="button active px-5! py-2!" onClick={again}>{t('reader.again')}</button>}
            {status?.available && !status.classic && !trouble && <p className="max-w-md rounded-lg border border-line p-3 text-sm">{t('reader.noClassic')}</p>}
            {dumps.length > 0 && !trouble && !isAdding && <label className="flex items-center gap-2"><input type="checkbox" checked={compare} onChange={(event) => setCompare(event.target.checked)} />{t('reader.compare', { name: dumps[0].name })}</label>}
            {!isAdding && <button className="button flex items-center gap-2" onClick={() => pickFiles()}><Icon name="folder" />{t('reader.import')}</button>}
            {status?.classic && <Keys keys={keys} onSave={saveKeys} />}
            </div>
        </div>
    );
}

function Progress({ done, total }) {
    const { t } = useApp();
    return (
        <div className="w-full max-w-sm">
            <div className="h-2 overflow-hidden rounded-full bg-raised"><div className="h-full bg-accent transition-[width]" style={{ width: total ? `${(done / total) * 100}%` : '100%' }} /></div>
            <p className="mt-1 text-sm text-muted">{total ? t('reader.sectors', { done, total }) : t(textOf('pages'), { done })}</p>
        </div>
    );
}

/** The user's own keys, as text: one for each line. */
function Keys({ keys, onSave }) {
    const { t } = useApp();
    const [text, setText] = useState(null); // While it is being written
    const value = text ?? keys.join('\n');
    const count = parseKeys(value).length;
    const wrong = value.split('\n').filter((line) => line.trim() && !line.trim().startsWith('#') && !parseKeys(line).length).length;
    const load = async () => {
        const files = await platform.openFiles(['dic', 'keys', 'txt']);
        if (files.length) setText([...parseKeys(value), ...files.flatMap(({ bytes }) => parseKeys(new TextDecoder().decode(bytes)))].join('\n'));
    };
    return (
        <details className="w-full max-w-md rounded-lg border border-line p-3 text-left">
            <summary className="cursor-pointer font-bold">{t('reader.keys', { count: keys.length })}</summary>
            <p className="my-2 text-sm text-muted">{t(textOf('keysText'), { count: PUBLIC_KEYS.length })}</p>
            <textarea className="h-32 w-full rounded-md border border-line bg-surface p-2 uppercase" value={value} spellCheck={false} autoCapitalize="characters" autoComplete="off" placeholder="FFFFFFFFFFFF" aria-label={t('reader.keysLabel')} onChange={(event) => setText(event.target.value)} />
            {(wrong > 0 || count > MAX_KEYS) && <p className="text-sm text-danger">{wrong ? t('reader.keysWrong', { count: wrong }) : t('reader.keysMany', { count: MAX_KEYS })}</p>}
            <div className="mt-2 flex gap-2">
                <button className="button active" disabled={text === null} onClick={() => { onSave(parseKeys(value)); setText(null); }}>{t('reader.keysSave')}</button>
                <button className="button flex items-center gap-1.5" onClick={load}><Icon name="folder" className="h-4 w-4" />{t('reader.keysLoad')}</button>
            </div>
        </details>
    );
}
