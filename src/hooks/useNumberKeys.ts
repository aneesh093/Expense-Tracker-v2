import { useEffect } from 'react';

const isField = (el: Element | null) =>
    el instanceof HTMLElement && (el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName));

export interface NumberKeys {
    /** "0" to "9", or "." when `decimal` is set */
    onNumber: (key: string) => void;
    onDelete: () => void;
    /** Enter or Escape; left alone when not given */
    onDone?: () => void;
    decimal?: boolean;
    enabled?: boolean;
    /** Take the keys even while a text box has the focus, for a pad that covers the page */
    always?: boolean;
}

/** Lets an on-screen number pad be used from a keyboard too (number row or numeric keypad). */
export function useNumberKeys({ onNumber, onDelete, onDone, decimal = false, enabled = true, always = false }: NumberKeys) {
    // No dependency list: each key must act on what the previous one left behind
    useEffect(() => {
        if (!enabled) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
            if (!always && isField(document.activeElement)) return;
            let act: (() => void) | undefined;
            if (/^[0-9]$/.test(e.key)) act = () => onNumber(e.key);
            else if (decimal && (e.key === '.' || e.key === ',')) act = () => onNumber('.');
            else if (e.key === 'Backspace') act = onDelete;
            else if (onDone && (e.key === 'Enter' || e.key === 'Escape')) act = onDone;
            if (!act) return;
            e.preventDefault(); // also stops Enter pressing the pad button that was clicked last
            if (e.repeat && e.key !== 'Backspace') return;
            act();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });
}
