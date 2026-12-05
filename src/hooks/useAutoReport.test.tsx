// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, waitFor, cleanup } from '@testing-library/react';
import { useAutoReport } from './useAutoReport';
import { useFinanceStore } from '../store/useFinanceStore';
import { db } from '../lib/db';
import type { Account, Transaction } from '../types';

const generateReportPDF = vi.fn();
vi.mock('../lib/pdfGenerator', () => ({ generateReportPDF: (...args: unknown[]) => generateReportPDF(...args) }));

const bank = { id: 'bank', name: 'Bank', type: 'savings', balance: 1000, openingBalance: 1000, color: '#000' } as Account;
const tx = (id: string, date: Date, extra: Partial<Transaction> = {}) =>
    ({ id, accountId: 'bank', amount: 100, type: 'expense', category: 'Food', date: date.toISOString(), ...extra }) as Transaction;

const settle = () => new Promise((r) => setTimeout(r, 30));
const lastDone = async () => (await db.settings.get('auto-report-last-month'))?.value;

beforeEach(async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 1, 9), toFake: ['Date'] }); // 1 Dec 2026
    generateReportPDF.mockClear();
    localStorage.clear();
    await db.open();
    await Promise.all(db.tables.map((t) => t.clear()));
    useFinanceStore.setState({
        isInitialized: true, autoMonthlyReport: true, accounts: [bank], categories: [], events: [], eventLogs: [],
        transactions: [
            tx('nov-food', new Date(2026, 10, 15)),
            tx('nov-salary', new Date(2026, 10, 1), { type: 'income', category: 'Salary', amount: 5000 }),
            tx('dec-food', new Date(2026, 11, 1, 8)),
        ],
    });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('automatic monthly report', () => {
    it('downloads last month once, the first time the app opens in a new month', async () => {
        renderHook(() => useAutoReport());
        await waitFor(() => expect(generateReportPDF).toHaveBeenCalledTimes(1));
        const data = generateReportPDF.mock.calls[0][0];
        expect(data.period).toBe('November 2026');
        expect(data.transactions.map((t: Transaction) => t.id).sort()).toEqual(['nov-food', 'nov-salary']);
        expect(data.totalIncome).toBe(5000);
        expect(data.chartData.map((c: { name: string }) => c.name)).toEqual(['Food']); // no income slice
        expect(await lastDone()).toBe('2026-11');

        cleanup();
        renderHook(() => useAutoReport()); // opened again, or another device after syncing
        await settle();
        expect(generateReportPDF).toHaveBeenCalledTimes(1);
    });

    it('skips a month the older version already reported on this device', async () => {
        localStorage.setItem('auto-report-November 2026', 'true');
        renderHook(() => useAutoReport());
        await waitFor(async () => expect(await lastDone()).toBe('2026-11'));
        expect(generateReportPDF).not.toHaveBeenCalled();
    });

    it('does nothing when switched off', async () => {
        useFinanceStore.setState({ autoMonthlyReport: false });
        renderHook(() => useAutoReport());
        await settle();
        expect(generateReportPDF).not.toHaveBeenCalled();
        expect(await lastDone()).toBeUndefined();
    });

    it('makes no empty report for a month with nothing in it', async () => {
        useFinanceStore.setState({ transactions: [tx('dec-food', new Date(2026, 11, 1, 8))] });
        renderHook(() => useAutoReport());
        await waitFor(async () => expect(await lastDone()).toBe('2026-11'));
        expect(generateReportPDF).not.toHaveBeenCalled();
    });
});
