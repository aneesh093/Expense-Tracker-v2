import { describe, it, expect, beforeEach } from 'vitest';
import { setPasscode, verifyPasscode, hasPasscode, upgradeLegacyPasscode, lockoutRemaining, shouldLockOnReturn, getAutoLockMinutes, setAutoLockMinutes } from './security';

const store = new Map<string, string>();
beforeEach(() => {
    store.clear();
    globalThis.localStorage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
    } as Storage;
});

describe('passcode', () => {
    it('stores a salted hash, never the digits', async () => {
        await setPasscode('1234');
        const all = [...store.values()].join(' ');
        expect(all).not.toContain('1234');
        expect(hasPasscode()).toBe(true);
        expect(await verifyPasscode('1234')).toBe(true);
        expect(await verifyPasscode('4321')).toBe(false);
    });

    it('two devices with the same code store different values', async () => {
        await setPasscode('1234');
        const first = store.get('finance-passcode-hash');
        await setPasscode('1234');
        expect(store.get('finance-passcode-hash')).not.toBe(first);
    });

    it('upgrades an old plain-text passcode', async () => {
        store.set('finance-passcode', '2580');
        await upgradeLegacyPasscode();
        expect(store.has('finance-passcode')).toBe(false);
        expect(await verifyPasscode('2580')).toBe(true);
    });

    it('waits after 5 wrong tries, longer each time, and resets on success', async () => {
        await setPasscode('1234');
        const t = 1_000_000;
        for (let i = 0; i < 4; i++) expect(await verifyPasscode('0000', t)).toBe(false);
        expect(lockoutRemaining(t)).toBe(0);
        await verifyPasscode('0000', t);
        expect(lockoutRemaining(t)).toBe(30_000);
        expect(await verifyPasscode('1234', t + 1000)).toBe(false); // even the right code waits
        await verifyPasscode('0000', t + 30_000);
        expect(lockoutRemaining(t + 30_000)).toBe(60_000);
        expect(await verifyPasscode('1234', t + 90_000)).toBe(true);
        expect(lockoutRemaining(t + 90_000)).toBe(0);
    });

    it('removing the passcode removes the fingerprint passkey too', async () => {
        await setPasscode('1234');
        store.set('finance-biometric-credential', 'abc');
        await setPasscode(null);
        expect(hasPasscode()).toBe(false);
        expect(store.has('finance-biometric-credential')).toBe(false);
    });
});

describe('auto-lock', () => {
    it('defaults to 1 minute and locks once that has passed', () => {
        expect(getAutoLockMinutes()).toBe(1);
        expect(shouldLockOnReturn(0, 59_000, 1)).toBe(false);
        expect(shouldLockOnReturn(0, 60_000, 1)).toBe(true);
        expect(shouldLockOnReturn(0, 1, 0)).toBe(true);
        expect(shouldLockOnReturn(0, 10 ** 9, -1)).toBe(false);
        setAutoLockMinutes(5);
        expect(getAutoLockMinutes()).toBe(5);
    });
});
