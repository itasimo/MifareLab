import { useApp } from '../state/useApp';
import { toAscii, toHex } from '@mifarelab/core/bytes';

/** Block or page number at the start of a row, or its place in the file, as the settings say. */
export function RowNumber({ value, number = value, size }) {
    const { settings: { rows } } = useApp();
    const text = rows === 'number' ? number : rows === 'hex' ? toHex(number) : (value * size).toString(16).toUpperCase().padStart(4, '0');
    return <span className="w-8 shrink-0 text-right text-muted select-none">{text}</span>;
}

/** Classes of a byte that ends a group of 2, 4 or 8. The style sheet leaves a space after the size chosen in the settings. */
const groupEnd = (index) => ([2, 4, 8].filter((count) => (index + 1) % count === 0).map((count) => `group-${count}`).join(' '));

/**
 * Hex bytes of a range.
 * @param {(index: number) => Object} [props.byteProps] Extra props for the byte at an absolute offset; `text` replaces its digits
 */
export function HexBytes({ dump: { bytes, known }, start, end, byteProps }) {
    return Array.from({ length: end - start }, (_, i) => {
        const index = start + i;
        const { className = '', text, ...props } = byteProps?.(index) ?? {};
        return <span key={index} data-byte={index} className={`byte ${groupEnd(index)} ${known[index] ? '' : 'text-muted'} ${className}`} {...props}>{text ?? (known[index] ? toHex(bytes[index]) : '--')}</span>;
    });
}

export function AsciiBytes({ dump: { bytes, known }, start, end }) {
    const text = Array.from({ length: end - start }, (_, i) => (known[start + i] ? toAscii(bytes[start + i]) : ' ')).join('');
    return <span className="ascii whitespace-pre text-muted">{text}</span>;
}
