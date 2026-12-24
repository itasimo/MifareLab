import { toAscii, toHex } from '../core/bytes';

/** Block or page number at the start of a row. */
export const RowNumber = ({ value }) => <span className="w-8 shrink-0 text-right text-muted select-none">{value}</span>;

/**
 * Hex bytes of a range.
 * @param {(index: number) => Object} [props.byteProps] Extra props for the byte at an absolute offset; `text` replaces its digits
 */
export function HexBytes({ dump: { bytes, known }, start, end, byteProps }) {
    return Array.from({ length: end - start }, (_, i) => {
        const index = start + i;
        const { className = '', text, ...props } = byteProps?.(index) ?? {};
        return <span key={index} data-byte={index} className={`byte ${known[index] ? '' : 'text-muted'} ${className}`} {...props}>{text ?? (known[index] ? toHex(bytes[index]) : '--')}</span>;
    });
}

export function AsciiBytes({ dump: { bytes, known }, start, end }) {
    const text = Array.from({ length: end - start }, (_, i) => (known[start + i] ? toAscii(bytes[start + i]) : ' ')).join('');
    return <span className="whitespace-pre text-muted">{text}</span>;
}
