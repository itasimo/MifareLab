import { useEffect, useMemo, useRef } from 'react';
import { blocksIn, firstBlockOf } from '@mifarelab/core/classic';
import { getAccess } from '@mifarelab/core/dump';
import { resolveStep } from '../tutorial';
import { useApp } from '../state/useApp';
import { Panel } from './Resizer';
import { AccessTable } from './FieldPopup';
import { Fields } from './GuidePanel';
import Icon from './Icon';

const NEXT_PAGES = [['analyze', 'search'], ['content', 'file'], ['diff', 'compare'], ['guide', 'book']];

/** Guided lesson about the open file, one step at a time. The hex view lights up the bytes it talks about. */
export default function TutorialPanel({ dump, onNavigate }) {
    const { t, tutorial, moveTutorial, closeTutorial, openGuide } = useApp();
    const step = useMemo(() => resolveStep(tutorial, dump), [tutorial, dump]);
    const { chapters, index } = tutorial;
    const { steps, chapter } = step;
    const last = index === steps.length - 1;
    const position = chapter ? chapters.indexOf(chapter) : chapters.length - 1;
    const nextChapter = steps.findIndex((other, i) => i > index && other.chapter !== chapter);
    const body = useRef(null);
    useEffect(() => body.current.focus(), [index]);
    const access = step.sector !== undefined && getAccess(dump, step.sector);
    return (
        <Panel as="aside" id="side" edge="left" min={240} reserve={320} className="side-panel shrink-0 border-l border-line w-96" inner="flex-col" aria-label={t('nav.tutorial')}>
            <div className="flex items-center gap-2 border-b border-line p-2 pl-4">
                <Icon name="lesson" className="h-6 w-6 text-accent" />
                <div className="min-w-0 flex-1 leading-tight">
                    <h2 className="truncate font-bold">{t(chapter ? `chapter.${chapter}.title` : 'nav.tutorial')}</h2>
                    <p className="text-sm text-muted">{t('tutorial.position', { chapter: position + 1, chapters: chapters.length, step: index + 1, steps: steps.length })}</p>
                </div>
                <button className="button" aria-label={t('tutorial.close')} title={t('tutorial.close')} onClick={closeTutorial}><Icon name="close" /></button>
            </div>
            <div className="h-1 bg-surface"><div className="h-full bg-accent transition-[width]" style={{ width: `${((index + 1) / steps.length) * 100}%` }} /></div>
            <div key={index} ref={body} tabIndex={-1} className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4 outline-none select-text">
                <h3 className="text-xl font-bold">{t(`lesson.${step.id}.title`)}</h3>
                {t(`lesson.${step.id}.text`, step.vars).split('\n').map((text) => <p key={text}>{text}</p>)}
                {step.lines.length > 0 && <FileLines lines={step.lines} />}
                {step.missing && <Here><p className="text-muted">{t('tutorial.missing')}</p></Here>}
                {step.note && <Here><p>{t(`tutorial.${step.note[0]}`, step.note[1])}</p></Here>}
                {step.unit !== undefined && <Here><Fields dump={dump} unit={step.unit} kinds={step.kinds} blockTopic={step.topic} onOpen={(topic) => openGuide({ topic })} /></Here>}
                {access?.valid && <div className="text-sm"><AccessTable groups={access.groups} first={firstBlockOf(step.sector)} count={blocksIn(step.sector)} keys="AB" compact /></div>}
                {step.topic && <button className="button flex items-center gap-2 self-start border border-line" onClick={() => openGuide({ topic: step.topic })}><Icon name="book" className="h-4 w-4 text-accent" />{t('tutorial.more', { name: t(`topic.${step.topic}.title`) })}</button>}
                {last && NEXT_PAGES.map(([page, icon]) => (
                    <button key={page} className="button flex items-start gap-3 border border-line p-3! text-left" onClick={() => { closeTutorial(); onNavigate(page); }}>
                        <Icon name={icon} className="mt-0.5 h-5 w-5 text-accent" /><span><span className="block font-bold">{t(`nav.${page}`)}</span>{t(`tutorial.next.${page}`)}</span>
                    </button>
                ))}
            </div>
            <div className="flex items-center gap-2 border-t border-line p-2">
                <button className="button flex items-center gap-1" disabled={!index} onClick={() => moveTutorial(index - 1)}><Icon name="back" className="h-4 w-4" />{t('tutorial.back')}</button>
                {!last && <button className="button text-muted" onClick={() => moveTutorial(nextChapter, chapter)}>{t('tutorial.skip')}</button>}
                <button className="button active ml-auto flex items-center gap-1 px-4!" onClick={() => (last ? closeTutorial() : moveTutorial(index + 1))}>{t(last ? 'tutorial.finish' : 'tutorial.forward')}{!last && <Icon name="next" className="h-4 w-4" />}</button>
            </div>
        </Panel>
    );
}

function Here({ children }) {
    const { t } = useApp();
    return <section className="rounded-lg bg-surface p-3"><h4 className="mb-1 text-sm font-bold text-accent">{t('tutorial.here')}</h4>{children}</section>;
}

/** Lines of the original file, as a text editor would show them. */
function FileLines({ lines }) {
    const { t } = useApp();
    return (
        <section className="rounded-lg bg-surface p-3">
            <h4 className="mb-1 text-sm font-bold text-accent">{t('tutorial.file')}</h4>
            <div className="overflow-x-auto text-sm whitespace-pre">
                {lines.map(([number, text]) => <div key={number}><span className="mr-3 inline-block w-6 text-right text-muted select-none">{number}</span>{text}</div>)}
            </div>
        </section>
    );
}
