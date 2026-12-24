import Icon from '../components/Icon';
import InfoButton from '../components/InfoButton';
import { CLASSIC_CARDS, ULTRALIGHT_CARDS } from '../core/cards';
import { FORMATS } from '../core/formats';
import { DEMOS, demoFiles } from '../demo';
import { useApp } from '../state/useApp';

const CARDS = [...CLASSIC_CARDS, ...ULTRALIGHT_CARDS];

/** Example files by format, to try the app without a card. */
export default function Demos({ onNavigate }) {
    const { t, loadFiles, saveText } = useApp();
    const open = (demo) => {
        loadFiles(demoFiles(demo));
        onNavigate(demo.page);
    };
    const save = async (demo) => {
        for (const { name, bytes } of demoFiles(demo)) await saveText(name, bytes);
    };
    return (
        <div className="h-full overflow-auto p-5">
            <div className="mx-auto flex max-w-5xl flex-col gap-6">
                <header>
                    <h1 className="flex items-center gap-2 text-2xl font-bold">{t('nav.demos')}<InfoButton topic="formats" /></h1>
                    <p className="text-muted">{t('demo.intro')}</p>
                </header>
                {FORMATS.map((format) => (
                    <section key={format.id}>
                        <h2 className="mb-2 text-lg font-bold">{format.name}</h2>
                        <ul className="grid grid-cols-[repeat(auto-fill,minmax(19rem,1fr))] gap-3">
                            {DEMOS.filter((demo) => demo.format === format.id).map((demo) => (
                                <li key={demo.id} className="flex rounded-lg border border-line bg-surface">
                                    <button className="button flex min-w-0 flex-1 gap-3 p-3! text-left" onClick={() => open(demo)}>
                                        <Icon name={demo.icon} className="mt-0.5 h-6 w-6 text-accent" />
                                        <span className="min-w-0">
                                            <span className="block font-bold">{t(`demo.${demo.id}.title`)}</span>
                                            <span className="block text-sm text-accent">{CARDS.find(({ id }) => id === demo.card).name}</span>
                                            <span className="block text-sm">{t(`demo.${demo.id}.text`)}</span>
                                            {Object.keys(demo.files).map((name) => <span key={name} className="block truncate text-sm text-muted">{name}</span>)}
                                        </span>
                                    </button>
                                    <button className="button self-start p-3!" aria-label={t('demo.save', { name: t(`demo.${demo.id}.title`) })} title={t('demo.save', { name: t(`demo.${demo.id}.title`) })} onClick={() => save(demo)}><Icon name="save" className="h-4 w-4" /></button>
                                </li>
                            ))}
                        </ul>
                    </section>
                ))}
            </div>
        </div>
    );
}
