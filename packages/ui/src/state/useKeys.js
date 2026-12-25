import { useCallback, useState } from 'react';
import { PUBLIC_KEYS, parseKeys } from '@mifarelab/core/keys';
import { readJson, writeJson } from './storage';

/** More would keep the card on the phone for minutes. */
export const MAX_KEYS = 500;

/** Keys of the user's own cards, tried before the public ones when a card is read. They stay on the device. */
export function useKeys() {
    const [keys, setKeys] = useState(() => {
        const saved = readJson('keys', []);
        return Array.isArray(saved) ? parseKeys(saved.join('\n')) : [];
    });
    const saveKeys = useCallback((next) => {
        const own = next.filter((key) => !PUBLIC_KEYS.includes(key)).slice(0, MAX_KEYS);
        writeJson('keys', own);
        setKeys(own);
    }, []);
    return { keys, saveKeys };
}
