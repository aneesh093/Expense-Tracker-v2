import { describe, it, expect } from 'vitest';
import { reportTransactions, reportEventLogs, reportTotals, reportBreakdown, openingBalances, monthToAutoReport } from './report';
import type { Account, Category, Event, EventLog, Transaction } from '../types';

const acc = (id: string, type: Account['type'], extra: Partial<Account> = {}): Account =>
    ({ id, name: id, type, balance: 0, openingBalance: 0, color: '#000', ...extra }) as Account;
const tx = (id: string, extra: Partial<Transaction>): Transaction =>
    ({ id, accountId: 'bank', amount: 100, type: 'expense', category: 'Food', date: '2026-11-10T10:00:00.000Z', ...extra }) as Transaction;

const accounts = [acc('bank', 'savings', { balance: 5000 }), acc('card', 'credit'), acc('fund', 'mutual-fund'), acc('home', 'loan', { balance: 20000 }),
    acc('hidden', 'savings', { includeInReports: false })];
const categories = [{ id: 'f', name: 'Food', type: 'expense', icon: '', color: '#f00' }, { id: 's', name: 'Salary', type: 'income', icon: '', color: '#0f0' }] as Category[];
const events = [{ id: 'trip', name: 'Trip', includeInReports: false }, { id: 'city', name: 'City' }] as Event[];
const start = new Date(2026, 10, 1);
const end = new Date(2026, 10, 30, 23, 59, 59, 999);

const txs = [
    tx('food', { amount: 1000 }),
    tx('refund', { type: 'income', amount: 200, isRefund: true }),
    tx('salary', { type: 'income', category: 'Salary', amount: 50000 }),
    tx('cardspend', { accountId: 'card', amount: 700 }),
    tx('billpay', { type: 'transfer', toAccountId: 'card', category: 'Transfer', amount: 700 }),
    tx('sip', { type: 'transfer', toAccountId: 'fund', category: 'Transfer', amount: 3000 }),
    tx('emi', { type: 'transfer', toAccountId: 'home', category: 'Transfer', amount: 4000 }),
    tx('manual', { amount: 300, excludeFromBalance: true }),
    tx('manualIncome', { type: 'income', category: 'Salary', amount: 999, excludeFromBalance: true }),
    tx('trip', { amount: 5000, eventId: 'trip' }),
    tx('hiddenAcc', { accountId: 'hidden', amount: 50 }),
    tx('december', { amount: 80, date: '2026-12-02T10:00:00.000Z' }),
];

describe('reportTransactions', () => {
    it('leaves out other months, events and accounts excluded from reports', () => {
        const ids = reportTransactions(txs, accounts, events, start, end).map((t) => t.id);
        expect(ids).not.toContain('trip');
        expect(ids).not.toContain('hiddenAcc');
        expect(ids).not.toContain('december');
        expect(ids).toContain('food');
    });
    it('applies account, category and event filters', () => {
        expect(reportTransactions(txs, accounts, events, start, end, { accountId: 'card' }).map((t) => t.id)).toEqual(['cardspend', 'billpay']);
        expect(reportTransactions(txs, accounts, events, start, end, { category: 'Salary' }).map((t) => t.id)).toEqual(['salary', 'manualIncome']);
    });
});

describe('reportTotals', () => {
    const period = reportTransactions(txs, accounts, events, start, end);
    const logs: EventLog[] = [
        { id: 'l1', eventId: 'city', type: 'expense', amount: 400, description: 'Taxi', date: '2026-11-05' },
        { id: 'l2', eventId: 'city', type: 'income', amount: 150, description: 'Paid back', date: '2026-11-06' },
    ];
    const t = reportTotals(period, logs, accounts);
    it('counts refunds as lower spending and keeps card payments out of spending', () => {
        expect(t.totalExpense).toBe(1000 - 200 + 700);
        expect(t.totalIncome).toBe(50000 + 999); // manual income still counts as income (unchanged)
        expect(t.totalInvestment).toBe(3000);
        expect(t.totalCreditCardPayment).toBe(700);
        expect(t.totalLoanRepayment).toBe(4000);
        expect(t.manualTotalExpense).toBe(300);
    });
    it('keeps event log income out of Total Income', () => {
        expect(t.logExpense).toBe(400);
        expect(t.logIncome).toBe(150);
        expect(t.totalIncome).toBe(50000 + 999);
    });
    it('drops logs when a category filter is set', () => {
        expect(reportEventLogs(logs, events, start, end, { category: 'Food' })).toEqual([]);
        expect(reportEventLogs(logs, events, start, end)).toHaveLength(2);
    });
});

describe('reportBreakdown', () => {
    const period = reportTransactions(txs, accounts, events, start, end);
    it('never shows income as a spending slice', () => {
        const names = reportBreakdown(period, accounts, categories).map((i) => i.name);
        expect(names).not.toContain('Salary');
        expect(reportBreakdown(period, accounts, categories)).toEqual(expect.arrayContaining([
            { name: 'Food', value: 1500, color: '#f00' },      // 1000 + 700 on the card - 200 refund
            expect.objectContaining({ name: 'Investment', value: 3000 }),
            expect.objectContaining({ name: 'Credit Card Payment', value: 700 }),
        ]));
    });
    it('leaves out a category whose refunds exceed its spending', () => {
        const only = [tx('a', { amount: 100 }), tx('b', { type: 'income', amount: 300, isRefund: true })];
        expect(reportBreakdown(only, accounts, categories)).toEqual([]);
    });
    it('manual chart has manual spending only, without manual income', () => {
        expect(reportBreakdown(period, accounts, categories, { manual: true })).toEqual([{ name: 'Food', value: 300, color: '#f00' }]);
    });
    it('splits a filtered category by account', () => {
        const salary = reportTransactions(txs, accounts, events, start, end, { category: 'Salary' });
        expect(reportBreakdown(salary, accounts, categories, { byAccount: true }).map((i) => [i.name, i.value])).toEqual([['bank', 50000]]);
    });
});

describe('openingBalances', () => {
    it('takes this period and later back out of today\'s balance', () => {
        const all = [tx('x', { amount: 1000 }), tx('y', { type: 'income', amount: 400 }), tx('old', { amount: 9, date: '2026-10-01T10:00:00.000Z' })];
        const b = openingBalances(accounts, all, start, () => 250);
        expect(b.bank).toBe(5000 + 1000 - 400);
        expect(b.card).toBe(-250);
        expect(b.home).toBe(-20000);
    });
});

describe('monthToAutoReport', () => {
    it('covers last month once', () => {
        expect(monthToAutoReport(new Date(2026, 11, 1, 9))).toMatchObject({ key: '2026-11', label: 'November 2026' });
        expect(monthToAutoReport(new Date(2026, 11, 20), '2026-11')).toBeNull();
        expect(monthToAutoReport(new Date(2027, 0, 3), '2026-11')).toMatchObject({ key: '2026-12' });
    });
});

describe('openingBalances: moves between sections', () => {
    it('a move inside one account changes nothing', () => {
        const sav = { id: 'sav', name: 'Sav', type: 'savings', balance: 1000, color: '#000' } as Account;
        const move = { id: 'm', type: 'transfer', accountId: 'sav', toAccountId: 'sav', amount: 300, category: 'Transfer', date: new Date(2026, 11, 10).toISOString(), sectionId: 'a', toSectionId: 'b' } as Transaction;
        expect(openingBalances([sav], [move], new Date(2026, 11, 1), () => 0).sav).toBe(1000);
    });
});
