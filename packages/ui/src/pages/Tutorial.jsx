import Icon from '../components/Icon';
import { DEMOS, demoFiles } from '../demo';
import { useApp } from '../state/useApp';
import { CHAPTERS, chaptersOf } from '../tutorial';

/** All the lessons. Each one uses the open file when it fits, or an example. */
export default function Tutorial() {
    const { t, dumps: [main], settings, updateSettings, loadFiles, startTutorial } = useApp();
    const start = ({ id, demo }) => {
        if (main && chaptersOf(main).includes(id)) startTutorial([id]);
        else loadFiles(demoFiles(DEMOS.find((entry) => entry.id === demo)), false, false, [id]);
    };
    return (
        <div className="h-full overflow-auto p-5">
            <div className="mx-auto flex max-w-5xl flex-col gap-6">
                <header className="flex flex-col gap-2">
                    <h1 className="text-2xl font-bold">{t('nav.tutorial')}</h1>
                    <p className="text-muted">{t('tutorial.intro')}</p>
                    <div className="flex flex-wrap items-center gap-4">
                        <label className="flex items-center gap-2"><input type="checkbox" checked={settings.tutorial} onChange={(event) => updateSettings({ tutorial: event.target.checked })} />{t('tutorial.auto')}</label>
                        <button className="button flex items-center gap-1.5" disabled={!Object.keys(settings.lessons).length} onClick={() => updateSettings({ lessons: {} })}><Icon name="undo" className="h-4 w-4" />{t('tutorial.reset')}</button>
                    </div>
                </header>
                {['start', 'files', 'cards'].map((group) => (
                    <section key={group}>
                        <h2 className="mb-2 text-lg font-bold">{t(`tutorial.group.${group}`)}</h2>
                        <ul className="grid grid-cols-[repeat(auto-fill,minmax(19rem,1fr))] gap-3">
                            {CHAPTERS.filter((chapter) => chapter.group === group).map((chapter) => (
                                <li key={chapter.id} className="rounded-lg border border-line bg-surface">
                                    <button className="button flex h-full w-full gap-3 p-3! text-left" onClick={() => start(chapter)}>
                                        <Icon name={chapter.icon} className="mt-0.5 h-6 w-6 text-accent" />
                                        <span className="min-w-0 flex-1">
                                            <span className="block font-bold">{t(`chapter.${chapter.id}.title`)}</span>
                                            <span className="block text-sm">{t(`chapter.${chapter.id}.text`)}</span>
                                            {settings.lessons[chapter.id] === 'done' && <span className="flex items-center gap-1 text-sm text-accent"><Icon name="check" className="h-4 w-4" />{t('tutorial.done')}</span>}
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </section>
                ))}
            </div>
        </div>
    );
}
