import { useState } from 'react';
import { ActionBar } from '../components/ActionBar';
import Icon from '../components/Icon';
import { cleanReading, describeForPlugin, runPlugin } from '@mifarelab/core/plugins';
import { readField } from '@mifarelab/core/decoders';
import { EXAMPLES } from '../scripts';
import { useApp } from '../state/useApp';

/** Small programs of the user that add fields, checks and file formats. */
export default function Scripts() {
    const { t, plugins: own, stage, dumps: [main], addPlugin, updatePlugin, removePlugin, savePlugin, pickFiles, settings } = useApp();
    // The tour shows an example without saving it.
    const plugins = stage ? [{ id: 'tour', name: 'Demo transit', source: EXAMPLES.transit, enabled: true }] : own;
    const [chosen, setChosen] = useState(null);
    const [deleting, setDeleting] = useState(false);
    const [output, setOutput] = useState(null);
    const plugin = plugins.find(({ id }) => id === chosen) ?? plugins[0];
    const choose = (id) => { setChosen(id); setOutput(null); setDeleting(false); };
    const test = async () => {
        const answer = await runPlugin(plugin.source, main ? 'read' : 'about', main ? describeForPlugin(main) : null);
        if (answer.about?.name && answer.about.name !== plugin.name) updatePlugin(plugin.id, { name: answer.about.name });
        setOutput({ ...answer, ...(main && answer.result && cleanReading(main, answer.result, plugin.name)) });
    };
    return (
        <div className="flex h-full flex-col">
            <ActionBar text={t('plugin.intro')}>
                <select className="rounded-md border border-line bg-surface px-2 py-0.5" aria-label={t('plugin.fromExample')} value="" onChange={(event) => choose(addPlugin(t(`plugin.example.${event.target.value}`), EXAMPLES[event.target.value]))}>
                    <option value="" disabled>{t('plugin.fromExample')}</option>
                    {Object.keys(EXAMPLES).map((id) => <option key={id} value={id}>{t(`plugin.example.${id}`)}</option>)}
                </select>
                <button className="button flex items-center gap-1.5 whitespace-nowrap" onClick={() => choose(addPlugin(t('plugin.untitled'), `plugin({\n    name: '${t('plugin.untitled')}',\n    fields: (card) => [],\n});\n`))}><Icon name="plus" className="h-4 w-4" />{t('plugin.new')}</button>
                <button className="button flex items-center gap-1.5" onClick={() => pickFiles()}><Icon name="folder" className="h-4 w-4" />{t('menu.import')}</button>
            </ActionBar>
            {!settings.plugins && !stage && <p className="border-b border-line px-5 py-2 text-danger">{t('plugin.off')}</p>}
            {!plugin ? <p className="max-w-3xl p-5 text-muted">{t('plugin.empty')}</p> : (
                <div className="flex min-h-0 flex-1">
                    <ul data-tour="scripts" className="flex w-60 shrink-0 flex-col gap-1 overflow-auto border-r border-line p-2">
                        {plugins.map(({ id, name, enabled }) => (
                            <li key={id} className="flex items-center gap-1">
                                <input type="checkbox" className="ml-1" checked={enabled} aria-label={t('plugin.enable', { name })} title={t('plugin.enable', { name })} onChange={(event) => updatePlugin(id, { enabled: event.target.checked })} />
                                <button className={`button min-w-0 flex-1 truncate text-left ${id === plugin.id ? 'active' : ''}`} onClick={() => choose(id)}>{name || t('plugin.untitled')}</button>
                            </li>
                        ))}
                    </ul>
                    <div className="flex min-w-0 flex-1 flex-col">
                        <div className="flex items-center gap-2 border-b border-line px-3 py-1.5">
                            <button className="button active flex items-center gap-1.5" onClick={test}><Icon name="play" className="h-4 w-4" />{t(main ? 'plugin.test' : 'plugin.check')}</button>
                            <span className="min-w-0 flex-1 truncate text-sm text-muted">{plugin.enabled ? t('plugin.active') : t('plugin.inactive')}</span>
                            <button className="button" aria-label={t('plugin.export')} title={t('plugin.export')} onClick={() => savePlugin(plugin)}><Icon name="download" className="h-4 w-4" /></button>
                            <button className="button flex items-center gap-1.5" aria-label={t('plugin.remove')} title={t('plugin.remove')} onBlur={() => setDeleting(false)} onClick={() => { if (deleting) removePlugin(plugin.id); setDeleting(!deleting); }}><Icon name="trash" className="h-4 w-4" />{deleting && t('plugin.removeSure')}</button>
                        </div>
                        <textarea key={plugin.id} data-tour="script-code" className="min-h-0 flex-1 resize-none bg-base p-3 whitespace-pre outline-none select-text" aria-label={t('plugin.code')} spellCheck={false} defaultValue={plugin.source} onChange={(event) => updatePlugin(plugin.id, { source: event.target.value })} onKeyDown={(event) => {
                            if (event.key !== 'Tab' || event.shiftKey || event.ctrlKey) return;
                            event.preventDefault();
                            event.target.setRangeText('    ', event.target.selectionStart, event.target.selectionEnd, 'end');
                            updatePlugin(plugin.id, { source: event.target.value });
                        }} />
                        <div data-tour="script-output" className="h-44 shrink-0 overflow-auto border-t border-line px-3 py-2 select-text" role="log" aria-label={t('plugin.output')}>
                            {!output ? <p className="text-muted">{t(main ? 'plugin.testHint' : 'plugin.noFile')}</p> : <>
                                {output.error && <p className="text-danger">{output.error === 'timeout' ? t('plugin.timeout') : output.error}</p>}
                                {output.result?.applies === false && <p>{t('plugin.noMatch', { name: main.name })}</p>}
                                {output.fields && output.result.applies && <p>{t('plugin.found', { fields: output.fields.length, checks: output.checks.length })}{output.rejected > 0 && <span className="text-danger"> {t('plugin.rejected', { count: output.rejected })}</span>}</p>}
                                {!main && !output.error && <p>{t('plugin.valid')}</p>}
                                {output.fields?.map((field) => <p key={`${field.start}-${field.name}`}><span className="text-accent">{field.name}</span> = {readField(main, field)?.text ?? '--'}</p>)}
                                {output.checks?.map(({ title, text, severity }, i) => <p key={i}><span className="severity mr-2" data-severity={severity}>{t(`audit.severity.${severity}`)}</span>{title}. {text}</p>)}
                                {output.logs.map((line, i) => <p key={i} className="whitespace-pre-wrap text-muted">{line}</p>)}
                            </>}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
