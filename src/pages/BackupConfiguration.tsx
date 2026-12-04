import { useNavigate } from 'react-router-dom';
import { useFinanceStore } from '../store/useFinanceStore';
import { ArrowLeft, Download, Upload, Clock, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { isSignedIn } from '../lib/sync';
import { getBackupFrequency, setBackupFrequency, getLastBackup, type BackupFrequency } from '../lib/backupSchedule';
import { downloadBackup, readBackup, type BackupContents } from '../lib/backup';

export function BackupConfiguration() {
    const navigate = useNavigate();
    const importData = useFinanceStore((s) => s.importData);

    const [frequency, setFrequency] = useState<BackupFrequency>(getBackupFrequency);
    const lastBackup = getLastBackup();
    const [isOperating, setIsOperating] = useState(false);

    const handleExportBackup = async () => {
        try {
            setIsOperating(true);
            await downloadBackup();
        } catch (error) {
            console.error('Export failed:', error);
            alert('Failed to export backup. Please try again.');
        } finally {
            setIsOperating(false);
        }
    };

    const handleImportBackup = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const input = event.target;
        const file = input.files?.[0];
        if (!file) return;

        try {
            setIsOperating(true);

            // 1. Read the whole file first; the app's data isn't touched yet
            let data: BackupContents;
            try {
                data = await readBackup(file);
            } catch (error) {
                console.error('Reading backup failed:', error);
                alert("This file couldn't be read as a backup. Nothing was changed.");
                return;
            }
            if (!Array.isArray(data.accounts) || !Array.isArray(data.transactions) || !Array.isArray(data.categories)) {
                alert('This is not a backup of this app. Nothing was changed.');
                return;
            }

            // 2. Say exactly what will be replaced
            const { accounts, transactions } = useFinanceStore.getState();
            const proceed = window.confirm(
                `Replace everything in the app?\n\n` +
                `Now: ${accounts.length} accounts, ${transactions.length} transactions\n` +
                `Backup: ${data.accounts.length} accounts, ${data.transactions.length} transactions\n\n` +
                (isSignedIn() ? `⚠️ Sync is on: this replaces the data on ALL your devices.\n\n` : '') +
                `Anything added since this backup will be gone. A backup of your current data is downloaded first.`
            );
            if (!proceed) return;

            // 3. Safety copy of what's about to be replaced
            if (accounts.length || transactions.length) {
                try {
                    await downloadBackup('finance_before_restore');
                } catch (error) {
                    console.error('Safety backup failed:', error);
                    alert("Your current data couldn't be backed up, so the restore was stopped. Nothing was changed.");
                    return;
                }
            }

            // 4. Replace it all in one step: either everything is restored or nothing changes
            await importData(data as unknown as Parameters<typeof importData>[0]);
            alert('Data restored successfully!');
        } catch (error) {
            console.error('Import failed:', error);
            alert('The restore failed, so your existing data was kept.');
        } finally {
            setIsOperating(false);
            input.value = ''; // Reset input
        }
    };

    return (
        <div className="flex flex-col h-screen bg-gray-50">
            {/* Header */}
            <header className="bg-white px-4 py-4 flex items-center shadow-sm sticky top-0 z-10">
                <button
                    onClick={() => navigate(-1)}
                    className="p-2 -ml-2 text-gray-600 hover:bg-gray-100 rounded-full transition-colors"
                >
                    <ArrowLeft size={24} />
                </button>
                <h1 className="ml-2 text-xl font-bold text-gray-900">Backup Configuration</h1>
            </header>

            <div className="flex-1 overflow-y-auto p-4 space-y-6">
                {/* Auto Backup Section */}
                <section>
                    <h2 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3 px-1">Auto Backup</h2>
                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                        <div className="p-4 space-y-3">
                            <div className="flex items-center space-x-3">
                                <div className="w-10 h-10 rounded-full bg-blue-50 flex items-center justify-center text-blue-600 shrink-0">
                                    <Clock size={20} />
                                </div>
                                <div>
                                    <h3 className="text-sm font-semibold text-gray-800">Automatic backup file</h3>
                                    <p className="text-[11px] text-gray-500">Downloads a backup file from 9 PM when one is due, while the app is open.</p>
                                    <p className="text-[11px] text-gray-400 mt-1 font-medium">
                                        {lastBackup ? `Last backup: ${lastBackup.toDateString()}` : 'No backups yet'}
                                    </p>
                                </div>
                            </div>
                            <div className="grid grid-cols-3 gap-1 bg-gray-100 p-1 rounded-xl" role="radiogroup" aria-label="How often">
                                {(['off', 'weekly', 'daily'] as const).map((f) => (
                                    <button
                                        key={f}
                                        role="radio"
                                        aria-checked={frequency === f}
                                        onClick={() => { setFrequency(f); setBackupFrequency(f); }}
                                        className={`py-2 text-xs font-bold rounded-lg capitalize ${frequency === f ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500'}`}
                                    >
                                        {f}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                </section>

                {/* Data Management Section */}
                <section>
                    <h2 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3 px-1">Data Management</h2>
                    <div className={isOperating ? "pointer-events-none bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden divide-y divide-gray-50" : "bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden divide-y divide-gray-50"}>
                        <button
                            onClick={handleExportBackup}
                            disabled={isOperating}
                            className={`w-full p-4 flex items-center justify-between hover:bg-gray-50 transition-colors text-left ${isOperating ? 'opacity-50 cursor-not-allowed' : ''}`}
                        >
                            <div className="flex items-center space-x-3">
                                <div className="w-10 h-10 rounded-full bg-blue-50 flex items-center justify-center text-blue-600">
                                    {isOperating ? <Loader2 size={20} className="animate-spin" /> : <Download size={20} />}
                                </div>
                                <div>
                                    <h3 className="text-sm font-semibold text-gray-800">{isOperating ? 'Exporting...' : 'Backup Data'}</h3>
                                    <p className="text-[10px] text-gray-500">Download a secure & compressed ZIP backup</p>
                                </div>
                            </div>
                        </button>

                        <div className="relative w-full">
                            <input
                                type="file"
                                accept=".zip,.json"
                                onChange={handleImportBackup}
                                disabled={isOperating}
                                className={`absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10 ${isOperating ? 'hidden' : ''}`}
                            />
                            <div className={`w-full p-4 flex items-center justify-between hover:bg-gray-50 transition-colors ${isOperating ? 'opacity-50' : ''}`}>
                                <div className="flex items-center space-x-3">
                                    <div className="w-10 h-10 rounded-full bg-orange-50 flex items-center justify-center text-orange-600">
                                        {isOperating ? <Loader2 size={20} className="animate-spin" /> : <Upload size={20} />}
                                    </div>
                                    <div>
                                        <h3 className="text-sm font-semibold text-gray-800">{isOperating ? 'Restoring...' : 'Restore Data'}</h3>
                                        <p className="text-[10px] text-gray-500">Import data from a ZIP or JSON backup</p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>
            </div>
        </div>
    );
}
