/** The bytes 4D 4C, "ML", a row for each half byte. */
const BITS = [0x4, 0xD, 0x4, 0xC];

/** The icon of the app, like `design/icon.svg`. Below 48 pixels the bits are too small to see: without `bits` there are four squares, like in `design/icon-small.svg`. */
export default function Logo({ className, bits = false }) {
    const top = bits ? 26.9 : 25.5;
    return (
        <svg className={className} viewBox="0 0 64 64" fill="#fff" stroke="#fff" strokeWidth="0" strokeLinejoin="round" aria-hidden="true">
            <rect width="64" height="64" rx="14" fill="#0b0b0b" />
            <path d={`M41 ${top}H51.5V15.5a5 5 0 0 0-5-5H15.5a5 5 0 0 0-5 5V48.5a5 5 0 0 0 5 5H37L51.5 39V${top + 7}`} fill="none" strokeWidth="4" />
            <path d="M55 45.5V51a5 5 0 0 1-5 5H44.5Z" strokeWidth="1.5" />
            {bits
                ? BITS.flatMap((half, y) => [8, 4, 2, 1].map((bit, x) => <rect key={`${x} ${y}`} x={19.4 + x * 6.1} y={18.8 + y * 6.1} width="4.6" height="4.6" rx="0.9" opacity={half & bit ? 1 : 0.24} />))
                : [21.5, 34].flatMap((x) => [21.5, 34].map((y) => <rect key={`${x} ${y}`} x={x} y={y} width="8" height="8" rx="1.4" />))}
        </svg>
    );
}
