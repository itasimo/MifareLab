import { ACCENTS } from '../state/settings';
import { LANGUAGES } from '../lang';
import { useApp } from '../state/useApp';
import Icon from './Icon';
import { LayoutDrawing } from './Menu';

const ICONS = { light: 'sun', dark: 'moon', system: 'settings' };
/** Longer lists fit better in a menu. */
const MAX_BUTTONS = 5;

/** The control of one setting, as described in state/settings.js. */
export default function SettingInput({ item: { id, type, options }, labels }) {
    const { t, settings, updateSettings, theme } = useApp();
    const value = settings[id];
    const change = (next) => updateSettings({ [id]: next });
    const label = t(`settings.${id}.name`);
    const nameOf = (option) => (id === 'lang' ? LANGUAGES[option].name : labels?.[option] ?? t(`settings.option.${id}.${option}`));
    if (type === 'switch') return <input type="checkbox" role="switch" className="switch" aria-label={label} checked={value} onChange={(event) => change(event.target.checked)} />;
    if (type === 'color') {
        const isOwn = !Object.hasOwn(ACCENTS, value);
        return (
            <div className="flex items-center gap-1.5" role="radiogroup" aria-label={label}>
                {Object.entries(ACCENTS).map(([name, [dark, light]]) => (
                    <label key={name} className="swatch" style={{ '--swatch': theme === 'dark' ? dark : light }} title={t(`settings.option.accent.${name}`)}>
                        <input type="radio" name={`setting-${id}`} className="sr-only" aria-label={t(`settings.option.accent.${name}`)} checked={value === name} onChange={() => change(name)} />
                    </label>
                ))}
                <input type="color" className={`color-picker ${isOwn ? 'outline-2 outline-offset-2 outline-ink' : ''}`} aria-label={t('settings.option.accent.custom')} title={t('settings.option.accent.custom')} value={isOwn ? value : ACCENTS[value][theme === 'dark' ? 0 : 1]} onChange={(event) => change(event.target.value)} />
            </div>
        );
    }
    if (options.length > MAX_BUTTONS) return <select className="rounded-md border border-line bg-surface px-2 py-1" aria-label={label} value={value} onChange={(event) => change(event.target.value)}>{options.map((option) => <option key={option} value={option}>{nameOf(option)}</option>)}</select>;
    return (
        <div className="flex flex-wrap gap-1 rounded-lg bg-surface p-1" role="radiogroup" aria-label={label}>
            {options.map((option) => (
                <label key={option} className="button relative flex cursor-pointer items-center gap-1.5 has-checked:bg-raised has-checked:font-bold has-focus-visible:outline-2">
                    <input type="radio" className="sr-only" name={`setting-${id}`} value={option} checked={value === option} onChange={() => change(option)} />
                    {id === 'theme' && <Icon name={ICONS[option]} className="h-4 w-4" />}{id === 'layout' && <LayoutDrawing layout={option} className="h-5" />}{nameOf(option)}
                </label>
            ))}
        </div>
    );
}
