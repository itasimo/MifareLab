import { useApp } from '../state/useApp';
import Icon from './Icon';

const KEYS = ['0', '1', '2', '3', '4', '5', '6', '7', 'Backspace', '8', '9', 'A', 'B', 'C', 'D', 'E', 'F', 'ArrowRight'];
const ICONS = { Backspace: 'back', ArrowRight: 'next' };

/** Hex digits for a touch screen, whose own keyboard would hide half of the bytes: below them, or beside them where the page is wide. */
export default function HexPad({ onKey }) {
    const { t } = useApp();
    return (
        <div className="grid w-48 shrink-0 grid-cols-3 content-start gap-1 border-l border-line bg-surface p-1 select-none low:auto-rows-fr low:content-stretch max-phone:w-auto max-phone:grid-cols-9 max-phone:border-t max-phone:border-l-0" role="group" aria-label={t('edit.pad')}>
            {KEYS.map((key) => (
                <button key={key} className="rounded-md bg-raised py-2 text-lg low:py-0 active:bg-accent active:text-base" aria-label={ICONS[key] ? t(`edit.${key === 'Backspace' ? 'previous' : 'next'}`) : key} onPointerDown={(event) => event.preventDefault()} onClick={() => onKey(key)}>
                    {ICONS[key] ? <Icon name={ICONS[key]} className="mx-auto h-5 w-5" /> : key}
                </button>
            ))}
        </div>
    );
}
