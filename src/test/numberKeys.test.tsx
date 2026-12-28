// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { useState } from 'react';
import { useNumberKeys } from '../hooks/useNumberKeys';
import { LockScreen } from '../components/Security/LockScreen';
import { useFinanceStore } from '../store/useFinanceStore';

afterEach(cleanup);
const type = (...keys: string[]) => keys.forEach((key) => fireEvent.keyDown(document.activeElement ?? document.body, { key }));

function Pad({ always, onDone }: { always?: boolean; onDone?: () => void }) {
    const [v, setV] = useState('');
    useNumberKeys({ onNumber: (n) => setV(v + n), onDelete: () => setV(v.slice(0, -1)), decimal: true, always, onDone });
    return <><output>{v}</output><input /></>;
}

describe('useNumberKeys', () => {
    it('takes digits, a decimal point and Backspace; ignores letters and shortcuts', () => {
        const { container } = render(<Pad />);
        type('1', '2', 'a', '.', '5', '9', 'Backspace');
        fireEvent.keyDown(document.body, { key: '7', ctrlKey: true });
        expect(container.querySelector('output')!.textContent).toBe('12.5');
    });
    it('leaves keys to a text box in use, unless the pad covers the page', () => {
        const page = render(<Pad />);
        page.container.querySelector('input')!.focus();
        type('1');
        expect(page.container.querySelector('output')!.textContent).toBe('');
        cleanup();
        const done = vi.fn();
        const pad = render(<Pad always onDone={done} />);
        pad.container.querySelector('input')!.focus();
        type('1', 'Enter');
        expect(pad.container.querySelector('output')!.textContent).toBe('1');
        expect(done).toHaveBeenCalledOnce();
    });
});

describe('LockScreen', () => {
    it('unlocks with a passcode typed on the keyboard, and takes the focus off the page behind', () => {
        const unlockApp = vi.fn(async () => true);
        useFinanceStore.setState({ unlockApp, useBiometrics: false });
        const behind = document.body.appendChild(document.createElement('input'));
        behind.focus();
        render(<LockScreen />);
        expect(document.activeElement).toBe(document.body);
        type('1', '2', '9', 'Backspace', '3', '4');
        expect(unlockApp).toHaveBeenCalledExactlyOnceWith('1234');
        behind.remove();
    });
});
