import { useEffect, useRef, useState } from 'react';
import { LANGUAGES } from '../lang';
import { LEVELS, isOffered, levelOf, settingOf } from '../state/settings';
import { useApp } from '../state/useApp';
import { useLow, usePhone } from '../state/usePhone';
import Icon from './Icon';
import Logo from './Logo';
import { LayoutDrawing } from './Menu';
import SettingInput from './SettingInput';

const ALL_STEPS = ['lang', 'theme', 'comfort', 'layout', 'level', 'habits', 'ready'];
/** Settings each step offers under its main choice. */
const EXTRA = { theme: ['accent'], comfort: ['scale', 'density', 'hexCase', 'grouping'], habits: ['startPage', 'dates', 'zone', 'decimal', 'reopen', 'autoProject'] };
const THEMES = [['light', 'sun'], ['dark', 'moon'], ['system', 'settings']];
const LEVEL_ICONS = { beginner: 'lesson', both: 'waves', expert: 'code' };
const CARD = 'relative flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-line bg-base p-4 hover:bg-surface has-checked:border-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2';

/** First start: the choices that matter most, then the tour. They apply at once, so the window itself is the preview. */
export default function Welcome({ onTour }) {
    const { t, settings, updateSettings } = useApp();
    const [index, setIndex] = useState(0);
    // A phone has a menu of its own.
    const [phone, low] = [usePhone(), useLow()];
    const STEPS = phone || low ? ALL_STEPS.filter((id) => id !== 'layout') : ALL_STEPS;
    const step = STEPS[index];
    const root = useRef(null);
    useEffect(() => (root.current.querySelector('input:checked') ?? root.current.querySelector('button.active')).focus(), [index]);
    const finish = () => updateSettings({ welcomed: true });
    const next = (event) => {
        event.preventDefault();
        if (index < STEPS.length - 1) setIndex(index + 1);
        else {
            finish();
            onTour();
        }
    };
    return (
        <main className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4 low:p-2">
            <div className="waves" aria-hidden="true"><span /><span /><span /><span /></div>
            <form ref={root} className="relative flex max-h-full w-full max-w-2xl flex-col items-center gap-4 p-2 text-center max-phone:h-full max-phone:p-0 low:gap-2 low:p-0" onSubmit={next}>
                <div className="flex shrink-0 items-center gap-3 text-3xl font-bold max-phone:pt-4 low:hidden"><Logo bits className="h-14 w-14" />MifareLab</div>
                <div key={step} className="tour-text flex min-h-0 w-full flex-col items-center gap-3 overflow-auto p-1 max-phone:flex-1 max-phone:before:m-auto max-phone:after:m-auto">
                    <h1 className="text-2xl">{t(`welcome.${step}.title`)}</h1>
                    <p className="max-w-lg text-muted">{t(`welcome.${step}.text`)}</p>
                    {step === 'lang' && (
                        <div className="grid w-full grid-cols-3 max-phone:grid-cols-1 gap-3" role="radiogroup" aria-label={t('settings.lang.name')}>
                            {Object.entries(LANGUAGES).map(([code, { name, strings }]) => (
                                <label key={code} className={CARD} lang={code}>
                                    <input type="radio" name="lang" className="sr-only" checked={settings.lang === code} onChange={() => updateSettings({ lang: code })} />
                                    <span className="text-2xl font-bold">{strings.welcome.hello}</span>
                                    <span className="text-muted">{name}</span>
                                </label>
                            ))}
                        </div>
                    )}
                    {step === 'theme' && (
                        <div className="grid w-full grid-cols-3 max-phone:grid-cols-1 gap-3" role="radiogroup" aria-label={t('settings.theme.name')}>
                            {THEMES.map(([theme, icon]) => (
                                <label key={theme} className={CARD}>
                                    <input type="radio" name="theme" className="sr-only" checked={settings.theme === theme} onChange={() => updateSettings({ theme })} />
                                    {theme === 'system' ? <span className="flex w-full gap-1"><Preview theme="light" /><Preview theme="dark" /></span> : <Preview theme={theme} />}
                                    <span className="mt-1 flex items-center gap-2 text-lg font-bold"><Icon name={icon} />{t(`settings.option.theme.${theme}`)}</span>
                                </label>
                            ))}
                        </div>
                    )}
                    {step === 'layout' && (
                        <div className="grid w-full grid-cols-2 gap-3" role="radiogroup" aria-label={t('settings.layout.name')}>
                            {settingOf('layout').options.map((layout) => (
                                <label key={layout} className={`${CARD} flex-row! gap-4! p-3! text-left`}>
                                    <input type="radio" name="layout" className="sr-only" checked={settings.layout === layout} onChange={() => updateSettings({ layout })} />
                                    <LayoutDrawing layout={layout} className="w-24 shrink-0" />
                                    <span><span className="block text-lg font-bold">{t(`settings.option.layout.${layout}`)}</span><span className="block text-sm text-muted">{t(`welcome.layout.${layout}`)}</span></span>
                                </label>
                            ))}
                        </div>
                    )}
                    {step === 'level' && (
                        <div className="grid w-full grid-cols-3 max-phone:grid-cols-1 gap-3" role="radiogroup" aria-label={t('welcome.level.title')}>
                            {['beginner', 'both', 'expert'].map((level) => (
                                <label key={level} className={CARD}>
                                    <input type="radio" name="level" className="sr-only" checked={levelOf(settings) === level} onChange={() => updateSettings(LEVELS[level])} />
                                    <Icon name={LEVEL_ICONS[level]} className="h-8 w-8 text-accent" />
                                    <span className="text-lg font-bold">{t(`welcome.level.${level}`)}</span>
                                    <span className="text-sm text-muted">{t(`welcome.level.${level}Text`)}</span>
                                </label>
                            ))}
                        </div>
                    )}
                    {EXTRA[step] && (
                        <div className="flex w-full flex-col rounded-xl border border-line bg-base px-4">
                            {EXTRA[step].filter((id) => isOffered(settingOf(id))).map((id) => <div key={id} data-setting={id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-line py-2 not-last:border-b"><span>{t(`settings.${id}.name`)}</span><SettingInput item={settingOf(id)} /></div>)}
                        </div>
                    )}
                    {step === 'comfort' && <div className="w-full rounded-xl border border-line bg-base p-3 text-left" aria-hidden="true">{SAMPLE_ROWS.map(([number, bytes]) => <div key={number} className="row row-16 max-phone:[--around:5rem]"><span className="w-8 text-right text-muted">{number}</span><span className="flex">{bytes.map((byte, i) => <span key={i} className="byte">{byte}</span>)}</span></div>)}</div>}
                </div>
                <div className="flex w-full shrink-0 items-center gap-2 max-phone:flex-wrap max-phone:justify-between">
                    {index > 0 && <button type="button" className="button flex items-center gap-1" onClick={() => setIndex(index - 1)}><Icon name="back" className="h-4 w-4" />{t('tutorial.back')}</button>}
                    {step === 'ready' && <button type="button" className="button ml-auto text-muted" onClick={finish}>{t('welcome.skip')}</button>}
                    <button className={`button active flex items-center gap-1 px-5! py-2! text-lg ${step === 'ready' ? 'max-phone:order-first max-phone:w-full max-phone:justify-center' : 'ml-auto'}`}>{t(step === 'ready' ? 'welcome.tour' : 'tutorial.forward')}<Icon name="next" className="h-4 w-4" /></button>
                </div>
                <ol className="flex shrink-0 gap-2" aria-hidden="true">{STEPS.map((id, i) => <li key={id} className={`h-2 rounded-full transition-all ${i === index ? 'w-6 bg-accent' : 'w-2 bg-raised'}`} />)}</ol>
            </form>
        </main>
    );
}

const SAMPLE = [['uid', 'DE C0'], ['value', 'E2 04'], ['keyA', 'FF FF']];
const SAMPLE_ROWS = [[4, '44 45 4D 4F 20 54 52 41 4E 53 49 54 00 00 00 00'], [5, 'E2 04 00 00 1D FB FF FF E2 04 00 00 05 FA 05 FA']].map(([number, bytes]) => [number, bytes.split(' ')]);

/** A few colored bytes, drawn in the colors of a theme. */
function Preview({ theme }) {
    return (
        <span className={`${theme} flex w-full flex-col gap-1 rounded-lg border border-line bg-base p-2 text-ink max-phone:flex-row max-phone:justify-center max-phone:text-sm max-phone:whitespace-nowrap`} aria-hidden="true">
            {SAMPLE.map(([kind, bytes]) => <span key={kind} className="field w-fit px-1" data-kind={kind}>{bytes}</span>)}
        </span>
    );
}
