import { differenceInCalendarDays } from 'date-fns';

export type BackupFrequency = 'off' | 'weekly' | 'daily';

const FREQUENCY_KEY = 'auto-backup-frequency';
const LAST_KEY = 'last-auto-backup'; // Date.toDateString() of the last backup (automatic or manual)
const BACKUP_HOUR = 21; // 9 PM, device time

/** Weekly unless chosen otherwise. Older versions only stored on/off ('auto-backup-enabled'). */
export function getBackupFrequency(): BackupFrequency {
    const stored = localStorage.getItem(FREQUENCY_KEY);
    if (stored === 'off' || stored === 'weekly' || stored === 'daily') return stored;
    return localStorage.getItem('auto-backup-enabled') === 'false' ? 'off' : 'weekly';
}

export function setBackupFrequency(frequency: BackupFrequency) {
    localStorage.setItem(FREQUENCY_KEY, frequency);
    localStorage.setItem('auto-backup-enabled', String(frequency !== 'off')); // keeps backup files compatible
}

export const getLastBackup = (): Date | null => {
    const stored = localStorage.getItem(LAST_KEY);
    const date = stored ? new Date(stored) : null;
    return date && !isNaN(date.getTime()) ? date : null;
};

/** Any backup (automatic, manual or the safety copy before a restore) resets the clock. */
export const recordBackup = (now = new Date()) => localStorage.setItem(LAST_KEY, now.toDateString());

/** Due from 9 PM once a day (daily) or once 7 days have passed since the last backup (weekly). */
export function isBackupDue(now: Date, last: Date | null, frequency: BackupFrequency): boolean {
    if (frequency === 'off' || now.getHours() < BACKUP_HOUR) return false;
    if (!last) return true;
    return differenceInCalendarDays(now, last) >= (frequency === 'daily' ? 1 : 7);
}
