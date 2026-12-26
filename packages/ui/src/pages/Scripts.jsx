import { useState } from 'react';
import { ActionBar } from '../components/ActionBar';
import CodeEditor from '../components/CodeEditor';
import Icon from '../components/Icon';
import { Panel } from '../components/Resizer';
import { cleanReading, describeForPlugin, runPlugin } from '@mifarelab/core/plugins';
import { readField } from '@mifarelab/core/decoders';
import { EXAMPLES } from '../scripts';
import { useApp } from '../state/useApp';
import { useLow, usePhone } from '../state/usePhone';

/** Small programs of the user that add fields, checks and file formats. */
export default function Scripts() {
    const { t, plugins: own, stage, dumps: [main], addPlugin, updatePlugin, removePlugin, savePlugin, pickFiles, settings } = useApp();
    // The tour shows an example without saving it.
    const plugins = stage ? [{ id: 'tour', name: 'Demo transit', source: EXAMPLES.transit, enabled: true }] : own;
    const [chosen, setChosen] = useState(null);
    const [deleting, setDeleting] = useState(false);
    const [output, setOutput] = useState(null);
    const isPhone = usePhone();
    const isLow = useLow();
    const isSmall = isPhone || isLow;
    const plugin = plugins.find(({ id }) => id === chosen) ?? plugins[0];
    const choose = (id) => { setChosen(id); setOutput(null); setDeleting(false); };
    const test = async () => {
        // On a phone the keyboard would cover the result.
        if (isSmall) document.activeElement?.blur();
        const answer = await runPlugin(plugin.source, main ? 'read' : 'about', main ? describeForPlugin(main) : null);
        if (answer.about?.name && answer.about.name !== plugin.name) updatePlugin(plugin.id, { name: answer.about.name });
        setOutput({ ...answer, ...(main && answer.result && cleanReading(main, answer.result, plugin.name)) });
    };
    const add = (what) => {
        if (what === 'file') return pickFiles();
        const name = t(what === 'new' ? 'plugin.untitled' : `plugin.example.${what}`);
        return choose(addPlugin(name, what === 'new' ? `plugin({\n    name: '${name}',\n    fields: (card) => [],\n});\n` : EXAMPLES[what]));
    };
    return (
        <div className="flex h-full flex-col">
            {isSmall ? (
                <div data-tour="scripts" className="flex h-12 shrink-0 items-center gap-1.5 border-b border-line px-2">
                    {plugin && <>
                        <input type="checkbox" className="ml-1 shrink-0" checked={plugin.enabled} aria-label={t('plugin.enable', { name: plugin.name })} onChange={(event) => updatePlugin(plugin.id, { enabled: event.target.checked })} />
                        <select className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2" aria-label={t('plugin.chosen')} value={plugin.id} onChange={(event) => choose(event.target.value)}>
                            {plugins.map(({ id, name }) => <option key={id} value={id}>{name || t('plugin.untitled')}</option>)}
                        </select>
                        <button className="button" aria-label={t('plugin.export')} onClick={() => savePlugin(plugin)}><Icon name="download" className="h-5 w-5" /></button>
                        <button className="button flex items-center gap-1" aria-label={t('plugin.remove')} onBlur={() => setDeleting(false)} onClick={() => { if (deleting) removePlugin(plugin.id); setDeleting(!deleting); }}><Icon name="trash" className="h-5 w-5" />{deleting && t('plugin.removeSure')}</button>
                    </>}
                    <label className={`button relative flex items-center gap-1.5 ${plugin ? '' : 'active'}`}>
                        <Icon name="plus" className="h-5 w-5" />{!plugin && t('plugin.new')}
                        <select className="absolute inset-0 h-full w-full opacity-0" aria-label={t('plugin.new')} value="" onChange={({ target: { value } }) => add(value)}>
                            <option value="" disabled>{t('plugin.new')}</option>
                            <option value="new">{t('plugin.untitled')}</option>
                            <option value="file">{t('menu.import')}</option>
                            <optgroup label={t('plugin.fromExample')}>{Object.keys(EXAMPLES).map((id) => <option key={id} value={id}>{t(`plugin.example.${id}`)}</option>)}</optgroup>
                        </select>
                    </label>
                </div>
            ) : (
                <ActionBar text={t('plugin.intro')}>
                    <select className="rounded-md border border-line bg-surface px-2 py-0.5" aria-label={t('plugin.fromExample')} value="" onChange={(event) => add(event.target.value)}>
                        <option value="" disabled>{t('plugin.fromExample')}</option>
                        {Object.keys(EXAMPLES).map((id) => <option key={id} value={id}>{t(`plugin.example.${id}`)}</option>)}
                    </select>
                    <button className="button flex items-center gap-1.5 whitespace-nowrap" onClick={() => add('new')}><Icon name="plus" className="h-4 w-4" />{t('plugin.new')}</button>
                    <button className="button flex items-center gap-1.5" onClick={() => add('file')}><Icon name="folder" className="h-4 w-4" />{t('menu.import')}</button>
                </ActionBar>
            )}
            {!settings.plugins && !stage && <p className="border-b border-line px-5 py-2 text-danger">{t('plugin.off')}</p>}
            {!plugin ? <p className="max-w-3xl p-5 text-muted">{t('plugin.empty')}</p> : (
                <div className="flex min-h-0 flex-1">
                    {!isSmall && <Panel id="script-list" edge="right" min={140} reserve={320} className="w-60 shrink-0 border-r border-line"><ul data-tour="scripts" className="flex min-w-0 flex-1 flex-col gap-1 overflow-auto p-2">
                        {plugins.map(({ id, name, enabled }) => (
                            <li key={id} className="flex items-center gap-1">
                                <input type="checkbox" className="ml-1" checked={enabled} aria-label={t('plugin.enable', { name })} title={t('plugin.enable', { name })} onChange={(event) => updatePlugin(id, { enabled: event.target.checked })} />
                                <button className={`button min-w-0 flex-1 truncate text-left ${id === plugin.id ? 'active' : ''}`} onClick={() => choose(id)}>{name || t('plugin.untitled')}</button>
                            </li>
                        ))}
                    </ul></Panel>}
                    <div className="flex min-w-0 flex-1 flex-col">
                        {!isSmall && <div className="flex items-center gap-2 border-b border-line px-3 py-1.5">
                            <button className="button active flex items-center gap-1.5" onClick={test}><Icon name="play" className="h-4 w-4" />{t(main ? 'plugin.test' : 'plugin.check')}</button>
                            <span className="min-w-0 flex-1 truncate text-sm text-muted">{plugin.enabled ? t('plugin.active') : t('plugin.inactive')}</span>
                            <button className="button" aria-label={t('plugin.export')} title={t('plugin.export')} onClick={() => savePlugin(plugin)}><Icon name="download" className="h-4 w-4" /></button>
                            <button className="button flex items-center gap-1.5" aria-label={t('plugin.remove')} title={t('plugin.remove')} onBlur={() => setDeleting(false)} onClick={() => { if (deleting) removePlugin(plugin.id); setDeleting(!deleting); }}><Icon name="trash" className="h-4 w-4" />{deleting && t('plugin.removeSure')}</button>
                        </div>}
                        <CodeEditor key={plugin.id} data-tour="script-code" value={plugin.source} onChange={(source) => updatePlugin(plugin.id, { source })} onRun={test} />
                        {isSmall && (
                            <button className="script-run button active m-1.5 flex shrink-0 items-center justify-center gap-1.5" onClick={test}><Icon name="play" className="h-5 w-5" />{t(main ? 'plugin.test' : 'plugin.check')}</button>
                        )}
                        <Panel id="script-output" edge="top" min={60} reserve={120} className={`h-44 shrink-0 border-t border-line ${isSmall ? (output ? 'max-h-[40%]' : 'hidden') : ''}`}><div data-tour="script-output" className="min-w-0 flex-1 overflow-auto px-3 py-2 select-text" role="log" aria-label={t('plugin.output')}>
                            {isSmall && output && <button className="button float-right" aria-label={t('plugin.closeOutput')} onClick={() => setOutput(null)}><Icon name="close" className="h-5 w-5" /></button>}
                            {!output ? <p className="text-muted">{t(main ? 'plugin.testHint' : 'plugin.noFile')}</p> : <>
                                {output.error && <p className="text-danger">{output.error === 'timeout' ? t('plugin.timeout') : output.error}</p>}
                                {output.result?.applies === false && <p>{t('plugin.noMatch', { name: main.name })}</p>}
                                {output.fields && output.result.applies && <p>{t('plugin.found', { fields: output.fields.length, checks: output.checks.length })}{output.rejected > 0 && <span className="text-danger"> {t('plugin.rejected', { count: output.rejected })}</span>}</p>}
                                {!main && !output.error && <p>{t('plugin.valid')}</p>}
                                {output.fields?.map((field) => <p key={`${field.start}-${field.name}`}><span className="text-accent">{field.name}</span> = {readField(main, field)?.text ?? '--'}</p>)}
                                {output.checks?.map(({ title, text, severity }, i) => <p key={i}><span className="severity mr-2" data-severity={severity}>{t(`audit.severity.${severity}`)}</span>{title}. {text}</p>)}
                                {output.logs.map((line, i) => <p key={i} className="whitespace-pre-wrap text-muted">{line}</p>)}
                            </>}
                        </div></Panel>
                    </div>
                </div>
            )}
        </div>
    );
}
