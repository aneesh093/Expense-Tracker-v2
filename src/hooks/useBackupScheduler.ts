import { useEffect } from 'react';
import { useFinanceStore } from '../store/useFinanceStore';
import { downloadBackup } from '../lib/backup';
import { getBackupFrequency, getLastBackup, isBackupDue } from '../lib/backupSchedule';

/**
 * Downloads a backup file (ZIP, same as "Backup Data") from 9 PM when one is due: weekly by default,
 * or daily / off, chosen under Backup & Restore. It used to download one every day, which quietly
 * filled the Downloads folder on phones.
 */
export function useBackupScheduler() {
    const isInitialized = useFinanceStore((state) => state.isInitialized);

    useEffect(() => {
        if (!isInitialized) return;
        let running = false;
        const check = async () => {
            if (running || !isBackupDue(new Date(), getLastBackup(), getBackupFrequency())) return;
            running = true;
            try {
                await downloadBackup('finance_auto_backup');
            } catch (error) {
                console.error('Auto-backup failed:', error);
            } finally {
                running = false;
            }
        };
        check();
        const interval = setInterval(check, 60_000);
        return () => clearInterval(interval);
    }, [isInitialized]);
}
