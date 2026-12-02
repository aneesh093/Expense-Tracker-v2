import type { AccountOrderMode, FinanceSettings } from '../types';
import { db } from './db';

/**
 * localStorage is each device's own copy (read instantly at startup). Shared settings are ALSO kept in
 * the database so they can follow you between devices. Privacy mode, passcode, biometrics, auto-backup
 * and the current event are deliberately per device.
 */
const SHARED: Partial<Record<keyof FinanceSettings, string>> = {
    hiddenAccountTypes: 'finance-hidden-account-types',
    reportSortBy: 'finance-report-sort-by',
    accountOrderMode: 'finance-account-order-mode',
    accountTypeOrder: 'finance-account-type-order',
    showEventsInReport: 'finance-show-events-in-report',
    showLogsInReport: 'finance-show-logs-in-report',
    showManualInReport: 'finance-show-manual-in-report',
    showCategorySummaryInReport: 'finance-show-category-summary',
    showBudgetAndLimitsInReport: 'finance-show-budget-limits-in-report',
    pdfIncludeCharts: 'finance-pdf-include-charts',
    pdfIncludeAccountSummary: 'finance-pdf-include-account-summary',
    pdfIncludeTransactions: 'finance-pdf-include-transactions',
    pdfIncludeEventSummary: 'finance-pdf-include-event-summary',
    allowIndividualEventExport: 'finance-allow-individual-event-export',
    showInvestmentAccounts: 'finance-show-investment-accounts',
    showAuditTrail: 'finance-show-audit-trail',
    incomeIncludedAccountTypes: 'finance-income-included-types',
    expenseIncludedAccountTypes: 'finance-expense-included-types',
};
const DEVICE: Partial<Record<keyof FinanceSettings, string>> = {
    isBalanceHidden: 'finance-privacy-mode',
    isAccountsBalanceHidden: 'finance-accounts-privacy-mode',
    autoBackupEnabled: 'auto-backup-enabled',
};
const SHARED_KEYS = new Set(Object.values(SHARED));

const ALL_TYPES = ['savings', 'cash', 'credit', 'fixed-deposit', 'stock', 'mutual-fund', 'online-wallet', 'land', 'insurance', 'loan', 'other'];
export const DEFAULT_TYPE_ORDER = ['savings', 'credit', 'cash', 'fixed-deposit', 'online-wallet', 'loan', 'stock', 'mutual-fund', 'land', 'insurance', 'other'];

const readList = (key: string, fallback: string[]): string[] => {
    try {
        const value = JSON.parse(localStorage.getItem(key) ?? 'null');
        return Array.isArray(value) ? value : fallback;
    } catch {
        return fallback;
    }
};
const onUnlessFalse = (key: string) => localStorage.getItem(key) !== 'false';

/** Every shared setting as this device currently has it. */
export const readSharedSettings = () => ({
    hiddenAccountTypes: readList('finance-hidden-account-types', ['credit', 'land', 'insurance']),
    reportSortBy: (localStorage.getItem('finance-report-sort-by') as 'date' | 'amount') || 'date',
    accountOrderMode: (localStorage.getItem('finance-account-order-mode') as AccountOrderMode) || 'custom',
    accountTypeOrder: readList('finance-account-type-order', DEFAULT_TYPE_ORDER),
    showEventsInReport: onUnlessFalse('finance-show-events-in-report'),
    showLogsInReport: onUnlessFalse('finance-show-logs-in-report'),
    showManualInReport: onUnlessFalse('finance-show-manual-in-report'),
    showCategorySummaryInReport: onUnlessFalse('finance-show-category-summary'),
    showBudgetAndLimitsInReport: onUnlessFalse('finance-show-budget-limits-in-report'),
    pdfIncludeCharts: onUnlessFalse('finance-pdf-include-charts'),
    pdfIncludeAccountSummary: onUnlessFalse('finance-pdf-include-account-summary'),
    pdfIncludeTransactions: onUnlessFalse('finance-pdf-include-transactions'),
    pdfIncludeEventSummary: onUnlessFalse('finance-pdf-include-event-summary'),
    allowIndividualEventExport: localStorage.getItem('finance-allow-individual-event-export') === 'true',
    showInvestmentAccounts: onUnlessFalse('finance-show-investment-accounts'),
    showAuditTrail: onUnlessFalse('finance-show-audit-trail'),
    incomeIncludedAccountTypes: readList('finance-income-included-types', ALL_TYPES),
    expenseIncludedAccountTypes: readList('finance-expense-included-types', ALL_TYPES),
});

/** All settings for a backup file (never the passcode). */
export const readAllSettings = (): FinanceSettings => ({
    ...readSharedSettings(),
    isBalanceHidden: onUnlessFalse('finance-privacy-mode'),
    isAccountsBalanceHidden: localStorage.getItem('finance-accounts-privacy-mode') === 'true',
    autoBackupEnabled: onUnlessFalse('auto-backup-enabled'),
});

/** Save one shared setting on this device and in the database. */
export const saveSetting = (key: string, value: string) => {
    localStorage.setItem(key, value);
    db.settings.put({ id: key, value }).catch(console.error);
};

/** First run: copy this device's existing choices into the database, without replacing any already there. */
export async function seedSharedSettings() {
    await db.transaction('rw', db.settings, async () => {
        const existing = new Set(await db.settings.toCollection().primaryKeys());
        const missing = [...SHARED_KEYS]
            .filter((key) => !existing.has(key) && localStorage.getItem(key) !== null)
            .map((key) => ({ id: key, value: localStorage.getItem(key)! }));
        await db.settings.bulkPut(missing);
    });
}

/** Take settings changed elsewhere (another tab or device) into this device's copy. */
export function adoptSharedSettings(rows: { id: string; value: string }[]) {
    for (const { id, value } of rows) {
        if (SHARED_KEYS.has(id) && localStorage.getItem(id) !== value) localStorage.setItem(id, value);
    }
}

/** Apply the settings found in a backup file. */
export function restoreSettings(settings: FinanceSettings) {
    const asText = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
    for (const [name, key] of Object.entries(SHARED)) {
        const value = settings[name as keyof FinanceSettings];
        if (value !== undefined) saveSetting(key, asText(value));
    }
    for (const [name, key] of Object.entries(DEVICE)) {
        const value = settings[name as keyof FinanceSettings];
        if (value !== undefined) localStorage.setItem(key, asText(value));
    }
}
