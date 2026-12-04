import { describe, it, expect, beforeEach } from 'vitest';
import { isBackupDue, getBackupFrequency, setBackupFrequency } from './backupSchedule';

const at = (day: number, hour: number) => new Date(2026, 11, day, hour);

describe('isBackupDue', () => {
    it('waits until 9 PM', () => {
        expect(isBackupDue(at(10, 20), null, 'daily')).toBe(false);
        expect(isBackupDue(at(10, 21), null, 'daily')).toBe(true);
    });
    it('daily: once per calendar day', () => {
        expect(isBackupDue(at(10, 22), at(10, 21), 'daily')).toBe(false);
        expect(isBackupDue(at(11, 21), at(10, 23), 'daily')).toBe(true);
    });
    it('weekly: after 7 days, counting a manual backup in between', () => {
        expect(isBackupDue(at(16, 22), at(10, 21), 'weekly')).toBe(false);
        expect(isBackupDue(at(17, 21), at(10, 21), 'weekly')).toBe(true);
    });
    it('never when off', () => {
        expect(isBackupDue(at(10, 23), null, 'off')).toBe(false);
    });
});

describe('backup frequency setting', () => {
    const store = new Map<string, string>();
    beforeEach(() => {
        store.clear();
        globalThis.localStorage = {
            getItem: (k: string) => store.get(k) ?? null,
            setItem: (k: string, v: string) => void store.set(k, v),
        } as Storage;
    });
    it('defaults to weekly, and keeps an old "off" choice', () => {
        expect(getBackupFrequency()).toBe('weekly');
        store.set('auto-backup-enabled', 'false');
        expect(getBackupFrequency()).toBe('off');
    });
    it('saves the choice and the old on/off flag', () => {
        setBackupFrequency('daily');
        expect(getBackupFrequency()).toBe('daily');
        expect(store.get('auto-backup-enabled')).toBe('true');
    });
});
