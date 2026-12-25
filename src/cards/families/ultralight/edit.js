import { isKnown } from '../../../core/bytes';

/** Updates the check bytes of the UID. */
export function edit(_before, after, index, put, fix) {
    const { bytes, known } = after;
    if (index === 3 || index > 7) return;
    if (after.meta.uid) after.meta.uid = Uint8Array.from([...bytes.slice(0, 3), ...bytes.slice(4, 8)]);
    if (!fix) return;
    if (index < 3 && isKnown(known, 0, 3)) put(3, 0x88 ^ bytes[0] ^ bytes[1] ^ bytes[2]);
    if (index > 3 && isKnown(known, 4, 8)) put(8, bytes[4] ^ bytes[5] ^ bytes[6] ^ bytes[7]);
}
