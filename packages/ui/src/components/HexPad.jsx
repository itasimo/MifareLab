import { useApp } from '../state/useApp';
import Icon from './Icon';

const KEYS = ['0', '1', '2', '3', '4', '5', '6', '7', 'Backspace', '8', '9', 'A', 'B', 'C', 'D', 'E', 'F', 'ArrowRight'];
const ICONS = { Backspace: 'back', ArrowRight: 'next' };

/** Hex digits for a phone, whose own keyboard would hide half of the bytes. */
export default function HexPad({ onKey }) {
    const { t } = useApp();
    return (
        <div className="grid shrink-0 grid-cols-9 gap-1 border-t border-line bg-surface p-1 select-none" role="group" aria-label={t('edit.pad')}>
            {KEYS.map((key) => (
                <button key={key} className="rounded-md bg-raised py-2 text-lg active:bg-accent active:text-base" aria-label={ICONS[key] ? t(`edit.${key === 'Backspace' ? 'previous' : 'next'}`) : key} onPointerDown={(event) => event.preventDefault()} onClick={() => onKey(key)}>
                    {ICONS[key] ? <Icon name={ICONS[key]} className="mx-auto h-5 w-5" /> : key}
                </button>
            ))}
        </div>
    );
}
