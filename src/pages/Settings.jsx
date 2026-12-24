import Icon from '../components/Icon';
import { LANGUAGES } from '../lang';
import { isDesktop } from '../platform';
import { useApp } from '../state/useApp';

/** Settings apply immediately and are saved automatically. */
export default function Settings() {
    const { t, settings, updateSettings } = useApp();
    return (
        <div className="mx-auto flex h-full max-w-xl flex-col gap-6 overflow-auto p-5">
            <h1 className="text-2xl font-bold">{t('nav.settings')}</h1>
            <Choice
                label={t('settings.theme')}
                name="theme"
                value={settings.theme}
                options={['light', 'dark'].map((theme) => [theme, t(`settings.themes.${theme}`), theme === 'light' ? 'sun' : 'moon'])}
                onChange={(theme) => updateSettings({ theme })}
            />
            <Choice
                label={t('settings.lang')}
                name="lang"
                value={settings.lang}
                options={Object.entries(LANGUAGES).map(([code, { name }]) => [code, name])}
                onChange={(lang) => updateSettings({ lang })}
            />
            {isDesktop && (
                <label className="flex items-center justify-between">
                    {t('settings.devTools')}
                    <input type="checkbox" checked={settings.devTools} onChange={(event) => updateSettings({ devTools: event.target.checked })} />
                </label>
            )}
        </div>
    );
}

function Choice({ label, name, value, options, onChange }) {
    return (
        <fieldset className="flex items-center justify-between">
            <legend className="float-left">{label}</legend>
            <div className="flex gap-1 rounded-lg bg-surface p-1">
                {options.map(([id, text, icon]) => (
                    <label key={id} className="button relative flex cursor-pointer items-center gap-1.5 has-checked:bg-raised has-checked:font-bold has-focus-visible:outline-2">
                        <input type="radio" className="sr-only" name={name} checked={value === id} onChange={() => onChange(id)} />
                        {icon && <Icon name={icon} className="h-4 w-4" />}{text}
                    </label>
                ))}
            </div>
        </fieldset>
    );
}
