import { useState } from 'react';
import { hexRange } from '@mifarelab/core/bytes';
import { MARKER_COLORS, nextColor } from '@mifarelab/core/markers';
import { useApp } from '../state/useApp';
import { Panel } from './Resizer';
import Icon from './Icon';

const offset = (value) => `0x${value.toString(16).toUpperCase().padStart(3, '0')}`;

const MAX_INDENT = 4;

/**
 * Lists the markers of the card, those inside others below them, and names the current selection.
 * @param {Object|null} [props.text] Text under the selection, a name ready to use when all of it is selected
 * @param {ReactNode} [props.info] What to show about a touched byte. The form for its marker comes with `onName`, or with `onNameText` for its whole text
 */
export default function MarkerPanel({ dump, range, markers, text, info, onName, onNameText, onClose, onAdd, onUpdate, onRemove, onSelect }) {
    const { t } = useApp();
    const [label, setLabel] = useState(null); // Null until something is typed
    const [picked, setPicked] = useState(null); // Without a choice, each marker gets the next color
    const color = picked ?? nextColor(markers);
    const suggestion = text && range.start === text.start && range.end === text.end ? text.text.slice(0, 60) : '';
    const name = label ?? suggestion;
    const describe = ({ start, end }) => t('marker.offset', { start: offset(start), end: offset(end - 1) });
    const submit = (event) => {
        event.preventDefault();
        if (!name.trim()) return;
        onAdd({ label: name.trim(), color });
        setLabel(null);
        setPicked(null);
    };
    const close = onClose && <button type="button" className="button -my-1 ml-auto shrink-0" aria-label={t('window.close')} onClick={() => { setLabel(null); onClose(); }}><Icon name="close" className="h-4 w-4" /></button>;
    if (info) {
        return (
            <Panel as="aside" id="side" edge="left" min={240} reserve={320} className="side-panel shrink-0 border-l border-line w-72" inner="flex-col gap-2 overflow-auto p-4 max-phone:p-3" data-info-panel>
                <div className="flex items-center gap-1">
                    <button className="button active flex items-center gap-2" onClick={onName}><Icon name="bookmark" className="h-4 w-4" />{t('marker.add')}</button>
                    {onNameText && <button className="button flex items-center gap-2" onClick={onNameText}>{t('marker.addText')}</button>}
                    {close}
                </div>
                <div>{info}</div>
            </Panel>
        );
    }
    return (
        <Panel as="aside" id="side" edge="left" min={240} reserve={320} className="side-panel shrink-0 border-l border-line w-72" inner="flex-col gap-3 overflow-auto p-4">
            <h2 className="flex items-center gap-2 text-xl font-bold"><Icon name="bookmark" className="h-5 w-5 text-accent" />{t('marker.title')}{range && close}</h2>
            {range ? (
                <form className="flex flex-col gap-2" onSubmit={submit}>
                    {onClose && <span className="text-sm text-muted">{t('marker.extend')}</span>}
                    <span className="text-muted">{describe(range)}</span>
                    <span className="max-h-24 overflow-auto break-words">{hexRange(dump, range.start, range.end)}</span>
                    <input className="rounded-md border border-line bg-surface px-2 py-1" value={name} maxLength={60} placeholder={t('marker.name')} aria-label={t('marker.name')} onChange={(event) => setLabel(event.target.value)} />
                    <div className="flex items-center gap-1.5" role="group" aria-label={t('marker.color')}>
                        {MARKER_COLORS.map((option) => <button key={option} type="button" className={`h-5 w-5 rounded-full outline-offset-2 ${option === color ? 'outline-2 outline-ink' : ''}`} style={{ background: option }} aria-label={`${t('marker.color')} ${option}`} aria-pressed={option === color} onClick={() => setPicked(option)} />)}
                        <ColorPicker value={color} label={t('marker.custom')} onChange={setPicked} className="ml-auto" />
                    </div>
                    <button className="button active flex items-center justify-center gap-2" disabled={!name.trim()}><Icon name="save" className="h-4 w-4" />{t('marker.save')}</button>
                </form>
            ) : <p className="text-muted">{t('marker.hint')}</p>}
            <ul className="flex flex-col gap-1">
                {markers.map((marker) => (
                    <li key={marker.id} className={`flex items-center rounded-lg ${range && marker.start <= range.start && marker.end >= range.end ? 'bg-surface' : ''}`} style={{ marginLeft: `${Math.min(marker.parents.length, MAX_INDENT) * 0.75}rem` }}>
                        <ColorPicker value={marker.color} label={`${t('marker.change')}: ${marker.label}`} onChange={(next) => onUpdate(marker.id, { color: next })} />
                        <button className="button min-w-0 flex-1 text-left" onClick={() => onSelect(marker)}>
                            <span className="block truncate">{marker.label}</span>
                            <span className="block text-sm whitespace-nowrap text-muted">{offset(marker.start)}–{offset(marker.end - 1)}</span>
                            {marker.parents.length > 0 && <span className="block truncate text-sm text-muted" title={marker.parents.map((parent) => parent.label).reverse().join(' › ')}>{t('marker.inside', { names: marker.parents.at(-1).label })}</span>}
                        </button>
                        <button className="button" aria-label={`${t('marker.remove')}: ${marker.label}`} onClick={() => onRemove(marker.id)}><Icon name="trash" className="h-4 w-4" /></button>
                    </li>
                ))}
            </ul>
        </Panel>
    );
}

/** Color swatch that opens the color picker of the system. */
function ColorPicker({ value, label, onChange, className = '' }) {
    return <input type="color" className={`color-picker ${className}`} value={value} aria-label={label} title={label} onChange={(event) => onChange(event.target.value)} />;
}
