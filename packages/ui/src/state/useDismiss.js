import { useEffect } from 'react';

/** Closes a menu with Escape or with a press outside of it. `root` is the ref of the element that holds the menu and its button. */
export function useDismiss(root, open, setOpen) {
    useEffect(() => {
        if (!open) return undefined;
        const close = (event) => {
            if (event.key === 'Escape' || (event.type === 'pointerdown' && !root.current.contains(event.target))) setOpen(false);
        };
        window.addEventListener('pointerdown', close);
        window.addEventListener('keydown', close);
        return () => {
            window.removeEventListener('pointerdown', close);
            window.removeEventListener('keydown', close);
        };
    }, [root, open, setOpen]);
}
