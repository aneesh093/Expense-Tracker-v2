import { useEffect, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Cloud, CloudOff, CloudUpload, CloudDownload, LogOut, RefreshCw, Loader2 } from 'lucide-react';
import { CLOUD_URL, db } from '../lib/db';
import { downloadBackup } from '../lib/backup';
import { seedSharedSettings } from '../lib/settings';
import { clearLocalData, localCounts } from '../lib/sync';
import { cn } from '../lib/utils';

const useCurrentUser = () => useSyncExternalStore(
    (cb) => { const s = db.cloud.currentUser.subscribe(cb); return () => s.unsubscribe(); },
    () => db.cloud.currentUser.value
);
const useSyncState = () => useSyncExternalStore(
    (cb) => { const s = db.cloud.syncState.subscribe(cb); return () => s.unsubscribe(); },
    () => db.cloud.syncState.value
);

const PHASES: Record<string, string> = {
    'in-sync': 'Everything is synced',
    pushing: 'Uploading changes…',
    pulling: 'Downloading changes…',
    'not-in-sync': 'Changes waiting to sync',
    initial: 'Connecting…',
    offline: 'Offline. Changes will sync when you are back online',
    error: 'Sync problem',
};

const Choice = ({ icon: Icon, title, text, onClick, disabled }: { icon: typeof Cloud; title: string; text: string; onClick: () => void; disabled: boolean }) => (
    <button onClick={onClick} disabled={disabled} className="w-full flex items-start gap-3 p-4 bg-white rounded-2xl border border-gray-100 shadow-sm text-left disabled:opacity-50">
        <span className="p-2 rounded-xl bg-blue-50 text-blue-600 shrink-0"><Icon size={20} /></span>
        <span>
            <span className="block text-sm font-bold text-gray-900">{title}</span>
            <span className="block text-xs text-gray-600 leading-snug mt-0.5">{text}</span>
        </span>
    </button>
);

function SyncPanel() {
    const user = useCurrentUser();
    const sync = useSyncState();
    const [busy, setBusy] = useState(false);
    const [counts, setCounts] = useState({ accounts: 0, transactions: 0 });
    useEffect(() => { localCounts().then(setCounts).catch(console.error); }, [user.isLoggedIn]);

    const run = (action: () => Promise<void>) => async () => {
        setBusy(true);
        try {
            await action();
        } catch (error) {
            console.error(error);
            alert(`That didn't complete: ${error instanceof Error ? error.message : 'unknown error'}`);
        } finally {
            setBusy(false);
        }
    };

    const uploadThisDevice = run(async () => {
        const { accounts, transactions } = await localCounts();
        if (!confirm(`Use this device's data for sync?\n\n${accounts} accounts and ${transactions} transactions will be uploaded.\n\nDo this on ONE device only. If the cloud already has your data, choose "Get my data from the cloud" instead, or things may appear twice.`)) return;
        await downloadBackup('finance_before_sync');
        await seedSharedSettings();
        await db.cloud.login();
    });

    const startFromCloud = run(async () => {
        const { accounts, transactions } = await localCounts();
        const hasData = accounts > 0 || transactions > 0;
        if (hasData) {
            if (!confirm(`Replace this device's data with the cloud's?\n\n${accounts} accounts and ${transactions} transactions on THIS device will be removed. A backup is downloaded first.`)) return;
            await downloadBackup('finance_before_sync');
        }
        const putBack = await clearLocalData();
        try {
            await db.cloud.login();
        } finally {
            // Sign-in cancelled or failed: this device gets its own data back
            if (!db.cloud.currentUser.value.isLoggedIn) await putBack();
        }
    });

    const signOut = run(async () => {
        if (!confirm('Sign out on this device?\n\nYour data is removed from this device and stays in the cloud.')) return;
        await db.cloud.logout();
    });

    if (!user.isLoggedIn) {
        return (
            <div className="space-y-3">
                <div className="flex items-center gap-3 p-4 bg-gray-100 rounded-2xl">
                    <CloudOff size={20} className="text-gray-500 shrink-0" />
                    <p className="text-xs text-gray-700">Sync is off. Your data ({counts.accounts} accounts, {counts.transactions} transactions) is only on this device.</p>
                </div>
                <Choice icon={CloudUpload} title="First device: upload this data" text="Choose this once, on the device that has your up-to-date data." onClick={uploadThisDevice} disabled={busy} />
                <Choice icon={CloudDownload} title="Get my data from the cloud" text="Choose this on every other device. It replaces what's on this device." onClick={startFromCloud} disabled={busy} />
                <p className="text-[11px] text-gray-500 px-1 leading-snug">You sign in with a code sent to your email. Use the same email on every device. Your data is stored on Dexie Cloud's servers.</p>
            </div>
        );
    }

    const problem = sync.phase === 'error' || sync.phase === 'offline';
    return (
        <div className="space-y-3">
            <div className="p-4 bg-white rounded-2xl border border-gray-100 shadow-sm flex items-center gap-3">
                <Cloud size={22} className={cn('shrink-0', problem ? 'text-amber-500' : 'text-emerald-500')} />
                <div className="min-w-0">
                    <p className="text-sm font-bold text-gray-900">{PHASES[sync.phase] ?? sync.phase}</p>
                    <p className="text-xs text-gray-500 truncate">Signed in as {user.email ?? user.userId}</p>
                    {sync.error && <p className="text-xs text-rose-600 mt-1 break-words">{sync.error.message}</p>}
                </div>
            </div>
            <Choice icon={RefreshCw} title="Sync now" text="Normally not needed: changes sync by themselves while the app is open." onClick={run(() => db.cloud.sync({ wait: true, purpose: 'push' }))} disabled={busy} />
            <Choice icon={LogOut} title="Sign out" text="Removes your data from this device. The cloud keeps it." onClick={signOut} disabled={busy} />
        </div>
    );
}

export function SyncSettings() {
    const navigate = useNavigate();
    return (
        <div className="space-y-5 pb-8">
            <header className="flex items-center">
                <button onClick={() => navigate(-1)} className="p-2 -ml-2 text-gray-600 hover:bg-gray-100 rounded-full" aria-label="Back"><ArrowLeft size={22} /></button>
                <h1 className="ml-1 text-xl font-bold text-gray-900">Sync between devices</h1>
            </header>
            {CLOUD_URL ? <SyncPanel /> : <p className="flex items-center gap-2 text-sm text-gray-500"><Loader2 size={16} /> Sync isn't set up in this version of the app.</p>}
        </div>
    );
}
