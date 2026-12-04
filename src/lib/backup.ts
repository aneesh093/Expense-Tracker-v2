import { exportDB, importDB } from 'dexie-export-import';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import type { Table } from 'dexie';
import { db, DATA_TABLES } from './db';
import { readAllSettings } from './settings';
import { recordBackup } from './backupSchedule';
import type { FinanceSettings } from '../types';

/** Download a ZIP of the whole database plus settings. */
export async function downloadBackup(prefix = 'finance_backup') {
    const database = await exportDB(db, {
        prettyJson: false,
        skipTables: db.tables.map((t) => t.name).filter((name) => !DATA_TABLES.includes(name)),
    });
    const zipped = zipSync({
        'database.json': new Uint8Array(await database.arrayBuffer()),
        'settings.json': strToU8(JSON.stringify(readAllSettings())),
    });
    const url = URL.createObjectURL(new Blob([zipped as unknown as BlobPart], { type: 'application/zip' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${prefix}_${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    recordBackup();
}

export type BackupContents = Record<string, unknown[]> & { settings?: FinanceSettings };

/**
 * Read a backup file (ZIP or the older JSON) completely, WITHOUT touching the app's data.
 * ZIPs are unpacked into a temporary database, so a damaged file or one from an older
 * version of the app can't leave the real data half replaced.
 */
export async function readBackup(file: File): Promise<BackupContents> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) return JSON.parse(new TextDecoder().decode(bytes));

    const files = unzipSync(bytes);
    if (!files['database.json']) throw new Error('database.json is missing from the backup');
    const blob = new Blob([files['database.json'] as unknown as BlobPart], { type: 'application/json' });
    const temp = await importDB(blob, { name: `FinanceDB-restore-${crypto.randomUUID()}` });
    try {
        const contents: Record<string, unknown[]> = {};
        for (const table of temp.tables as Table[]) {
            if (table.name !== 'settings' && DATA_TABLES.includes(table.name)) contents[table.name] = await table.toArray();
        }
        const settings = files['settings.json'] ? JSON.parse(strFromU8(files['settings.json'])) : undefined;
        return { ...contents, settings } as BackupContents;
    } finally {
        await temp.delete();
    }
}
