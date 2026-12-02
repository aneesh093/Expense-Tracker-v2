import { db, DATA_TABLES, CLOUD_URL } from './db';

/** Is this device signed in to sync? (Signed out = everything stays on this device.) */
export const isSignedIn = () => !!CLOUD_URL && !!db.cloud.currentUser.value.isLoggedIn;

/**
 * Run once the device is up to date. Signed out: straight away. Signed in: after the first completed
 * sync, so e.g. mandates are decided on current data, not on what this device last saw.
 */
export function whenUpToDate(run: () => void) {
    if (!isSignedIn()) return run();
    let done = false;
    const sub = db.cloud.syncState.subscribe((state) => {
        if (done || state.phase !== 'in-sync') return;
        done = true;
        setTimeout(() => { sub.unsubscribe(); run(); }, 1000); // let the screens' data catch up first
    });
}

/** Number of accounts and transactions on this device. */
export const localCounts = async () => ({ accounts: await db.accounts.count(), transactions: await db.transactions.count() });

/** Empty this device's data before signing in to existing cloud data. Returns a function that puts it back. */
export async function clearLocalData(): Promise<() => Promise<void>> {
    if (isSignedIn()) throw new Error('Refusing to clear: signed in, so this would delete the cloud data too.');
    const tables = DATA_TABLES.map((name) => db.table(name));
    const snapshot = await db.transaction('rw', tables, async () => {
        const rows = await Promise.all(tables.map((t) => t.toArray()));
        await Promise.all(tables.map((t) => t.clear()));
        return rows;
    });
    return async () => {
        await db.transaction('rw', tables, () => Promise.all(tables.map((t, i) => t.bulkPut(snapshot[i]))));
    };
}

/**
 * Safety net for live updates. Changes normally arrive over a live connection, but in testing a device
 * missed one while both devices were reconnecting, and only noticed at the next change. So also ask
 * for the latest when back online, when returning to the app, and every minute while it's visible.
 */
export function keepUpToDate(): () => void {
    const pull = () => {
        if (!isSignedIn() || document.visibilityState !== 'visible' || !navigator.onLine) return;
        db.cloud.sync({ purpose: 'pull', wait: false }).catch((error) => console.warn('Sync check failed:', error));
    };
    const timer = setInterval(pull, 60_000);
    window.addEventListener('online', pull);
    document.addEventListener('visibilitychange', pull);
    return () => {
        clearInterval(timer);
        window.removeEventListener('online', pull);
        document.removeEventListener('visibilitychange', pull);
    };
}
