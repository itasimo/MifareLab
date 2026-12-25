import { useState } from 'react';
import { useApp } from './useApp';

/** Like useState, but while the tour runs the value comes from its current step. */
export function useStage(name, initial) {
    const { stage } = useApp();
    const [value, setValue] = useState(initial);
    if (!stage) return [value, setValue];
    return [stage[name] ?? (typeof initial === 'function' ? initial() : initial), setValue];
}
